import base64
import io
import math

import numpy as np
from matplotlib.figure import Figure
from matplotlib.colors import is_color_like

from services.figure_export_service import FigureExportService
from services.legend_plot_service import LegendPlotService
from services.plot_font_service import PlotFontService


class RatePlotService:
    """Render publication-oriented specific-rate plots exclusively with matplotlib."""

    GROWTH_RATE_LABEL = "Specific growth rate \u03bc (/h)"

    OKABE_ITO = (
        "#E69F00",
        "#56B4E9",
        "#009E73",
        "#F0E442",
        "#0072B2",
        "#D55E00",
        "#CC79A7",
        "#000000",
    )
    MARKERS = ("o", "s", "^", "D", "v", "p", "X", "P", "*")

    @classmethod
    def render(cls, rate: dict, raw_config: dict | None = None) -> dict:
        figure, context = cls._build_figure(rate, raw_config)
        preview_dpi = context["preview_dpi"]
        png = io.BytesIO()
        figure.savefig(png, format="png", dpi=preview_dpi, facecolor="white", bbox_inches="tight")
        svg = io.StringIO()
        figure.savefig(svg, format="svg", facecolor="white", bbox_inches="tight")
        legend = LegendPlotService.render(
            cls._legend_entries(
                rate,
                context["config"],
                context["samples"],
                context["items"],
                context["axis_groups"],
            ),
            font_size=context["font_size"],
            font_family=context["font_family"],
            line_width=context["line_width"],
            marker_size=math.sqrt(cls._positive_float(context["config"].get("swarmMarkerSize"), 24.0)),
            dpi=preview_dpi,
        )
        return {
            "png": "data:image/png;base64," + base64.b64encode(png.getvalue()).decode("ascii"),
            "svg": svg.getvalue(),
            "width_mm": context["width_mm"],
            "height_mm": context["height_mm"],
            "rows": context["rows"],
            "columns": context["columns"],
            "legend": legend,
            "renderer": "matplotlib",
        }

    @classmethod
    def export(cls, rate: dict, raw_config: dict | None, output: dict | None = None) -> dict | None:
        settings = output or {}
        figure, context = cls._build_figure(rate, raw_config)
        if str(settings.get("target", "figure")) == "legend":
            return LegendPlotService.export(
                cls._legend_entries(
                    rate,
                    context["config"],
                    context["samples"],
                    context["items"],
                    context["axis_groups"],
                ),
                settings,
                font_size=context["font_size"],
                font_family=context["font_family"],
                line_width=context["line_width"],
                marker_size=math.sqrt(cls._positive_float(context["config"].get("swarmMarkerSize"), 24.0)),
            )
        rendered = FigureExportService.render(
            figure,
            settings.get("format", "svg"),
            dpi=settings.get("dpi", 300),
            transparent=bool(settings.get("transparent", False)),
        )
        return {
            **rendered,
            "width_mm": context["width_mm"],
            "height_mm": context["height_mm"],
        }

    @classmethod
    def _build_figure(cls, rate: dict, raw_config: dict | None = None):
        PlotFontService.configure()
        config = dict(raw_config or {})
        config["items"] = dict(config.get("items", {}))
        for item, label in rate.get("customItems", {}).items():
            config["items"][item] = {
                "label": label, "yLabel": label,
                **config["items"].get(item, {}),
            }
        samples = [
            sample
            for sample in rate.get("samples", [])
            if config.get("samples", {}).get(sample, {}).get("enabled", True)
        ]
        items = [
            item
            for item in rate.get("items", [])
            if config.get("items", {}).get(item, {}).get("enabled", True)
        ]
        axis_groups = cls._axis_groups(samples, config)
        separate = str(config.get("plotMode", "Separate")) == "Separate"
        panel_count = max(len(items), 1) if separate else 1
        nrows, ncols = cls._subplot_layout(panel_count, config) if separate else (1, 1)

        panel_width_mm = cls._positive_float(config.get("plotWidthMm"), 140.0)
        panel_height_mm = cls._positive_float(config.get("plotHeightMm"), 90.0)
        width_mm = panel_width_mm * ncols
        height_mm = panel_height_mm * nrows
        preview_dpi = int(cls._positive_float(config.get("previewDpi"), 144.0))
        font_size = cls._positive_float(config.get("fontSize"), 9.0)
        font_family = PlotFontService.FAMILY
        line_width = cls._positive_float(config.get("lineWidth"), 0.8)

        figure = Figure(
            figsize=(width_mm / 25.4, height_mm / 25.4),
            dpi=preview_dpi,
            facecolor="white",
        )
        axes = figure.subplots(nrows, ncols, squeeze=False).reshape(-1)

        if not items or not axis_groups:
            cls._draw_empty(axes[0], font_size, font_family)
        elif separate:
            for axis, item in zip(axes, items):
                cls._draw_axis(axis, rate, config, axis_groups, [item], font_size, font_family)
        else:
            cls._draw_axis(axes[0], rate, config, axis_groups, items, font_size, font_family)
        for unused in axes[panel_count:]:
            unused.set_visible(False)

        PlotFontService.apply(figure)
        figure.tight_layout(pad=1.0)
        return figure, {
            "config": config,
            "samples": samples,
            "items": items,
            "axis_groups": axis_groups,
            "preview_dpi": preview_dpi,
            "font_size": font_size,
            "font_family": font_family,
            "line_width": line_width,
            "width_mm": width_mm,
            "height_mm": height_mm,
            "rows": nrows,
            "columns": ncols,
        }

    @classmethod
    def _legend_entries(
        cls,
        rate: dict,
        config: dict,
        samples: list[str],
        items: list[str],
        axis_groups: list[tuple[str, list[str]]],
    ) -> list[dict]:
        if not samples or not items:
            return []
        if str(config.get("colorMode", "sample")) == "item":
            return [
                {
                    "label": cls._plot_text(config.get("items", {}).get(item, {}).get("label", item) or item),
                    "color": cls._bar_color(config, "", samples[0], item, index),
                    "kind": "patch",
                }
                for index, item in enumerate(items)
            ]
        first_item = items[0]
        grouped = str(config.get("xAxisMode", config.get("yAxisMode", "sample"))) == "group"
        return [
            {
                "key": category,
                "label": cls._category_label(category, config),
                "color": cls._bar_color(config, category, members[0], first_item, 0),
                "kind": "line" if grouped else "patch",
                "marker": cls._group_marker(config, category),
                "lineStyle": cls._group_line_style(config, category),
                **cls._marker_edge_style(config),
            }
            for category, members in axis_groups
            if members
        ]

    @classmethod
    def _subplot_layout(cls, panel_count: int, config: dict) -> tuple[int, int]:
        requested_rows = cls._optional_positive_int(config.get("layoutRows"))
        requested_columns = cls._optional_positive_int(config.get("layoutColumns"))
        if requested_rows is not None and requested_columns is not None:
            if requested_rows * requested_columns < panel_count:
                raise ValueError(
                    "The requested grid does not have enough cells for all Rate plots."
                )
            return requested_rows, requested_columns
        if requested_columns is not None:
            return math.ceil(panel_count / requested_columns), requested_columns
        if requested_rows is not None:
            return requested_rows, math.ceil(panel_count / requested_rows)

        container_width = cls._positive_float(config.get("containerWidthPx"), 900.0)
        minimum_width = cls._positive_float(config.get("minimumPanelWidthPx"), 360.0)
        max_columns = max(1, int(cls._positive_float(config.get("maxColumns"), 3.0)))
        columns = min(panel_count, max_columns, max(1, int(container_width // minimum_width)))
        return math.ceil(panel_count / columns), columns

    @classmethod
    def _axis_groups(cls, samples: list[str], config: dict) -> list[tuple[str, list[str]]]:
        mode = str(config.get("xAxisMode", config.get("yAxisMode", "sample")))
        separator = str(config.get("separator", "."))
        sample_config = config.get("samples", {})
        groups = {}
        for sample in samples:
            if mode == "group" and separator and separator in sample:
                label = sample.split(separator)[0].strip()
            elif mode == "custom":
                label = str(sample_config.get(sample, {}).get("label", sample)).strip() or sample
            else:
                label = sample
            groups.setdefault(label, []).append(sample)
        return list(groups.items())

    @classmethod
    def _category_label(cls, category, config):
        mode = str(config.get("xAxisMode", config.get("yAxisMode", "sample")))
        if mode == "sample":
            label = config.get("samples", {}).get(category, {}).get("label")
            return cls._plot_text(str(label or "").strip() or category)
        return cls._plot_text(category)

    @classmethod
    def _draw_axis(
        cls,
        axis,
        rate: dict,
        config: dict,
        axis_groups: list[tuple[str, list[str]]],
        items: list[str],
        font_size: float,
        font_family: str,
    ):
        labels = [cls._category_label(label, config) for label, _ in axis_groups]
        log_scale = cls._y_scale(config, items) == "log"
        has_plottable_values = False
        x_base = np.arange(len(labels), dtype=float)
        item_count = max(len(items), 1)
        full_width = min(cls._positive_float(config.get("barWidth"), 0.72), 0.95)
        bar_width = full_width / item_count
        offsets = (np.arange(item_count) - (item_count - 1) / 2.0) * bar_width

        for item_index, item in enumerate(items):
            item_config = config.get("items", {}).get(item, {})
            invert = bool(item_config.get("invert", False))
            means = []
            errors = []
            colors = []
            member_values = []
            for category, members in axis_groups:
                values = [rate.get("values", {}).get(sample, {}).get(item) for sample in members]
                values = [float(value) for value in values if cls._finite(value)]
                if invert:
                    values = [-value for value in values]
                if log_scale:
                    values = [value for value in values if value > 0]
                has_plottable_values = has_plottable_values or bool(values)
                member_values.append(values)
                means.append(float(np.mean(values)) if values else np.nan)
                errors.append(cls._error(values, config))
                colors.append(cls._bar_color(config, category, members[0], item, item_index))

            x = x_base + offsets[item_index]
            plot_errors = errors
            if log_scale:
                plot_errors = [
                    min(error, mean * (1.0 - 1e-9))
                    if cls._finite(mean) and mean > 0 and cls._finite(error)
                    else 0.0
                    for mean, error in zip(means, errors)
                ]
            bars = axis.bar(
                x,
                means,
                width=bar_width * 0.86,
                color=colors,
                edgecolor="black",
                linewidth=cls._positive_float(config.get("lineWidth"), 0.8),
                label=cls._plot_text(item_config.get("label", item) or item),
                yerr=plot_errors if bool(config.get("showError", True)) else None,
                error_kw={"ecolor": "black", "elinewidth": 0.8, "capsize": 2.5},
                zorder=3,
            )
            for bar, (category, _) in zip(bars.patches, axis_groups):
                bar.set_linestyle(cls._group_line_style(config, category))
            if bool(config.get("showSwarm", True)):
                cls._draw_swarm(
                    axis,
                    x,
                    member_values,
                    colors,
                    [category for category, _ in axis_groups],
                    config,
                )
            if bool(config.get("showValues", False)):
                for x_value, mean in zip(x, means):
                    if cls._finite(mean):
                        axis.annotate(
                            cls._format_number(mean),
                            (x_value, mean),
                            xytext=(0, 4 if mean >= 0 else -4),
                            textcoords="offset points",
                            ha="center",
                            va="bottom" if mean >= 0 else "top",
                            fontsize=max(font_size - 1, 1),
                            fontfamily=font_family,
                        )

        axis.set_xticks(x_base, labels=labels)
        rotation = cls._x_tick_label_angle(config)
        axis.tick_params(axis="x", labelrotation=rotation)
        for label in axis.get_xticklabels():
            label.set_rotation_mode("anchor")
            if rotation > 0:
                label.set_ha("right")
            elif rotation < 0:
                label.set_ha("left")
            else:
                label.set_ha("center")
        axis.set_xlabel(
            cls._plot_text(config.get("xLabel", "Sample") or "Sample")
            if bool(config.get("showXLabel", True))
            else ""
        )
        cls._apply_y_axis(axis, config, items)
        if log_scale and not has_plottable_values:
            axis.text(
                0.5,
                0.5,
                "No positive values to plot on a log scale",
                ha="center",
                va="center",
                transform=axis.transAxes,
                fontsize=font_size,
                fontfamily=font_family,
            )

        title_override = str(config.get("title", "")).strip()
        if len(items) == 1:
            item_config = config.get("items", {}).get(items[0], {})
            default_title = cls._plot_text(item_config.get("label", items[0]) or items[0])
        else:
            default_title = "Specific rates"
        axis.set_title(cls._plot_text(title_override) or default_title if bool(config.get("showTitle", True)) else "")
        if not log_scale:
            axis.axhline(0, color="#333333", linewidth=0.6, zorder=2)
        cls._apply_grid(axis, cls._bool_config(config, "showGrid", True))
        axis.set_axisbelow(True)
        axis.tick_params(axis="both", labelsize=font_size)
        axis.tick_params(axis="x", labelbottom=bool(config.get("showXTickLabels", True)))
        axis.tick_params(axis="y", labelleft=bool(config.get("showYTickLabels", True)))
        for label in [*axis.get_xticklabels(), *axis.get_yticklabels()]:
            label.set_fontfamily(font_family)
        axis.xaxis.label.set_fontfamily(font_family)
        axis.yaxis.label.set_fontfamily(font_family)
        axis.title.set_fontfamily(font_family)
        axis.xaxis.label.set_fontsize(font_size)
        axis.yaxis.label.set_fontsize(font_size)
        axis.title.set_fontsize(font_size + 1)
        if len(items) > 1 and bool(config.get("showLegend", True)):
            axis.legend(frameon=False, fontsize=max(font_size - 1, 1))

    @classmethod
    def _apply_y_axis(cls, axis, config: dict, items: list[str]):
        scale = cls._y_scale(config, items)
        if len(items) == 1:
            item = items[0]
            item_config = config.get("items", {}).get(item, {})
            label = cls._plot_text(item_config.get("yLabel", item_config.get("label", item)) or item)
            y_min = cls._optional_float(item_config.get("yMin"))
            y_max = cls._optional_float(item_config.get("yMax"))
            ticks = cls._parse_ticks(item_config.get("yTicks"))
        else:
            label = cls._plot_text(config.get("yLabel", "Rate") or "Rate")
            y_min = cls._optional_float(config.get("yMin"))
            y_max = cls._optional_float(config.get("yMax"))
            ticks = cls._parse_ticks(config.get("yTicks"))
        if scale == "log":
            y_min = y_min if y_min is not None and y_min > 0 else None
            y_max = y_max if y_max is not None and y_max > 0 else None
            ticks = [tick for tick in (ticks or []) if tick > 0] or None
        axis.set_yscale(scale)
        axis.set_ylabel(label if bool(config.get("showYLabel", True)) else "")
        if y_min is not None or y_max is not None:
            axis.set_ylim(bottom=y_min, top=y_max)
        if ticks:
            axis.set_yticks(ticks)

    @staticmethod
    def _y_scale(config: dict, items: list[str]) -> str:
        value = config.get("yScale", "linear")
        if len(items) == 1:
            value = config.get("items", {}).get(items[0], {}).get("yScale", value)
        return "log" if str(value).strip().lower() == "log" else "linear"

    @classmethod
    def _draw_swarm(cls, axis, centers, values_by_category, colors, categories, config):
        jitter = cls._positive_float(config.get("swarmJitter"), 0.10)
        marker_size = cls._positive_float(config.get("swarmMarkerSize"), 24.0)
        for center, values, color, category in zip(centers, values_by_category, colors, categories):
            if not values:
                continue
            offsets = np.array([0.0]) if len(values) == 1 else np.linspace(-jitter, jitter, len(values))
            axis.scatter(
                np.full(len(values), center) + offsets,
                values,
                s=marker_size,
                color=color,
                marker=cls._group_marker(config, category),
                edgecolor=cls._marker_edge_style(config)["markerEdgeColor"],
                linewidth=cls._marker_edge_style(config)["markerEdgeWidth"],
                zorder=5,
            )

    @classmethod
    def _group_marker(cls, config: dict, category: str) -> str:
        if str(config.get("xAxisMode", config.get("yAxisMode", "sample"))) != "group":
            return "o"
        marker = str(config.get("groups", {}).get(category, {}).get("marker", "o"))
        return marker if marker in cls.MARKERS else "o"

    @staticmethod
    def _group_line_style(config: dict, category: str) -> str:
        if str(config.get("xAxisMode", config.get("yAxisMode", "sample"))) != "group":
            return "-"
        style = config.get("groups", {}).get(category, {}).get("lineStyle", "-")
        return style if style in ("-", "--", ":", "-.") else "-"

    @classmethod
    def _marker_edge_style(cls, config: dict) -> dict:
        color = config.get("markerEdgeColor", "#ffffff")
        width = cls._optional_float(config.get("markerEdgeWidth"))
        return {
            "markerEdgeColor": color if isinstance(color, str) and is_color_like(color) else "#ffffff",
            "markerEdgeWidth": width if width is not None and width >= 0 else 0.7,
        }

    @classmethod
    def _bar_color(cls, config: dict, category: str, sample: str, item: str, item_index: int):
        if str(config.get("colorMode", "sample")) == "item":
            return str(config.get("items", {}).get(item, {}).get("color", cls.OKABE_ITO[item_index % len(cls.OKABE_ITO)]))
        mode = str(config.get("xAxisMode", config.get("yAxisMode", "sample")))
        if mode == "group":
            return str(config.get("groups", {}).get(category, {}).get("color", cls.OKABE_ITO[item_index % len(cls.OKABE_ITO)]))
        return str(config.get("samples", {}).get(sample, {}).get("color", cls.OKABE_ITO[item_index % len(cls.OKABE_ITO)]))

    @classmethod
    def _error(cls, values: list[float], config: dict):
        if len(values) < 2 or not bool(config.get("showError", True)):
            return 0.0
        error_type = str(config.get("errorType", "Sample SD"))
        if error_type == "None":
            return 0.0
        sd = float(np.std(values, ddof=1))
        if error_type == "SE":
            return sd / math.sqrt(len(values))
        if error_type == "95% CI":
            return sd / math.sqrt(len(values)) * 1.96
        return sd

    @staticmethod
    def _draw_empty(axis, font_size, font_family):
        axis.text(0.5, 0.5, "No valid specific-rate values", ha="center", va="center", transform=axis.transAxes, fontsize=font_size, fontfamily=font_family)
        axis.set_axis_off()

    @staticmethod
    def _parse_ticks(value):
        if value is None or str(value).strip() == "":
            return None
        ticks = []
        for part in str(value).split(","):
            try:
                tick = float(part.strip())
            except (TypeError, ValueError):
                continue
            if math.isfinite(tick):
                ticks.append(tick)
        return ticks or None

    @staticmethod
    def _finite(value) -> bool:
        try:
            return math.isfinite(float(value))
        except (TypeError, ValueError):
            return False

    @staticmethod
    def _positive_float(value, default: float) -> float:
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return default
        return parsed if math.isfinite(parsed) and parsed > 0 else default

    @staticmethod
    def _optional_float(value):
        if value is None or str(value).strip() == "":
            return None
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return None
        return parsed if math.isfinite(parsed) else None

    @staticmethod
    def _optional_positive_int(value):
        if value is None or str(value).strip() == "":
            return None
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            raise ValueError("Grid rows and columns must be positive integers.")
        if not math.isfinite(parsed) or parsed < 1 or not parsed.is_integer():
            raise ValueError("Grid rows and columns must be positive integers.")
        return int(parsed)

    @classmethod
    def _x_tick_label_angle(cls, config: dict) -> float:
        angle = cls._optional_float(config.get("xTickLabelAngle"))
        return min(180.0, max(-180.0, angle if angle is not None else 0.0))

    @staticmethod
    def _format_number(value: float) -> str:
        magnitude = abs(value)
        if magnitude and (magnitude < 0.001 or magnitude >= 10000):
            return f"{value:.2e}"
        return f"{value:.4g}"

    @staticmethod
    def _bool_config(config: dict, key: str, default: bool) -> bool:
        value = config.get(key, default)
        if isinstance(value, str):
            return value.strip().lower() not in {"0", "false", "no", "off", ""}
        return bool(value)

    @staticmethod
    def _apply_grid(axis, visible: bool):
        if visible:
            axis.grid(True, axis="y", linewidth=0.45, alpha=0.55)
        else:
            axis.grid(False, axis="y")

    @classmethod
    def _plot_text(cls, value) -> str:
        text = str(value or "")
        cleaned = text.encode("utf-8", "replace").decode("utf-8", "replace")
        if "Specific growth rate" in cleaned and "(/h)" in cleaned:
            return cls.GROWTH_RATE_LABEL
        return cleaned
