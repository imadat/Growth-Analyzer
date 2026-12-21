import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import pandas as pd

from electron_bridge import handle
from services.custom_data_service import CustomDataService
from services.rate_plot_service import RatePlotService
from services.results_export_service import ResultsExportService


class CustomDataTest(unittest.TestCase):
    def test_custom_plot_retains_zero_negative_and_missing_values(self):
        custom = {"items": ["収率 (g/g)"], "rows": [
            {"sample": "A.1", "values": {"収率 (g/g)": 0}},
            {"sample": "A.2", "values": {"収率 (g/g)": 2}},
            {"sample": "B.1", "values": {"収率 (g/g)": -3}},
            {"sample": "B.2", "values": {"収率 (g/g)": ""}},
        ]}
        base = {"samples": [], "items": [], "values": {}, "details": {}}
        rate = CustomDataService.merge(base, custom)
        figure, _ = RatePlotService._build_figure(rate, {"xAxisMode": "group", "separator": ".", "errorType": "SE"})
        axis = figure.axes[0]
        self.assertEqual([bar.get_height() for bar in axis.patches], [1, -3])
        self.assertEqual(axis.get_ylabel(), "収率 (g/g)")
        self.assertEqual(base["items"], [])
        removed = CustomDataService.merge(base, {**custom, "items": []})
        self.assertEqual(removed["samples"], [])

    def test_export_save_reopen_and_recalculate_do_not_change_custom_measurements(self):
        custom = {"items": ["Yield (g/g)"], "rows": [
            {"sample": "A.1", "values": {"Yield (g/g)": 0}},
            {"sample": "A.2", "values": {"Yield (g/g)": "2e-3"}},
            {"sample": "B.1", "values": {"Yield (g/g)": -4}},
            {"sample": "B.2", "values": {"Yield (g/g)": None}},
        ]}
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            output = Path(directory) / "results.xlsx"
            archive_path = Path(directory) / "saved.growthdata"
            pd.DataFrame({"Time": [0, 30, 60], "A.1": [0.2, 0.4, 0.8], "A.2": [0.2, 0.3, 0.6]}).to_excel(source, sheet_name="OD", index=False)
            ResultsExportService.export(str(source), str(output), analysis={"time_unit": "minutes", "use_y_range": False}, configuration={"custom_data": custom})
            values = pd.read_excel(output, sheet_name="Custom_Data")
            self.assertEqual(values.Value.iloc[:3].tolist(), [0, 0.002, -4])
            self.assertTrue(pd.isna(values.Value.iloc[3]))
            slopes = pd.read_excel(output, sheet_name="Slope_Results")
            self.assertEqual(len(slopes), 2)
            self.assertFalse(slopes.Metric.str.contains("Custom:").any())
            grouped = pd.read_excel(output, sheet_name="Group_Summary")
            selected = grouped[grouped.Metric == "Custom: Yield (g/g)"]
            self.assertEqual(selected["n"].tolist(), [2, 1])
            self.assertEqual(selected["mean"].tolist(), [0.001, -4])
            ResultsExportService.save_growthdata(str(output.with_suffix(".growthdata")), str(archive_path))
            reopened = handle({"command": "open_growthdata", "filepath": str(archive_path)})
            self.assertEqual(reopened["rate"]["values"]["A.2"]["Custom: Yield (g/g)"], 0.002)
            recalculated = handle({"command": "analyze", "filepath": str(archive_path), "analysis": {"use_y_range": False}})["rate"]
            merged = CustomDataService.merge(recalculated, reopened["configuration"]["custom_data"])
            self.assertEqual(merged["values"]["A.2"]["Custom: Yield (g/g)"], 0.002)
            with ZipFile(archive_path) as archive:
                saved = json.loads(archive.read("configuration.json"))
                self.assertEqual(saved["custom_data"], CustomDataService.normalize(custom))

    def test_invalid_custom_values_fail_before_export(self):
        for value in ["NaN", "Infinity", "1e999", "bad", True, []]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                CustomDataService.normalize({"items": ["X"], "rows": [{"sample": "A", "values": {"X": value}}]})


if __name__ == "__main__":
    unittest.main()
