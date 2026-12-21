import base64
import io
import json
import tempfile
import unittest
from pathlib import Path

import pandas as pd

from electron_bridge import _json_value, _read_json_request, _write_json_response, handle
from services.results_export_service import ResultsExportService


class ElectronBridgeTukeyTest(unittest.TestCase):
    def setUp(self):
        self.request = {
            "command": "tukey_kramer",
            "rate": {
                "values": {
                    "A.1": {"growth": 1.0},
                    "A.2": {"growth": 1.1},
                    "B.1": {"growth": 2.0},
                    "B.2": {"growth": 2.1},
                }
            },
            "metric": "growth",
            "group_mode": "prefix",
            "separator": ".",
            "alpha": 0.05,
        }

    def test_tukey_command_returns_json_ready_payload(self):
        result = handle(self.request)["tukey"]

        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["group_summary"]), 2)
        self.assertEqual(len(result["comparisons"]), 1)
        self.assertIsInstance(result["comparisons"][0]["reject"], bool)

    def test_tukey_command_rejects_invalid_alpha(self):
        self.request["alpha"] = 1.0

        with self.assertRaisesRegex(ValueError, "Alpha"):
            handle(self.request)

    def test_rate_export_command_returns_selected_format(self):
        result = handle(
            {
                "command": "export_rate",
                "rate": {
                    "samples": ["A.1", "A.2"],
                    "items": ["growth"],
                    "values": {"A.1": {"growth": 1.0}, "A.2": {"growth": 1.1}},
                },
                "plot": {"plotMode": "Separate"},
                "output": {"target": "figure", "format": "pdf", "dpi": 600},
            }
        )["export"]

        self.assertEqual(result["format"], "pdf")
        self.assertEqual(result["dpi"], 600)
        self.assertTrue(base64.b64decode(result["data"]).startswith(b"%PDF"))

    def test_time_range_retains_valid_points_after_an_od_gap(self):
        times = [0, 5, 10, 15, 20, 25, 0.333333]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "od-gap.xlsx"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame({"Time": times, "S1": [2.5] * 6 + [None]}).to_excel(
                    writer, sheet_name="OD", index=False
                )
                pd.DataFrame(
                    {"Time": times, "S1": [100 - 1.5 * time for time in times]}
                ).to_excel(writer, sheet_name="Glucose", index=False)

            for lower, upper, count in [(0, 25, 6), (5, 20, 4)]:
                with self.subTest(time_range=(lower, upper)):
                    rate = handle({
                        "command": "analyze",
                        "filepath": str(source),
                        "analysis": {
                            "use_y_range": False,
                            "use_time_range": True,
                            "time_min": lower,
                            "time_max": upper,
                            "dcw_coeff": 0.3,
                        },
                    })["rate"]

                    for item in rate["items"]:
                        detail = rate["details"]["S1"][item]
                        self.assertEqual(detail["points"], count)
                        self.assertEqual((detail["time_min"], detail["time_max"]), (lower, upper))
                        self.assertEqual(detail["status"], "ok")
                    self.assertAlmostEqual(rate["values"]["S1"]["Glucose; specific uptake rate"], -2.0)

    def test_analyze_command_returns_custom_range_values_for_the_rate_tab(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame(
                    {
                        "Time": [0, 1, 2, 3],
                        "S1": [0.2, 0.3, 0.9, 1.0],
                    }
                ).to_excel(writer, sheet_name="OD", index=False)
                pd.DataFrame(
                    {
                        "Time": [0, 1, 2, 3],
                        "S1": [10.0, 9.5, 5.0, 4.8],
                    }
                ).to_excel(writer, sheet_name="Glucose", index=False)

            common = handle(
                {
                    "command": "analyze",
                    "filepath": str(source),
                    "analysis": {"use_y_range": False},
                }
            )["rate"]
            custom = handle(
                {
                    "command": "analyze",
                    "filepath": str(source),
                    "analysis": {
                        "use_y_range": False,
                        "use_custom_time_ranges": True,
                        "custom_time_ranges": {
                            "S1": {
                                "enabled": True,
                                "time_min": 2,
                                "time_max": 3,
                            }
                        },
                    },
                }
            )["rate"]

            for metric in custom["items"]:
                detail = custom["details"]["S1"][metric]
                self.assertEqual((detail["time_min"], detail["time_max"]), (2.0, 3.0))
                self.assertNotEqual(
                    custom["values"]["S1"][metric],
                    common["values"]["S1"][metric],
                )

    def test_growthdata_open_restores_state_and_supports_recalculation(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            results = Path(directory) / "results.xlsx"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame(
                    {"Time": [0, 1, 2], "S1": [0.2, 0.4, 0.8]}
                ).to_excel(writer, sheet_name="OD", index=False)
                pd.DataFrame(
                    {"Time": [0, 1, 2], "S1": [10.0, 8.0, 5.0]}
                ).to_excel(writer, sheet_name="Glucose", index=False)

            configuration = {
                "version": 1,
                "analysis": {
                    "use_y_range": False,
                    "use_custom_time_ranges": True,
                    "custom_time_ranges": {
                        "S1": {"enabled": True, "time_min": 1, "time_max": 2}
                    },
                },
                "analysis_plot": {"widthMm": 52},
                "timecourse": {"items": ["OD"], "samples": ["S1"]},
            }
            ResultsExportService.export(
                str(source),
                str(results),
                analysis=configuration["analysis"],
                configuration=configuration,
            )
            growthdata = results.with_suffix(".growthdata")

            opened = handle(
                {"command": "open_growthdata", "filepath": str(growthdata)}
            )

            self.assertEqual(opened["workbook"]["filename"], growthdata.name)
            self.assertEqual(opened["workbook"]["filepath"], str(growthdata))
            self.assertEqual(opened["workbook"]["sheetNames"], ["OD", "Glucose"])
            self.assertEqual(opened["configuration"]["analysis_plot"]["widthMm"], 52)
            self.assertEqual(opened["rate"]["samples"], ["S1"])
            growth_item = opened["rate"]["items"][0]
            self.assertEqual(
                opened["rate"]["details"]["S1"][growth_item]["time_min"], 1.0
            )

            recalculated = handle(
                {
                    "command": "analyze",
                    "filepath": str(growthdata),
                    "analysis": {"use_y_range": False},
                }
            )["rate"]
            self.assertEqual(recalculated["samples"], ["S1"])
            self.assertEqual(
                recalculated["details"]["S1"][growth_item]["time_min"], 0.0
            )

    def test_save_growthdata_command_writes_archive_without_external_results(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            archive = Path(directory) / "saved.growthdata"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame(
                    {"Time": [0, 1, 2], "S1": [0.2, 0.4, 0.8]}
                ).to_excel(writer, sheet_name="OD", index=False)

            result = handle(
                {
                    "command": "save_growthdata",
                    "filepath": str(source),
                    "output_path": str(archive),
                    "analysis": {"use_y_range": False},
                    "configuration": {"version": 1},
                }
            )["save"]

            self.assertEqual(result["path"], str(archive))
            self.assertTrue(archive.exists())
            self.assertFalse(archive.with_suffix(".xlsx").exists())

    def test_blank_and_nan_values_are_serialized_as_missing(self):
        self.assertIsNone(_json_value(None))
        self.assertIsNone(_json_value("   "))
        self.assertIsNone(_json_value(float("nan")))
        self.assertEqual(_json_value(0), 0)

    def test_json_protocol_reads_unicode_windows_paths_as_utf8(self):
        request = {
            "command": "load",
            "filepath": r"C:\実験\EX0259_SKIK（BL21, n3）\growth_data.xlsx",
        }
        stream = io.BytesIO(json.dumps(request, ensure_ascii=False).encode("utf-8"))

        self.assertEqual(_read_json_request(stream), request)

    def test_json_protocol_writes_unicode_errors_as_utf8(self):
        response = {"ok": False, "error": "必須シートが見つかりません。"}
        stream = io.BytesIO()

        _write_json_response(response, stream)

        self.assertEqual(json.loads(stream.getvalue().decode("utf-8")), response)


if __name__ == "__main__":
    unittest.main()
