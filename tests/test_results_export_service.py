import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import pandas as pd
from openpyxl import load_workbook

from services.results_export_service import ResultsExportService


class ResultsExportServiceTest(unittest.TestCase):
    def test_all_requested_results_are_written_to_one_workbook(self):
        samples = {
            "A.1": [0.20, 0.40, 0.80],
            "A.2": [0.20, 0.38, 0.75],
            "A.3": [0.20, 0.42, 0.90],
            "B.1": [0.20, 0.30, 0.45],
            "B.2": [0.20, 0.32, 0.52],
            "B.3": [0.20, 0.28, 0.40],
        }
        glucose = {
            sample: [10.0 + index, 8.5 + index * 0.8, 6.0 + index * 0.5]
            for index, sample in enumerate(samples)
        }
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            output = Path(directory) / "results.xlsx"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame({"Time": [0, 1, 2], **samples}).to_excel(
                    writer, sheet_name="OD", index=False
                )
                pd.DataFrame({"Time": [0, 1, 2], **glucose}).to_excel(
                    writer, sheet_name="Glucose", index=False
                )

            result = ResultsExportService.export(
                str(source),
                str(output),
                analysis={
                    "use_y_range": False,
                    "dcw_coeff": 0.3,
                    "use_custom_time_ranges": True,
                    "custom_time_ranges": {
                        "A.1": {"enabled": True, "time_min": 1, "time_max": 2}
                    },
                },
                tukey={"groupMode": "prefix", "separator": ".", "alpha": 0.05},
                quality={"r2Threshold": 1.0},
                configuration={
                    "version": 1,
                    "analysis_plot": {"widthMm": 45},
                    "timecourse": {"items": ["OD"], "samples": ["A.1"]},
                },
            )

            self.assertEqual(result["path"], str(output))
            growthdata = output.with_suffix(".growthdata")
            self.assertEqual(result["growthdata_path"], str(growthdata))
            self.assertTrue(output.exists())
            self.assertTrue(growthdata.exists())
            workbook = pd.ExcelFile(output)
            self.assertEqual(
                workbook.sheet_names,
                [
                    "Export_Info",
                    "Raw_OD",
                    "Raw_Glucose",
                    "Cumulative_Biomass",
                    "Slope_Results",
                    "Grouped_Values",
                    "Group_Summary",
                    "Tukey_Kramer",
                ],
            )
            workbook.close()

            raw_od = pd.read_excel(output, sheet_name="Raw_OD")
            cumulative = pd.read_excel(output, sheet_name="Cumulative_Biomass")
            slopes = pd.read_excel(output, sheet_name="Slope_Results")
            grouped = pd.read_excel(output, sheet_name="Grouped_Values")
            summaries = pd.read_excel(output, sheet_name="Group_Summary")
            tukey = pd.read_excel(output, sheet_name="Tukey_Kramer")

            self.assertEqual(raw_od["Time"].tolist(), [0, 1, 2])
            self.assertEqual(cumulative["Time"].tolist(), [0, 1, 2])
            self.assertEqual(len(slopes), 12)
            self.assertEqual(slopes["Metric"].nunique(), 2)
            custom_slopes = slopes[slopes["Sample"] == "A.1"]
            self.assertEqual(custom_slopes["Time_min"].tolist(), [1, 1])
            self.assertEqual(custom_slopes["Time_max"].tolist(), [2, 2])
            self.assertEqual(len(grouped), 12)
            self.assertEqual(len(summaries), 4)
            self.assertTrue(summaries["sd"].notna().all())
            self.assertEqual(tukey["Metric"].nunique(), 2)

            styled = load_workbook(output)
            slope_sheet = styled["Slope_Results"]
            self.assertTrue(slope_sheet.freeze_panes == "A2")
            self.assertTrue(
                slope_sheet["A2"].fill.fgColor.rgb.endswith("FDECEC")
            )
            styled.close()

            with ZipFile(growthdata) as archive:
                names = set(archive.namelist())
                self.assertIn("manifest.json", names)
                self.assertIn("analysis_state.json", names)
                self.assertIn("configuration.json", names)
                self.assertIn("rate_results.json", names)
                self.assertIn("workbook.json", names)
                self.assertIn("results.xlsx", names)
                self.assertIn("source/source.xlsx", names)
                self.assertEqual(
                    len([name for name in names if name.startswith("tables/")]),
                    8,
                )
                manifest = json.loads(archive.read("manifest.json"))
                analysis_state = json.loads(archive.read("analysis_state.json"))
                configuration = json.loads(archive.read("configuration.json"))
                rate_results = json.loads(archive.read("rate_results.json"))
                workbook_info = json.loads(archive.read("workbook.json"))

                self.assertEqual(manifest["format"], "growth-analyzer-data")
                self.assertEqual(manifest["format_version"], 1)
                self.assertEqual(
                    manifest["source"]["archive_path"],
                    "source/source.xlsx",
                )
                self.assertEqual(manifest["results"]["sheet_names"], result["sheets"])
                self.assertEqual(
                    analysis_state["rate"]["samples"],
                    list(samples),
                )
                self.assertEqual(
                    analysis_state["configuration"]["analysis_plot"]["widthMm"],
                    45,
                )
                self.assertEqual(configuration["analysis_plot"]["widthMm"], 45)
                self.assertTrue(
                    configuration["analysis"]["custom_time_ranges"]["A.1"]["enabled"]
                )
                self.assertEqual(rate_results["samples"], list(samples))
                self.assertEqual(workbook_info["sheets"]["OD"]["rows"], 3)
                self.assertTrue(archive.read("results.xlsx").startswith(b"PK"))
                self.assertEqual(archive.read("source/source.xlsx"), source.read_bytes())

            reopened_output = Path(directory) / "reopened-results.xlsx"
            reopened = ResultsExportService.export(
                str(growthdata),
                str(reopened_output),
            )
            self.assertTrue(reopened_output.exists())
            with ZipFile(reopened["growthdata_path"]) as archive:
                self.assertEqual(archive.read("source/source.xlsx"), source.read_bytes())

    def test_invalid_output_extension_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "xlsx"):
            ResultsExportService.export("source.xlsx", "results.csv")

    def test_save_growthdata_only_and_overwrite_existing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "growth_data.xlsx"
            archive = Path(directory) / "saved.growthdata"
            with pd.ExcelWriter(source, engine="openpyxl") as writer:
                pd.DataFrame(
                    {"Time": [0, 1, 2], "S1": [0.2, 0.4, 0.8]}
                ).to_excel(writer, sheet_name="OD", index=False)

            initial_configuration = {
                "version": 1,
                "analysis": {"use_y_range": False},
                "analysis_plot": {"widthMm": 45},
            }
            result = ResultsExportService.save_growthdata(
                str(source),
                str(archive),
                analysis=initial_configuration["analysis"],
                configuration=initial_configuration,
            )

            self.assertEqual(result["path"], str(archive))
            self.assertTrue(archive.exists())
            self.assertFalse(archive.with_suffix(".xlsx").exists())
            with ZipFile(archive) as saved:
                configuration = json.loads(saved.read("configuration.json"))
                self.assertEqual(configuration["analysis_plot"]["widthMm"], 45)
                self.assertTrue(saved.read("results.xlsx").startswith(b"PK"))

            updated_configuration = {
                **initial_configuration,
                "analysis_plot": {"widthMm": 60},
            }
            overwritten = ResultsExportService.save_growthdata(
                str(archive),
                str(archive),
                analysis=updated_configuration["analysis"],
                configuration=updated_configuration,
            )

            self.assertEqual(overwritten["path"], str(archive))
            self.assertFalse(archive.with_suffix(".xlsx").exists())
            with ZipFile(archive) as saved:
                configuration = json.loads(saved.read("configuration.json"))
                self.assertEqual(configuration["analysis_plot"]["widthMm"], 60)

            results = archive.with_suffix(".xlsx")
            exported = ResultsExportService.export(
                str(archive),
                str(results),
                analysis=updated_configuration["analysis"],
                configuration=updated_configuration,
            )
            self.assertEqual(exported["growthdata_path"], str(archive))
            self.assertTrue(results.exists())
            with ZipFile(archive) as saved:
                self.assertTrue(saved.read("results.xlsx").startswith(b"PK"))


if __name__ == "__main__":
    unittest.main()
