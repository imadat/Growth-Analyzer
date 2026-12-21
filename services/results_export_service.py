import json
import math
import re
import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pandas as pd
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from data_analysis import DataAnalyzer
from services.growthdata_service import GrowthDataService
from services.custom_data_service import CustomDataService
from services.rate_service import RateAnalysisConfig, RateService
from services.statistics_service import StatisticsService


class ResultsExportService:
    """Export inputs and calculated results to one Excel workbook."""

    HEADER_FILL = PatternFill("solid", fgColor="255E52")
    HEADER_FONT = Font(color="FFFFFF", bold=True)
    LOW_R2_FILL = PatternFill("solid", fgColor="FDECEC")
    LOW_R2_FONT = Font(color="9C2F38")

    @classmethod
    def export(
        cls,
        filepath: str,
        output_path: str,
        analysis: dict | None = None,
        tukey: dict | None = None,
        quality: dict | None = None,
        configuration: dict | None = None,
    ) -> dict:
        source = Path(filepath)
        destination = Path(output_path)
        if destination.suffix.lower() != ".xlsx":
            raise ValueError("Results output must use the .xlsx extension.")
        if not source.is_file():
            raise ValueError(f"Source workbook does not exist: {source}")
        if source.resolve() == destination.resolve():
            raise ValueError(
                "Results must be exported to a file other than "
                "the source workbook."
            )

        if source.suffix.lower() == ".growthdata":
            with tempfile.TemporaryDirectory(
                prefix="growth-analyzer-export-"
            ) as directory:
                with GrowthDataService.open(source) as contents:
                    saved_configuration = contents.configuration
                    extracted_source = Path(directory) / contents.source_path.name
                    shutil.copy2(contents.source_path, extracted_source)
                return cls._export_source(
                    extracted_source,
                    destination,
                    analysis=(
                        analysis
                        if analysis is not None
                        else saved_configuration.get("analysis")
                    ),
                    tukey=(
                        tukey
                        if tukey is not None
                        else saved_configuration.get("tukey")
                    ),
                    quality=(
                        quality
                        if quality is not None
                        else saved_configuration.get("quality")
                    ),
                    configuration=(
                        configuration
                        if configuration is not None
                        else saved_configuration
                    ),
                    source_label=source,
                )

        return cls._export_source(
            source,
            destination,
            analysis=analysis,
            tukey=tukey,
            quality=quality,
            configuration=configuration,
            source_label=source,
        )

    @classmethod
    def save_growthdata(
        cls,
        filepath: str,
        output_path: str,
        analysis: dict | None = None,
        tukey: dict | None = None,
        quality: dict | None = None,
        configuration: dict | None = None,
    ) -> dict:
        source = Path(filepath)
        destination = Path(output_path)
        if destination.suffix.lower() != ".growthdata":
            raise ValueError(
                "Growth Analyzer data must use the .growthdata extension."
            )
        if not source.is_file():
            raise ValueError(f"Source workbook does not exist: {source}")

        with tempfile.TemporaryDirectory(
            prefix=".growth-analyzer-save-",
            dir=destination.parent,
        ) as directory:
            temporary_results = Path(directory) / "results.xlsx"
            if source.suffix.lower() == ".growthdata":
                with GrowthDataService.open(source) as contents:
                    saved_configuration = contents.configuration
                    result = cls._export_source(
                        contents.source_path,
                        temporary_results,
                        analysis=(
                            analysis
                            if analysis is not None
                            else saved_configuration.get("analysis")
                        ),
                        tukey=(
                            tukey
                            if tukey is not None
                            else saved_configuration.get("tukey")
                        ),
                        quality=(
                            quality
                            if quality is not None
                            else saved_configuration.get("quality")
                        ),
                        configuration=(
                            configuration
                            if configuration is not None
                            else saved_configuration
                        ),
                        source_label=source,
                    )
            else:
                result = cls._export_source(
                    source,
                    temporary_results,
                    analysis=analysis,
                    tukey=tukey,
                    quality=quality,
                    configuration=configuration,
                    source_label=source,
                )

            Path(result["growthdata_path"]).replace(destination)

        return {
            "path": str(destination),
            "sheets": result["sheets"],
            "rate_items": result["rate_items"],
        }

    @classmethod
    def _export_source(
        cls,
        source,
        destination,
        analysis=None,
        tukey=None,
        quality=None,
        configuration=None,
        source_label=None,
    ):
        source = Path(source)
        destination = Path(destination)
        analyzer = DataAnalyzer()
        analyzer.load_excel(str(source))
        analysis_config = RateAnalysisConfig.from_dict(analysis)
        rate = RateService.build_payload(analyzer, analysis_config)
        custom_data = CustomDataService.normalize((configuration or {}).get("custom_data"))
        if custom_data["items"] or custom_data["rows"]:
            rate = CustomDataService.merge(rate, custom_data)
        if configuration is not None and "custom_data" in configuration:
            configuration = {**configuration, "custom_data": custom_data}
        tukey_config = cls._tukey_config(tukey)
        r2_threshold = cls._r2_threshold(quality)
        created_at = datetime.now().astimezone().isoformat(timespec="seconds")
        tables = cls._build_tables(
            analyzer,
            rate,
            analysis_config,
            tukey_config,
            source_label or source,
            r2_threshold,
            created_at,
        )

        used_names = set()
        written_names = []
        archive_tables = []
        with pd.ExcelWriter(destination, engine="openpyxl") as writer:
            for requested_name, frame in tables:
                sheet_name = cls._sheet_name(requested_name, used_names)
                frame.to_excel(writer, sheet_name=sheet_name, index=False)
                written_names.append(sheet_name)
                archive_tables.append((sheet_name, frame))
            cls._format_workbook(writer.book, r2_threshold)

        growthdata_path = destination.with_suffix(".growthdata")
        cls._write_growthdata(
            growthdata_path,
            destination,
            source,
            source_label or source,
            analyzer,
            archive_tables,
            written_names,
            rate,
            cls._configuration_payload(
                configuration,
                analysis_config,
                tukey,
                quality,
                r2_threshold,
            ),
            created_at,
        )

        return {
            "path": str(destination),
            "growthdata_path": str(growthdata_path),
            "sheets": written_names,
            "rate_items": len(rate.get("items", [])),
        }

    @classmethod
    def _build_tables(
        cls,
        analyzer,
        rate,
        analysis_config,
        tukey_config,
        source,
        r2_threshold,
        created_at,
    ):
        info_rows = [
            {
                "Category": "Export",
                "Name": "Source workbook",
                "Value": str(source),
            },
            {
                "Category": "Export",
                "Name": "Created",
                "Value": created_at,
            },
            {
                "Category": "Quality",
                "Name": "R2 warning threshold",
                "Value": r2_threshold,
            },
        ]
        info_rows.extend(
            {
                "Category": "Analysis",
                "Name": key,
                "Value": cls._display_value(value),
            }
            for key, value in analysis_config.to_dict().items()
        )
        info_rows.extend(
            {"Category": "Tukey-Kramer", "Name": key, "Value": value}
            for key, value in tukey_config.items()
        )
        if analyzer.skipped_sheets:
            info_rows.append(
                {
                    "Category": "Export",
                    "Name": "Skipped incompatible sheets",
                    "Value": ", ".join(analyzer.skipped_sheets),
                }
            )

        tables = [("Export_Info", pd.DataFrame(info_rows))]
        for sheet, frame in analyzer.data.items():
            tables.append((f"Raw_{sheet}", cls._with_time_column(frame)))

        cumulative = analyzer.compute_cumulative_biomass(
            analysis_config.dcw_coeff
        )
        tables.append(
            ("Cumulative_Biomass", cls._with_time_column(cumulative))
        )
        tables.append(("Slope_Results", cls._slope_table(rate)))
        if rate.get("customItems"):
            tables.append(("Custom_Data", pd.DataFrame([
                {"Sample": sample, "Item": label,
                 "Value": rate.get("values", {}).get(sample, {}).get(item)}
                for sample in rate.get("samples", [])
                for item, label in rate["customItems"].items()
                if item in rate.get("values", {}).get(sample, {})
            ], columns=["Sample", "Item", "Value"])))

        grouped_values, group_summary, tukey_results = cls._statistics_tables(
            rate,
            tukey_config,
        )
        tables.extend(
            [
                ("Grouped_Values", grouped_values),
                ("Group_Summary", group_summary),
                ("Tukey_Kramer", tukey_results),
            ]
        )
        return tables

    @classmethod
    def _write_growthdata(
        cls,
        destination,
        workbook_path,
        source,
        source_label,
        analyzer,
        tables,
        sheet_names,
        rate,
        configuration,
        created_at,
    ):
        source_archive_path = f"source/{cls._archive_filename(source.name)}"
        table_entries = [
            {
                "name": name,
                "path": f"tables/{index:02d}_{cls._archive_filename(name)}.csv",
                "rows": int(len(frame.index)),
                "columns": [str(column) for column in frame.columns],
            }
            for index, (name, frame) in enumerate(tables, start=1)
        ]
        manifest = {
            "format": "growth-analyzer-data",
            "format_version": 1,
            "created": created_at,
            "source": {
                "filename": source.name,
                "path": str(source_label),
                "archive_path": source_archive_path,
                "sheets": list(analyzer.data),
                "skipped_sheets": list(analyzer.skipped_sheets),
            },
            "analysis": {
                "state_path": "analysis_state.json",
                "configuration_path": "configuration.json",
                "rate_results_path": "rate_results.json",
                "workbook_path": "workbook.json",
            },
            "results": {
                "excel_path": "results.xlsx",
                "sheet_names": list(sheet_names),
                "rate_items": len(rate.get("items", [])),
                "tables": table_entries,
            },
        }
        workbook_info = {
            "filename": source.name,
            "sheets": {
                str(name): {
                    "rows": int(len(frame.index)),
                    "columns": [str(column) for column in frame.columns],
                }
                for name, frame in analyzer.data.items()
            },
            "skipped_sheets": list(analyzer.skipped_sheets),
        }
        analysis_state = {
            "configuration": configuration,
            "rate": rate,
            "source_archive_path": source_archive_path,
            "tables": table_entries,
        }
        temporary = destination.with_name(f".{destination.name}.tmp")
        try:
            with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
                archive.writestr("manifest.json", cls._json_text(manifest))
                archive.writestr(
                    "analysis_state.json",
                    cls._json_text(analysis_state),
                )
                archive.writestr(
                    "configuration.json",
                    cls._json_text(configuration),
                )
                archive.writestr("rate_results.json", cls._json_text(rate))
                archive.writestr("workbook.json", cls._json_text(workbook_info))
                archive.write(source, arcname=source_archive_path)
                archive.write(workbook_path, arcname="results.xlsx")
                for entry, (_, frame) in zip(table_entries, tables):
                    archive.writestr(
                        entry["path"],
                        frame.to_csv(index=False, lineterminator="\n"),
                    )
            temporary.replace(destination)
        finally:
            if temporary.exists():
                temporary.unlink()

    @staticmethod
    def _configuration_payload(
        configuration,
        analysis_config,
        tukey,
        quality,
        r2_threshold,
    ):
        payload = dict(configuration) if isinstance(configuration, dict) else {}
        payload.setdefault("version", 1)
        payload["analysis"] = analysis_config.to_dict()
        payload.setdefault("tukey", tukey or {})
        payload.setdefault(
            "quality",
            quality or {"r2Threshold": r2_threshold},
        )
        return payload

    @staticmethod
    def _archive_filename(value):
        cleaned = re.sub(r"[\\/:*?\"<>|]+", "_", str(value)).strip(" .")
        return cleaned or "table"

    @staticmethod
    def _json_text(value):
        return json.dumps(
            value,
            ensure_ascii=False,
            indent=2,
            allow_nan=False,
            default=str,
        )

    @staticmethod
    def _with_time_column(frame):
        exported = frame.copy()
        exported.index.name = "Time"
        return exported.reset_index()

    @staticmethod
    def _slope_table(rate):
        rows = []
        for sample in rate.get("calculatedSamples", rate.get("samples", [])):
            for metric in rate.get("items", []):
                if metric in rate.get("customItems", {}):
                    continue
                detail = (
                    rate.get("details", {}).get(sample, {}).get(metric, {})
                )
                rows.append(
                    {
                        "Sample": sample,
                        "Metric": metric,
                        "Rate_per_hour": rate.get("values", {})
                        .get(sample, {})
                        .get(metric),
                        "Slope_raw": detail.get("slope"),
                        "Intercept": detail.get("intercept"),
                        "R_squared": detail.get("r2"),
                        "Slope_SE_per_hour": detail.get("se"),
                        "Slope_SE_raw": detail.get("slope_se"),
                        "Points": detail.get("points"),
                        "Time_min": detail.get("time_min"),
                        "Time_max": detail.get("time_max"),
                        "Status": detail.get("status"),
                    }
                )
        return pd.DataFrame(
            rows,
            columns=[
                "Sample",
                "Metric",
                "Rate_per_hour",
                "Slope_raw",
                "Intercept",
                "R_squared",
                "Slope_SE_per_hour",
                "Slope_SE_raw",
                "Points",
                "Time_min",
                "Time_max",
                "Status",
            ],
        )

    @classmethod
    def _statistics_tables(cls, rate, tukey_config):
        grouped_rows = []
        summary_rows = []
        comparison_rows = []
        for metric in rate.get("items", []):
            result = StatisticsService.tukey_payload_from_rate(
                rate,
                metric,
                group_mode=tukey_config["group_mode"],
                separator=tukey_config["separator"],
                alpha=tukey_config["alpha"],
            )
            grouped_rows.extend(
                {"Metric": metric, **row}
                for row in result.get("grouped_values", [])
            )
            summary_rows.extend(
                {"Metric": metric, **row}
                for row in result.get("group_summary", [])
            )
            comparisons = result.get("comparisons", [])
            if comparisons:
                comparison_rows.extend(
                    {
                        "Metric": metric,
                        "Status": result["status"],
                        "Alpha": result["alpha"],
                        **row,
                    }
                    for row in comparisons
                )
            else:
                comparison_rows.append(
                    {
                        "Metric": metric,
                        "Status": result["status"],
                        "Alpha": result["alpha"],
                    }
                )
        return (
            pd.DataFrame(
                grouped_rows,
                columns=["Metric", "sample", "group", "value"],
            ),
            pd.DataFrame(
                summary_rows,
                columns=["Metric", "group", "n", "mean", "sd", "se", "ci95"],
            ),
            pd.DataFrame(comparison_rows),
        )

    @classmethod
    def _format_workbook(cls, workbook, r2_threshold):
        for worksheet in workbook.worksheets:
            worksheet.freeze_panes = "A2"
            worksheet.auto_filter.ref = worksheet.dimensions
            for cell in worksheet[1]:
                cell.fill = cls.HEADER_FILL
                cell.font = cls.HEADER_FONT
                cell.alignment = Alignment(
                    horizontal="center", vertical="center"
                )
            for column in worksheet.columns:
                values = [
                    str(cell.value) if cell.value is not None else ""
                    for cell in column
                ]
                content_width = max(
                    (len(value) for value in values), default=0
                )
                width = min(max(content_width + 2, 10), 42)
                letter = get_column_letter(column[0].column)
                worksheet.column_dimensions[letter].width = width

        slope_sheet = (
            workbook["Slope_Results"]
            if "Slope_Results" in workbook.sheetnames
            else None
        )
        if slope_sheet is None:
            return
        headers = {cell.value: cell.column for cell in slope_sheet[1]}
        r2_column = headers.get("R_squared")
        if not r2_column:
            return
        for row in range(2, slope_sheet.max_row + 1):
            value = slope_sheet.cell(row=row, column=r2_column).value
            if cls._finite(value) and float(value) <= r2_threshold:
                for cell in slope_sheet[row]:
                    cell.fill = cls.LOW_R2_FILL
                    cell.font = cls.LOW_R2_FONT

    @staticmethod
    def _sheet_name(requested, used):
        base = re.sub(r"[\[\]:*?/\\]", "_", str(requested)).strip(" '")
        if not base:
            base = "Sheet"
        base = base[:31]
        candidate = base
        suffix = 2
        while candidate.lower() in used:
            trailer = f"_{suffix}"
            candidate = f"{base[:31 - len(trailer)]}{trailer}"
            suffix += 1
        used.add(candidate.lower())
        return candidate

    @staticmethod
    def _tukey_config(raw):
        raw = raw or {}
        group_mode = str(raw.get("groupMode", raw.get("group_mode", "prefix")))
        if group_mode not in {"prefix", "exact"}:
            group_mode = "prefix"
        try:
            alpha = float(raw.get("alpha", 0.05))
        except (TypeError, ValueError):
            alpha = 0.05
        if not 0 < alpha < 1:
            alpha = 0.05
        return {
            "group_mode": group_mode,
            "separator": str(raw.get("separator", ".")),
            "alpha": alpha,
        }

    @classmethod
    def _r2_threshold(cls, raw):
        raw = raw or {}
        value = raw.get("r2Threshold", raw.get("r2_threshold", 0.9))
        try:
            threshold = float(value)
        except (TypeError, ValueError):
            threshold = 0.9
        if not math.isfinite(threshold):
            return 0.9
        return min(1.0, max(0.0, threshold))

    @staticmethod
    def _display_value(value):
        if isinstance(value, (dict, list, tuple)):
            return json.dumps(value, ensure_ascii=False)
        return value

    @staticmethod
    def _finite(value):
        try:
            return math.isfinite(float(value))
        except (TypeError, ValueError):
            return False
