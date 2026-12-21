import unittest

import pandas as pd

from data_analysis import DataAnalyzer
from services.rate_service import RateAnalysisConfig, RateService


class RateServiceTest(unittest.TestCase):
    def setUp(self):
        self.analyzer = DataAnalyzer()
        self.analyzer.data = {
            "OD": pd.DataFrame(
                {
                    "control.1": [0.2, 0.4, 0.8],
                    "control.2": [0.2, 0.5, 0.9],
                },
                index=[0, 1, 2],
            ),
            "Glucose": pd.DataFrame(
                {
                    "control.1": [10, 8, 6],
                    "control.2": [11, 9, 7],
                },
                index=[0, 1, 2],
            ),
        }

    def test_payload_is_sample_by_rate_and_json_safe(self):
        payload = RateService.build_payload(
            self.analyzer,
            RateAnalysisConfig(use_y_range=False, dcw_coeff=0.3),
        )

        self.assertEqual(payload["samples"], ["control.1", "control.2"])
        self.assertEqual(
            payload["items"],
            ["Specific growth rate \u03bc (/h)", "Glucose; specific uptake rate"],
        )
        self.assertIsInstance(
            payload["values"]["control.1"]["Specific growth rate \u03bc (/h)"], float
        )
        details = payload["details"]["control.1"]["Specific growth rate \u03bc (/h)"]
        self.assertEqual(details["points"], 3)
        self.assertEqual(details["time_min"], 0.0)
        self.assertEqual(details["time_max"], 2.0)
        self.assertIsInstance(details["r2"], float)
        self.assertIsInstance(details["slope"], float)
        self.assertIsInstance(details["intercept"], float)
        self.assertIsInstance(details["slope_se"], float)
        self.assertEqual(details["status"], "ok")
        uptake_details = payload["details"]["control.1"]["Glucose; specific uptake rate"]
        self.assertIsInstance(uptake_details["intercept"], float)
        self.assertEqual(uptake_details["status"], "ok")

    def test_payload_explains_an_unavailable_fit(self):
        payload = RateService.build_payload(
            self.analyzer,
            RateAnalysisConfig(
                use_y_range=False,
                use_time_range=True,
                time_min=99,
                time_max=100,
            ),
        )

        for item in payload["items"]:
            detail = payload["details"]["control.1"][item]
            self.assertEqual(detail["status"], "insufficient_points")
            self.assertEqual(detail["points"], 0)
            self.assertIsNone(detail["slope"])
            self.assertIsNone(detail["intercept"])

    def test_config_defaults_match_electron_rate_defaults(self):
        config = RateAnalysisConfig.from_dict({})

        self.assertEqual(config.y_range_sheet, "OD")
        self.assertTrue(config.use_y_range)
        self.assertEqual(config.dcw_coeff, 0.3)
        self.assertEqual(config.time_unit, "hours")

    def test_minutes_are_converted_to_per_hour_rates(self):
        hourly = RateService.build_payload(
            self.analyzer,
            RateAnalysisConfig(use_y_range=False, time_unit="hours"),
        )
        minutes = RateService.build_payload(
            self.analyzer,
            RateAnalysisConfig(use_y_range=False, time_unit="minutes"),
        )
        item = RateService.GROWTH_RATE_ITEM

        self.assertAlmostEqual(
            minutes["values"]["control.1"][item],
            hourly["values"]["control.1"][item] * 60.0,
        )
        uptake_item = "Glucose; specific uptake rate"
        self.assertAlmostEqual(
            minutes["values"]["control.1"][uptake_item],
            hourly["values"]["control.1"][uptake_item] * 60.0,
        )

    def test_custom_range_is_shared_by_growth_and_rates_for_each_sample(self):
        config = RateAnalysisConfig.from_dict(
            {
                "use_y_range": False,
                "use_time_range": True,
                "time_min": 0,
                "time_max": 2,
                "use_custom_time_ranges": True,
                "custom_time_ranges": {
                    "control.1": {"enabled": True, "time_min": 0, "time_max": 1}
                },
            }
        )

        payload = RateService.build_payload(self.analyzer, config)
        growth = payload["details"]["control.1"][RateService.GROWTH_RATE_ITEM]
        uptake = payload["details"]["control.1"]["Glucose; specific uptake rate"]
        fallback = payload["details"]["control.2"][RateService.GROWTH_RATE_ITEM]

        self.assertEqual((growth["time_min"], growth["time_max"]), (0.0, 1.0))
        self.assertEqual((uptake["time_min"], uptake["time_max"]), (0.0, 1.0))
        self.assertEqual((fallback["time_min"], fallback["time_max"]), (0.0, 2.0))
        self.assertEqual(config.custom_time_ranges["control.1"]["time_min"], 0.0)

    def test_legacy_per_item_custom_range_is_migrated_to_one_sample_range(self):
        config = RateAnalysisConfig.from_dict(
            {
                "use_custom_time_ranges": True,
                "custom_time_ranges": {
                    "control.1": {
                        "growth": {"enabled": True, "time_min": 0, "time_max": 1},
                        "uptake:Glucose": {"enabled": True, "time_min": 1, "time_max": 2},
                    }
                },
            }
        )

        self.assertEqual(
            config.custom_time_ranges["control.1"],
            {"enabled": True, "time_min": 0.0, "time_max": 1.0},
        )


if __name__ == "__main__":
    unittest.main()
