import unittest

import pandas as pd

from services.statistics_service import StatisticsService


class StatisticsServiceTest(unittest.TestCase):
    def test_tukey_kramer_payload_contains_group_statistics_and_pairwise_result(self):
        rate = {
            "values": {
                "A.1": {"rate": 1.0},
                "A.2": {"rate": 1.1},
                "A.3": {"rate": 0.9},
                "B.1": {"rate": 2.0},
                "B.2": {"rate": 2.1},
                "B.3": {"rate": 1.9},
            }
        }

        payload = StatisticsService.tukey_payload_from_rate(
            rate,
            "rate",
            group_mode="prefix",
            separator=".",
            alpha=0.05,
        )

        self.assertEqual(payload["status"], "ok")
        self.assertEqual([row["group"] for row in payload["group_summary"]], ["A", "B"])
        self.assertEqual([row["n"] for row in payload["group_summary"]], [3, 3])
        self.assertEqual(len(payload["comparisons"]), 1)
        self.assertEqual(payload["comparisons"][0]["group1"], "A")
        self.assertEqual(payload["comparisons"][0]["group2"], "B")
        self.assertTrue(payload["comparisons"][0]["reject"])

    def test_group_summary_reports_sd_se_and_ci(self):
        grouped = pd.DataFrame(
            {"sample": ["A.1", "A.2"], "group": ["A", "A"], "value": [1.0, 3.0]}
        )

        summary = StatisticsService.compute_group_summary(grouped).iloc[0]

        self.assertAlmostEqual(float(summary["mean"]), 2.0)
        self.assertAlmostEqual(float(summary["sd"]), 2 ** 0.5)
        self.assertAlmostEqual(float(summary["se"]), 1.0)
        self.assertAlmostEqual(float(summary["ci95"]), 1.96)

    def test_tukey_returns_insufficient_data_for_one_group(self):
        payload = StatisticsService.tukey_payload_from_rate(
            {"values": {"A.1": {"rate": 1.0}, "A.2": {"rate": 1.1}}},
            "rate",
            separator=".",
        )

        self.assertEqual(payload["status"], "insufficient_data")
        self.assertEqual(payload["comparisons"], [])

    def test_tukey_returns_insufficient_data_without_residual_replication(self):
        payload = StatisticsService.tukey_payload_from_rate(
            {"values": {"A": {"rate": 1.0}, "B": {"rate": 2.0}}},
            "rate",
            group_mode="exact",
        )

        self.assertEqual(payload["status"], "insufficient_data")
        self.assertEqual(payload["comparisons"], [])

    def test_missing_metric_values_are_omitted_but_zero_is_retained(self):
        payload = StatisticsService.tukey_payload_from_rate(
            {
                "values": {
                    "A.1": {"rate": None},
                    "A.2": {"rate": ""},
                    "A.3": {"rate": float("nan")},
                    "B.1": {"rate": 0},
                }
            },
            "rate",
            separator=".",
        )

        self.assertEqual(payload["grouped_values"], [
            {"sample": "B.1", "group": "B", "value": 0.0}
        ])


if __name__ == "__main__":
    unittest.main()
