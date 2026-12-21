import math
import tempfile
import unittest
from pathlib import Path

import pandas as pd

from data_analysis import DataAnalyzer


class DataAnalyzerTest(unittest.TestCase):
    def test_numeric_like_object_columns_are_analyzed(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame({"S1": ["0.2", "0.4", "0.8"]}, index=[0, 1, 2]),
            "Glucose": pd.DataFrame({"S1": ["10", "8", "6"]}, index=[0, 1, 2]),
        }

        growth = analyzer.compute_growth_summary_by_column(use_y_range=False)
        uptake = analyzer.compute_uptake_rates_by_sheet(use_y_range=False)

        self.assertEqual(growth["Compound"].tolist(), ["S1"])
        self.assertEqual(int(growth.loc[0, "points(n)"]), 3)
        self.assertTrue(math.isfinite(float(growth.loc[0, "mu (1/h)"])))
        self.assertEqual(uptake["Glucose"]["Sample"].tolist(), ["S1"])
        self.assertEqual(float(uptake["Glucose"].loc[0, "time_min"]), 0.0)
        self.assertEqual(float(uptake["Glucose"].loc[0, "time_max"]), 2.0)
        self.assertTrue(math.isfinite(float(uptake["Glucose"].loc[0, "intercept"])))

    def test_growth_rate_is_nan_when_range_has_too_few_points(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame({"S1": [0.2, 0.4]}, index=[0, 1]),
        }

        growth = analyzer.compute_growth_summary_by_column(
            use_time_range=True,
            time_min=99,
        )

        self.assertEqual(int(growth.loc[0, "points(n)"]), 0)
        self.assertTrue(math.isnan(float(growth.loc[0, "mu (1/h)"])))

    def test_sample_specific_time_ranges_override_the_common_range(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame(
                {"S1": [0.2, 0.4, 0.8, 1.6], "S2": [0.2, 0.4, 0.8, 1.6]},
                index=[0, 1, 2, 3],
            ),
            "Glucose": pd.DataFrame(
                {"S1": [10, 8, 6, 4], "S2": [10, 8, 6, 4]},
                index=[0, 1, 2, 3],
            ),
        }

        growth = analyzer.compute_growth_summary_by_column(
            use_y_range=False,
            use_time_range=True,
            time_min=0,
            time_max=3,
            sample_time_ranges={
                "S1": {"enabled": True, "time_min": 1, "time_max": 2},
            },
        ).set_index("Compound")
        uptake = analyzer.compute_uptake_rates_by_sheet(
            use_y_range=False,
            use_time_range=True,
            time_min=0,
            time_max=3,
            sample_time_ranges={
                "S1": {"enabled": True, "time_min": 1, "time_max": 2},
            },
        )["Glucose"].set_index("Sample")

        self.assertEqual((growth.loc["S1", "time_min"], growth.loc["S1", "time_max"]), (1.0, 2.0))
        self.assertEqual((growth.loc["S2", "time_min"], growth.loc["S2", "time_max"]), (0.0, 3.0))
        self.assertEqual((uptake.loc["S1", "time_min"], uptake.loc["S1", "time_max"]), (1.0, 2.0))
        self.assertEqual((uptake.loc["S2", "time_min"], uptake.loc["S2", "time_max"]), (0.0, 3.0))

    def test_blank_and_nan_measurements_are_excluded_from_fitting(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame({"S1": [0.2, 0.3, 0.5, 0.8]}, index=[0, 1, 2, 3]),
            "Glucose": pd.DataFrame(
                {"S1": [10.0, "", math.nan, 4.0]},
                index=[0, 1, 2, 3],
            ),
        }

        uptake = analyzer.compute_uptake_rates_by_sheet(use_y_range=False)["Glucose"]

        self.assertEqual(int(uptake.loc[0, "points(n)"]), 2)
        self.assertAlmostEqual(float(uptake.loc[0, "intercept"]), 10.0)

    def test_missing_od_does_not_discard_later_time_range_points(self):
        analyzer = DataAnalyzer()
        times = [0, 5, 10, 15, 20, 25, 0.333333]
        analyzer.data = {
            "OD": pd.DataFrame({"S1": [2.5] * 6 + [math.nan]}, index=times),
            "Glucose": pd.DataFrame(
                {"S1": [100 - 1.5 * time for time in times]}, index=times
            ),
        }

        for custom in (False, True):
            with self.subTest(custom=custom):
                uptake = analyzer.compute_uptake_rates_by_sheet(
                    use_y_range=False,
                    use_time_range=not custom,
                    time_min=0,
                    time_max=25,
                    dcw_coeff=0.3,
                    sample_time_ranges={
                        "S1": {"enabled": custom, "time_min": 0, "time_max": 25},
                    },
                )["Glucose"].iloc[0]

                self.assertEqual(uptake["points(n)"], 6)
                self.assertEqual((uptake["time_min"], uptake["time_max"]), (0.0, 25.0))
                self.assertAlmostEqual(uptake["rate (mmol g^-1 h^-1)"], -2.0)
                self.assertAlmostEqual(uptake["intercept"], 100.0)
                self.assertAlmostEqual(uptake["R^2"], 1.0)

    def test_cumulative_biomass_uses_actual_times_between_valid_od_values(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame(
                {
                    "S1": [3, 1, math.nan, 2, "", 5],
                    "S2": [4, math.nan, math.inf, 2, 3, math.nan],
                    "Missing": [math.nan] * 6,
                },
                index=[6, 0, 1, 2, 4, 8],
            ),
        }

        cumulative = analyzer.compute_cumulative_biomass(dcw_coeff=0.3)

        expected = pd.DataFrame(
            {
                "S1": [0.0, math.nan, 0.9, math.nan, 3.9, 6.3],
                "S2": [math.nan, math.nan, 0.0, 1.5, 3.6, math.nan],
                "Missing": [math.nan] * 6,
            },
            index=[0, 1, 2, 4, 6, 8],
        )
        pd.testing.assert_frame_equal(cumulative, expected)

    def test_missing_initial_od_and_nonfinite_concentration_are_not_fitted(self):
        analyzer = DataAnalyzer()
        analyzer.data = {
            "OD": pd.DataFrame({"S1": [math.nan, 2, 2, 2, 2]}, index=[0, 1, 2, 3, 4]),
            "Glucose": pd.DataFrame({"S1": [99, 8, math.inf, 4, 2]}, index=[0, 1, 2, 3, 4]),
        }

        uptake = analyzer.compute_uptake_rates_by_sheet(use_y_range=False)["Glucose"].iloc[0]

        self.assertEqual(uptake["points(n)"], 3)
        self.assertEqual((uptake["time_min"], uptake["time_max"]), (1.0, 4.0))
        self.assertAlmostEqual(uptake["rate (mmol g^-1 h^-1)"], -1.0)
        self.assertAlmostEqual(uptake["intercept"], 8.0)

    def test_load_excel_skips_sheets_with_mismatched_time_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mismatch.xlsx"
            with pd.ExcelWriter(path, engine="openpyxl") as writer:
                pd.DataFrame({"Time": [0, 1], "S1": [0.2, 0.4]}).to_excel(
                    writer,
                    sheet_name="OD",
                    index=False,
                )
                pd.DataFrame({"Time": [0, 2], "S1": [10, 8]}).to_excel(
                    writer,
                    sheet_name="Glucose",
                    index=False,
                )

            analyzer = DataAnalyzer()
            data = analyzer.load_excel(str(path))

        self.assertEqual(list(data.keys()), ["OD"])
        self.assertEqual(analyzer.skipped_sheets, ["Glucose"])


if __name__ == "__main__":
    unittest.main()
