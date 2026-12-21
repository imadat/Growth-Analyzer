import math
from dataclasses import asdict, dataclass, field

import pandas as pd


@dataclass
class RateAnalysisConfig:
    y_range_sheet: str = "OD"
    use_y_range: bool = True
    y_min: float | None = 0.2
    y_max: float | None = 0.8
    use_time_range: bool = False
    time_min: float | None = None
    time_max: float | None = None
    dcw_coeff: float = 0.3
    time_unit: str = "hours"
    use_custom_time_ranges: bool = False
    custom_time_ranges: dict = field(default_factory=dict)

    @classmethod
    def from_dict(cls, raw: dict | None):
        raw = raw or {}
        return cls(
            y_range_sheet=str(raw.get("y_range_sheet", "OD") or "OD"),
            use_y_range=bool(raw.get("use_y_range", True)),
            y_min=_optional_float(raw.get("y_min", 0.2)),
            y_max=_optional_float(raw.get("y_max", 0.8)),
            use_time_range=bool(raw.get("use_time_range", False)),
            time_min=_optional_float(raw.get("time_min")),
            time_max=_optional_float(raw.get("time_max")),
            dcw_coeff=_float_or_default(raw.get("dcw_coeff", 0.3), 0.3),
            time_unit=_normalized_time_unit(raw.get("time_unit", "hours")),
            use_custom_time_ranges=bool(raw.get("use_custom_time_ranges", False)),
            custom_time_ranges=_normalized_custom_time_ranges(
                raw.get("custom_time_ranges")
            ),
        )

    def to_dict(self) -> dict:
        return asdict(self)

    @property
    def per_hour_factor(self) -> float:
        return {"hours": 1.0, "minutes": 60.0, "seconds": 3600.0}[self.time_unit]


def _optional_float(value):
    if value is None or str(value).strip() == "":
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _float_or_default(value, default):
    parsed = _optional_float(value)
    return default if parsed is None else parsed


def _normalized_time_unit(value) -> str:
    unit = str(value or "hours").strip().lower()
    return unit if unit in {"hours", "minutes", "seconds"} else "hours"


def _normalized_custom_time_ranges(value) -> dict:
    if not isinstance(value, dict):
        return {}
    normalized = {}
    for sample, value in value.items():
        if not isinstance(value, dict):
            continue
        settings = value
        if not {"enabled", "time_min", "time_max"}.intersection(value):
            entries = [entry for entry in value.values() if isinstance(entry, dict)]
            settings = value.get("growth")
            if not isinstance(settings, dict):
                settings = next(
                    (entry for entry in entries if bool(entry.get("enabled", False))),
                    entries[0] if entries else None,
                )
        if not isinstance(settings, dict):
            continue
        normalized[str(sample)] = {
            "enabled": bool(settings.get("enabled", False)),
            "time_min": _optional_float(settings.get("time_min")),
            "time_max": _optional_float(settings.get("time_max")),
        }
    return normalized


class RateService:
    """Build a JSON-safe sample-by-rate table for desktop frontends."""

    GROWTH_RATE_ITEM = "Specific growth rate \u03bc (/h)"

    @staticmethod
    def _custom_ranges(config: RateAnalysisConfig) -> dict | None:
        if not config.use_custom_time_ranges:
            return None
        return config.custom_time_ranges

    @classmethod
    def _analysis_kwargs(cls, config: RateAnalysisConfig) -> dict:
        return {
            "y_range_sheet": config.y_range_sheet,
            "y_min": config.y_min,
            "y_max": config.y_max,
            "use_y_range": config.use_y_range,
            "time_min": config.time_min,
            "time_max": config.time_max,
            "use_time_range": config.use_time_range,
            "dcw_coeff": config.dcw_coeff,
        }

    @classmethod
    def _calculate_rates(cls, analyzer, config: RateAnalysisConfig):
        kwargs = cls._analysis_kwargs(config)
        growth = analyzer.compute_growth_summary_by_column(
            **kwargs,
            sample_time_ranges=cls._custom_ranges(config),
        )
        uptake = analyzer.compute_uptake_rates_by_sheet(
            **kwargs,
            sample_time_ranges=cls._custom_ranges(config),
        )
        return growth, uptake

    @staticmethod
    def build_summary(analyzer, config: RateAnalysisConfig | dict | None = None) -> pd.DataFrame:
        if not isinstance(config, RateAnalysisConfig):
            config = RateAnalysisConfig.from_dict(config)

        growth, uptake = RateService._calculate_rates(analyzer, config)
        samples = growth["Compound"].astype(str).tolist()

        factor = config.per_hour_factor
        columns = {
            RateService.GROWTH_RATE_ITEM: (
                growth.set_index("Compound")["mu (1/h)"].reindex(samples) * factor
            )
        }
        for sheet, frame in uptake.items():
            indexed = frame.set_index("Sample")
            indexed.index = indexed.index.astype(str)
            columns[f"{sheet}; specific uptake rate"] = (
                indexed["rate (mmol g^-1 h^-1)"].reindex(samples) * factor
            )

        result = pd.DataFrame(columns, index=samples)
        result.index.name = "Sample"
        return result

    @classmethod
    def build_payload(cls, analyzer, config: RateAnalysisConfig | dict | None = None) -> dict:
        if not isinstance(config, RateAnalysisConfig):
            config = RateAnalysisConfig.from_dict(config)
        summary = cls.build_summary(analyzer, config)
        growth_frame, uptake = cls._calculate_rates(analyzer, config)
        growth = growth_frame.set_index("Compound")
        growth.index = growth.index.astype(str)
        factor = config.per_hour_factor

        values = {}
        details = {}
        for sample, row in summary.iterrows():
            sample_key = str(sample)
            values[sample_key] = {
                str(item): _json_number(value) for item, value in row.items()
            }
            growth_row = growth.loc[sample_key]
            details[sample_key] = {
                cls.GROWTH_RATE_ITEM: {
                    "value": _json_number(growth_row["mu (1/h)"] * factor),
                    "slope": _json_number(growth_row["slope (1/time)"]),
                    "intercept": _json_number(growth_row["intercept"]),
                    "r2": _json_number(growth_row["R^2"]),
                    "se": _json_number(growth_row["slope_SE"] * factor),
                    "slope_se": _json_number(growth_row["slope_SE"]),
                    "points": int(growth_row["points(n)"]),
                    "time_min": _json_number(growth_row["time_min"]),
                    "time_max": _json_number(growth_row["time_max"]),
                    "status": _fit_status(
                        growth_row["mu (1/h)"], int(growth_row["points(n)"])
                    ),
                }
            }

        for sheet, frame in uptake.items():
            item = f"{sheet}; specific uptake rate"
            indexed = frame.set_index("Sample")
            indexed.index = indexed.index.astype(str)
            for sample in summary.index.astype(str):
                row = indexed.loc[sample]
                details[sample][item] = {
                    "value": _json_number(row["rate (mmol g^-1 h^-1)"] * factor),
                    "slope": _json_number(row["rate (mmol g^-1 h^-1)"]),
                    "intercept": _json_number(row["intercept"]),
                    "r2": _json_number(row["R^2"]),
                    "se": _json_number(row["SE"] * factor),
                    "slope_se": _json_number(row["SE"]),
                    "points": int(row["points(n)"]),
                    "time_min": _json_number(row["time_min"]),
                    "time_max": _json_number(row["time_max"]),
                    "status": _fit_status(
                        row["rate (mmol g^-1 h^-1)"], int(row["points(n)"])
                    ),
                }
        return {
            "samples": [str(sample) for sample in summary.index],
            "items": [str(item) for item in summary.columns],
            "values": values,
            "details": details,
            "analysis": config.to_dict(),
        }


def _json_number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _fit_status(value, points: int) -> str:
    if _json_number(value) is not None:
        return "ok"
    return "insufficient_points" if points < 2 else "fit_failed"
