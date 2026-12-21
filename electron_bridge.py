"""Small JSON bridge used by the Electron main process."""

import json
import sys
import traceback
from contextlib import contextmanager
from pathlib import Path

import pandas as pd

from data_analysis import DataAnalyzer
from services.growthdata_service import GrowthDataService
from services.rate_plot_service import RatePlotService
from services.rate_service import RateAnalysisConfig, RateService
from services.results_export_service import ResultsExportService
from services.statistics_service import StatisticsService
from services.timecourse_plot_service import TimecoursePlotService


def _json_value(value):
    if isinstance(value, str) and value.strip() == "":
        return None
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        value = value.item()
    return value


def _read_json_request(stream=None) -> dict:
    source = stream if stream is not None else sys.stdin
    binary_source = getattr(source, "buffer", source)
    payload = binary_source.read()
    if isinstance(payload, bytes):
        payload = payload.decode("utf-8-sig")
    return json.loads(payload)


def _write_json_response(response: dict, stream=None) -> None:
    target = stream if stream is not None else sys.stdout
    payload = json.dumps(
        response,
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    binary_target = getattr(target, "buffer", None)
    if binary_target is not None:
        binary_target.write(payload)
        binary_target.flush()
    else:
        try:
            target.write(payload)
        except TypeError:
            target.write(payload.decode("utf-8"))
        target.flush()


def _workbook_payload(
    analyzer: DataAnalyzer,
    filepath: str | None = None,
    filename: str | None = None,
) -> dict:
    sheets = {}
    for name, frame in analyzer.data.items():
        numeric_columns = analyzer.get_numeric_columns(frame)
        sheets[str(name)] = {
            "time": [_json_value(value) for value in frame.index.tolist()],
            "columns": [str(column) for column in frame.columns],
            "numericColumns": [str(column) for column in numeric_columns],
            "rows": [
                {
                    "Time": _json_value(index),
                    **{
                        str(column): _json_value(value)
                        for column, value in row.items()
                    },
                }
                for index, row in frame.iterrows()
            ],
        }
    return {
        "filepath": filepath or analyzer.filepath,
        "filename": filename or Path(analyzer.filepath).name,
        "sheetNames": list(sheets),
        "skippedSheets": list(analyzer.skipped_sheets),
        "sheets": sheets,
    }


@contextmanager
def _open_analyzer(filepath: str):
    if Path(filepath).suffix.lower() == ".growthdata":
        with GrowthDataService.open(filepath) as contents:
            analyzer = DataAnalyzer()
            analyzer.load_excel(str(contents.source_path))
            yield analyzer, contents
        return

    analyzer = DataAnalyzer()
    analyzer.load_excel(filepath)
    yield analyzer, None


def handle(request: dict) -> dict:
    command = request.get("command")
    if command == "export_results":
        return {
            "export": ResultsExportService.export(
                str(request.get("filepath", "")),
                str(request.get("output_path", "")),
                analysis=request.get("analysis"),
                tukey=request.get("tukey"),
                quality=request.get("quality"),
                configuration=request.get("configuration"),
            )
        }
    if command == "save_growthdata":
        return {
            "save": ResultsExportService.save_growthdata(
                str(request.get("filepath", "")),
                str(request.get("output_path", "")),
                analysis=request.get("analysis"),
                tukey=request.get("tukey"),
                quality=request.get("quality"),
                configuration=request.get("configuration"),
            )
        }
    if command == "render_rate":
        return {
            "figure": RatePlotService.render(
                request.get("rate", {}), request.get("plot")
            )
        }
    if command == "render_timecourse":
        return {"figure": TimecoursePlotService.render(request)}
    if command == "render_timecourses":
        return {
            "figures": [
                TimecoursePlotService.render(plot)
                for plot in request.get("plots", [])
            ]
        }
    if command == "export_rate":
        return {
            "export": RatePlotService.export(
                request.get("rate", {}),
                request.get("plot"),
                request.get("output"),
            )
        }
    if command == "export_timecourse":
        return {"export": TimecoursePlotService.export(request)}
    if command == "tukey_kramer":
        alpha = request.get("alpha", 0.05)
        try:
            alpha = float(alpha)
        except (TypeError, ValueError):
            alpha = 0.05
        if not 0 < alpha < 1:
            raise ValueError("Alpha must be greater than 0 and less than 1.")
        return {
            "tukey": StatisticsService.tukey_payload_from_rate(
                request.get("rate", {}),
                str(request.get("metric", "")),
                group_mode=str(request.get("group_mode", "prefix")),
                separator=str(request.get("separator", ".")),
                alpha=alpha,
            )
        }

    filepath = str(request.get("filepath", "")).strip()
    if not filepath:
        raise ValueError("Excel file path is required.")

    with _open_analyzer(filepath) as (analyzer, growthdata):
        if command == "open_growthdata":
            if growthdata is None:
                raise ValueError("Open Growth Analyzer data with a .growthdata file.")
            return {
                "workbook": _workbook_payload(
                    analyzer,
                    filepath=str(growthdata.archive_path),
                    filename=growthdata.archive_path.name,
                ),
                "rate": growthdata.rate,
                "configuration": growthdata.configuration,
            }
        if command == "load":
            config = RateAnalysisConfig.from_dict(request.get("analysis"))
            return {
                "workbook": _workbook_payload(analyzer),
                "rate": RateService.build_payload(analyzer, config),
                "analysis": config.to_dict(),
            }
        if command == "analyze":
            config = RateAnalysisConfig.from_dict(request.get("analysis"))
            return {
                "rate": RateService.build_payload(analyzer, config),
                "analysis": config.to_dict(),
            }
    raise ValueError(f"Unsupported command: {command}")


def main() -> int:
    try:
        request = _read_json_request()
        response = {"ok": True, "result": handle(request)}
    except Exception as exc:
        response = {
            "ok": False,
            "error": str(exc),
            "details": traceback.format_exc(),
        }
    _write_json_response(response)
    return 0 if response["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
