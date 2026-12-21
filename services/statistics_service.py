import math

import numpy as np
import pandas as pd


class StatisticsService:
    @staticmethod
    def normalize_group_name(name: str, group_mode: str = "prefix", separator: str = "_") -> str:
        sample = str(name)
        if group_mode == "exact":
            return sample
        if separator and separator in sample:
            return sample.split(separator)[0].strip()
        return sample

    @staticmethod
    def make_grouped_metric_table(
        summary_df: pd.DataFrame,
        metric_name: str,
        group_mode: str = "prefix",
        separator: str = "_",
    ) -> pd.DataFrame:
        if summary_df is None or summary_df.empty or metric_name not in summary_df.columns:
            return pd.DataFrame(columns=["sample", "group", "value"])

        rows = []
        for sample, value in summary_df[metric_name].items():
            try:
                numeric = float(value)
            except (TypeError, ValueError):
                continue
            if math.isfinite(numeric):
                rows.append(
                    {
                        "sample": str(sample),
                        "group": StatisticsService.normalize_group_name(
                            sample,
                            group_mode=group_mode,
                            separator=separator,
                        ),
                        "value": numeric,
                    }
                )
        return pd.DataFrame(rows, columns=["sample", "group", "value"])

    @staticmethod
    def compute_group_summary(grouped: pd.DataFrame) -> pd.DataFrame:
        if grouped is None or grouped.empty:
            return pd.DataFrame(columns=["group", "n", "mean", "sd", "se", "ci95"])
        result = (
            grouped.groupby("group", sort=False)["value"]
            .agg(n="count", mean="mean", sd="std")
            .reset_index()
        )
        result["se"] = result["sd"] / np.sqrt(result["n"])
        result["ci95"] = result["se"] * 1.96
        return result

    @staticmethod
    def compute_tukey_kramer(
        summary_df: pd.DataFrame,
        metric_name: str,
        group_mode: str = "prefix",
        separator: str = "_",
        alpha: float = 0.05,
    ) -> pd.DataFrame:
        grouped = StatisticsService.make_grouped_metric_table(
            summary_df=summary_df,
            metric_name=metric_name,
            group_mode=group_mode,
            separator=separator,
        )
        group_count = grouped["group"].nunique() if not grouped.empty else 0
        if grouped.empty or group_count < 2 or len(grouped) <= group_count:
            return pd.DataFrame()

        try:
            from statsmodels.stats.multicomp import pairwise_tukeyhsd
        except ImportError as exc:
            raise ImportError("Tukey-Kramer requires statsmodels.") from exc

        result = pairwise_tukeyhsd(
            endog=grouped["value"],
            groups=grouped["group"],
            alpha=float(alpha),
        )
        return pd.DataFrame(
            data=result.summary().data[1:],
            columns=result.summary().data[0],
        )

    @classmethod
    def tukey_payload_from_rate(
        cls,
        rate: dict,
        metric_name: str,
        group_mode: str = "prefix",
        separator: str = ".",
        alpha: float = 0.05,
    ) -> dict:
        values = rate.get("values", {})
        summary_df = pd.DataFrame.from_dict(values, orient="index")
        summary_df.index = summary_df.index.astype(str)
        grouped = cls.make_grouped_metric_table(summary_df, metric_name, group_mode, separator)
        group_summary = cls.compute_group_summary(grouped)
        comparisons = cls.compute_tukey_kramer(
            summary_df,
            metric_name,
            group_mode=group_mode,
            separator=separator,
            alpha=alpha,
        )
        return {
            "status": "ok" if not comparisons.empty else "insufficient_data",
            "metric": metric_name,
            "alpha": float(alpha),
            "grouped_values": cls._records(grouped),
            "group_summary": cls._records(group_summary),
            "comparisons": cls._records(comparisons),
        }

    @staticmethod
    def _records(frame: pd.DataFrame) -> list[dict]:
        records = []
        for row in frame.to_dict(orient="records"):
            converted = {}
            for key, value in row.items():
                if pd.isna(value):
                    converted[str(key)] = None
                elif isinstance(value, (np.bool_, bool)):
                    converted[str(key)] = bool(value)
                elif isinstance(value, (np.integer,)):
                    converted[str(key)] = int(value)
                elif isinstance(value, (np.floating,)):
                    converted[str(key)] = float(value)
                else:
                    converted[str(key)] = value
            records.append(converted)
        return records
