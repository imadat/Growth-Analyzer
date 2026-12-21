import base64
import io
import math

import numpy as np
from matplotlib.colors import is_color_like
from matplotlib.figure import Figure

from services.figure_export_service import FigureExportService
from services.legend_plot_service import LegendPlotService
from services.plot_font_service import PlotFontService


class TimecoursePlotService:
    """Render customizable Electron time-course and comparison plots with matplotlib."""

    MARKERS = ("o", "s", "^", "D", "v", "p", "X", "P", "*")
    LINE_STYLES = ("-", "--", ":", "-.")

    @classmethod
    def render(cls, request: dict) -> dict:
        figure, context = cls._build_figure(request)
        png_data = ""
        if bool(context["config"].get("includePngPreview", True)):
            png = io.BytesIO()
            figure.savefig(png, format="png", dpi=144, facecolor="white", bbox_inches="tight")
            png_data = "data:image/png;base64," + base64.b64encode(png.getvalue()).decode("ascii")
        svg = io.StringIO()
        figure.savefig(svg, format="svg", facecolor="white", bbox_inches="tight")
        legend = None
        if bool(context["config"].get("includeLegendPreview", True)):
            legend = LegendPlotService.render(
                cls._legend_entries(context["series"], context["config"]),
                font_size=context["font_size"],
                line_width=context["line_width"],
                marker_size=context["marker_size"],
                dpi=144,
                rows=context["config"].get("legendRows"),
                columns=context["config"].get("legendColumns"),
                vertical=context["config"].get("legendVertical") is True,
            )
        return {
            "png": png_data,
            "svg": svg.getvalue(),
            "width_mm": context["width_mm"],
            "height_mm": context["height_mm"],
            "legend": legend,
            "renderer": "matplotlib",
        }

    @classmethod
    def export(cls, request: dict) -> dict | None:
        settings = request.get("output", {}) or {}
        figure, context = cls._build_figure(request)
        if str(settings.get("target", "figure")) == "legend":
            return LegendPlotService.export(
                cls._legend_entries(context["series"], context["config"]),
                settings,
                font_size=context["font_size"],
                line_width=context["line_width"],
                marker_size=context["marker_size"],
                rows=context["config"].get("legendRows"),
                columns=context["config"].get("legendColumns"),
                vertical=context["config"].get("legendVertical") is True,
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
    def _build_figure(cls, request: dict):
        PlotFontService.configure()
        config = request.get("config", {}) or {}
        width_mm = cls._positive_float(config.get("widthMm"), 85.0)
        height_mm = cls._positive_float(config.get("heightMm"), 70.0)
        font_size = cls._positive_float(config.get("fontSize"), 9.0)
        line_width = cls._positive_float(config.get("lineWidth"), 1.5)
        marker_size = cls._nonnegative_float(config.get("markerSize"), 3.5)
        figure = Figure(figsize=(width_mm / 25.4, height_mm / 25.4), dpi=144, facecolor="white")
        axis = figure.add_subplot(111)
        y_scale = cls._y_scale(config)
        axis.set_yscale(y_scale)

        series = request.get("series", [])
        if str(config.get("mode", "sample")) == "group":
            plotted = cls._plot_groups(axis, series, config, line_width, marker_size)
        else:
            plotted = cls._plot_samples(axis, series, config, line_width, marker_size)

        fill_regions = cls._draw_fill_regions(axis, config)
        if fill_regions and bool(config.get("enlargeFilledArea", False)):
            cls._focus_filled_area(axis, series, fill_regions)

        cls._apply_limits(axis, "x", config.get("xMin"), config.get("xMax"))
        cls._apply_limits(
            axis,
            "y",
            config.get("yMin"),
            config.get("yMax"),
            positive_only=y_scale == "log",
        )
        cls._apply_ticks(
            axis,
            "x",
            config.get("xTicks"),
            config.get("xTickInterval"),
        )
        cls._apply_ticks(
            axis,
            "y",
            config.get("yTicks"),
            config.get("yTickInterval"),
            positive_only=y_scale == "log",
        )

        x_label = str(config.get("xLabel", request.get("x_label", "Time")) or "Time")
        y_label = str(config.get("yLabel", request.get("y_label", "Value")) or request.get("y_label", "Value"))
        axis.set_xlabel(x_label if bool(config.get("showXLabel", True)) else "")
        axis.set_ylabel(y_label if bool(config.get("showYLabel", True)) else "")
        title = str(config.get("title", "")).strip() or y_label
        axis.set_title(title if bool(config.get("showTitle", False)) else "")
        cls._apply_grid(axis, cls._bool_config(config, "showGrid", True))
        axis.set_axisbelow(True)
        axis.tick_params(axis="both", labelsize=font_size)
        axis.tick_params(axis="x", labelbottom=bool(config.get("showXTickLabels", True)))
        axis.tick_params(axis="y", labelleft=bool(config.get("showYTickLabels", True)))
        axis.xaxis.label.set_fontsize(font_size)
        axis.yaxis.label.set_fontsize(font_size)
        axis.title.set_fontsize(font_size + 1)
        if plotted > 1 and bool(config.get("showLegend", True)):
            handles, labels = axis.get_legend_handles_labels()
            columns = LegendPlotService.resolve_columns(
                len(handles), config.get("legendRows"), config.get("legendColumns")
            )
            legend_items = LegendPlotService.order_items(
                list(zip(handles, labels)), columns,
                vertical=config.get("legendVertical") is True,
            )
            axis.legend(
                handles=[item[0] for item in legend_items],
                labels=[item[1] for item in legend_items],
                frameon=False,
                fontsize=max(font_size - 1, 1),
                ncol=columns,
            )
        if not plotted:
            message = (
                "No positive values to plot on a log scale"
                if y_scale == "log"
                else "No numeric values to plot"
            )
            axis.text(0.5, 0.5, message, ha="center", va="center", transform=axis.transAxes)
        PlotFontService.apply(figure)
        figure.tight_layout()
        return figure, {
            "config": config,
            "series": series,
            "font_size": font_size,
            "line_width": line_width,
            "marker_size": marker_size,
            "width_mm": width_mm,
            "height_mm": height_mm,
        }

    @classmethod
    def _legend_entries(cls, series: list[dict], config: dict) -> list[dict]:
        marker_style = cls._legend_marker_style(config)
        if str(config.get("mode", "sample")) != "group":
            return [
                {
                    "key": entry.get("name", "Series"),
                    "label": cls._sample_label(entry),
                    "color": str(entry.get("color", "#E69F00")),
                    "kind": "line",
                    "marker": "o",
                    **marker_style,
                }
                for entry in series
                if cls._points_for_scale(entry.get("points", []), config)
            ]

        entries = []
        seen = set()
        for entry in series:
            if not cls._points_for_scale(entry.get("points", []), config):
                continue
            group = str(entry.get("group", entry.get("name", "Group")))
            if group in seen:
                continue
            seen.add(group)
            group_config = config.get("groups", {}).get(group, {})
            entries.append(
                {
                    "label": group,
                    "color": str(
                        group_config.get("color", entry.get("color", "#E69F00"))
                    ),
                    "kind": "line",
                    "marker": cls._marker(group_config.get("marker")),
                    "lineStyle": cls._line_style(group_config.get("lineStyle")),
                    **marker_style,
                }
            )
        return entries

    @classmethod
    def _plot_samples(cls, axis, series, config, line_width, marker_size):
        plotted = 0
        marker_style = cls._plot_marker_style(config)
        for entry in series:
            points = cls._points_for_scale(entry.get("points", []), config)
            if not points:
                continue
            axis.plot(
                [point[0] for point in points],
                [point[1] for point in points],
                color=str(entry.get("color", "#E69F00")),
                marker="o" if marker_size > 0 else None,
                markersize=marker_size,
                linewidth=line_width,
                label=cls._sample_label(entry),
                **marker_style,
            )
            plotted += 1
        return plotted

    @classmethod
    def _sample_label(cls, entry):
        return str(entry.get("label") or "").strip() or str(entry.get("name", "Series"))

    @classmethod
    def _plot_groups(cls, axis, series, config, line_width, marker_size):
        grouped = {}
        for entry in series:
            group = str(entry.get("group", entry.get("name", "Group")))
            grouped.setdefault(group, []).append(entry)
        plotted = 0
        marker_style = cls._plot_marker_style(config)
        for group, entries in grouped.items():
            by_time = {}
            for entry in entries:
                for x_value, y_value in cls._points_for_scale(entry.get("points", []), config):
                    by_time.setdefault(x_value, []).append(y_value)
            if not by_time:
                continue
            x_values = np.array(sorted(by_time), dtype=float)
            means = np.array([np.mean(by_time[x]) for x in x_values], dtype=float)
            errors = np.array([cls._error(by_time[x], config) for x in x_values], dtype=float)
            group_config = config.get("groups", {}).get(group, {})
            color = str(group_config.get("color", entries[0].get("color", "#E69F00")))
            axis.plot(
                x_values,
                means,
                color=color,
                marker=cls._marker(group_config.get("marker")) if marker_size > 0 else None,
                linestyle=cls._line_style(group_config.get("lineStyle")),
                markersize=marker_size,
                linewidth=line_width,
                label=group,
                **marker_style,
            )
            if bool(config.get("showError", True)) and str(config.get("errorType", "Sample SD")) != "None":
                lower = means - errors
                upper = means + errors
                if cls._y_scale(config) == "log":
                    axis.fill_between(
                        x_values,
                        lower,
                        upper,
                        where=lower > 0,
                        color=color,
                        alpha=0.20,
                        linewidth=0,
                    )
                else:
                    axis.fill_between(x_values, lower, upper, color=color, alpha=0.20, linewidth=0)
            plotted += 1
        return plotted

    @classmethod
    def _plot_marker_style(cls, config):
        style = {}
        color = str(config.get("markerEdgeColor", "")).strip()
        if color and is_color_like(color):
            style["markeredgecolor"] = color
        if "markerEdgeWidth" in config:
            style["markeredgewidth"] = cls._nonnegative_float(
                config.get("markerEdgeWidth"),
                0.8,
            )
        return style

    @classmethod
    def _legend_marker_style(cls, config):
        plot_style = cls._plot_marker_style(config)
        style = {}
        if "markeredgecolor" in plot_style:
            style["markerEdgeColor"] = plot_style["markeredgecolor"]
        if "markeredgewidth" in plot_style:
            style["markerEdgeWidth"] = plot_style["markeredgewidth"]
        return style

    @classmethod
    def _marker(cls, value, default="o"):
        marker = str(value or "")
        return marker if marker in cls.MARKERS else default

    @classmethod
    def _line_style(cls, value):
        return value if value in cls.LINE_STYLES else "-"

    @classmethod
    def _error(cls, values, config):
        if len(values) < 2:
            return 0.0
        sd = float(np.std(values, ddof=1))
        error_type = str(config.get("errorType", "Sample SD"))
        if error_type == "SE":
            return sd / math.sqrt(len(values))
        if error_type == "95% CI":
            return sd / math.sqrt(len(values)) * 1.96
        if error_type == "None":
            return 0.0
        return sd

    @classmethod
    def _valid_points(cls, points):
        return [
            (float(point.get("x")), float(point.get("y")))
            for point in points
            if cls._finite(point.get("x")) and cls._finite(point.get("y"))
        ]

    @classmethod
    def _points_for_scale(cls, points, config):
        valid = cls._valid_points(points)
        if cls._y_scale(config) == "log":
            return [point for point in valid if point[1] > 0]
        return valid

    @staticmethod
    def _y_scale(config) -> str:
        return "log" if str(config.get("yScale", "linear")).strip().lower() == "log" else "linear"

    @classmethod
    def _draw_fill_regions(cls, axis, config):
        if not bool(config.get("fillCalculatedArea", False)):
            return []
        color = str(config.get("fillColor", "#d95f59")).strip()
        if not is_color_like(color):
            color = "#d95f59"
        alpha = cls._bounded_float(config.get("fillAlpha"), 0.15, 0.0, 1.0)
        regions = []
        for raw_region in config.get("fillRegions", []) or []:
            if not isinstance(raw_region, dict):
                continue
            low = cls._optional_float(raw_region.get("xMin"))
            high = cls._optional_float(raw_region.get("xMax"))
            if low is None or high is None:
                continue
            if high < low:
                low, high = high, low
            if high == low:
                continue
            axis.axvspan(low, high, color=color, alpha=alpha, linewidth=0, zorder=0)
            regions.append((low, high))
        return regions

    @classmethod
    def _focus_filled_area(cls, axis, series, regions):
        x_min = min(region[0] for region in regions)
        x_max = max(region[1] for region in regions)
        x_span = x_max - x_min
        x_margin = x_span * 0.05 if x_span > 0 else 0.5
        axis.set_xlim(x_min - x_margin, x_max + x_margin)

        y_values = [
            y_value
            for entry in series
            for x_value, y_value in cls._valid_points(entry.get("points", []))
            if any(low <= x_value <= high for low, high in regions)
            and (axis.get_yscale() != "log" or y_value > 0)
        ]
        if not y_values:
            return
        y_min = min(y_values)
        y_max = max(y_values)
        if axis.get_yscale() == "log":
            log_min = math.log(y_min)
            log_max = math.log(y_max)
            padding = (log_max - log_min) * 0.05 if log_min != log_max else math.log(1.05)
            axis.set_ylim(math.exp(log_min - padding), math.exp(log_max + padding))
            return
        if y_min == y_max:
            padding = (abs(y_max) if y_max else 1.0) * 0.05
        else:
            padding = (y_max - y_min) * 0.05
        axis.set_ylim(y_min - padding, y_max + padding)

    @staticmethod
    def _finite(value) -> bool:
        try:
            return math.isfinite(float(value))
        except (TypeError, ValueError):
            return False

    @staticmethod
    def _positive_float(value, default):
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return default
        return parsed if math.isfinite(parsed) and parsed > 0 else default

    @staticmethod
    def _nonnegative_float(value, default):
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return default
        return parsed if math.isfinite(parsed) and parsed >= 0 else default

    @staticmethod
    def _bounded_float(value, default, minimum, maximum):
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return default
        if not math.isfinite(parsed):
            return default
        return min(maximum, max(minimum, parsed))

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
    def _bool_config(config: dict, key: str, default: bool) -> bool:
        value = config.get(key, default)
        if isinstance(value, str):
            return value.strip().lower() not in {"0", "false", "no", "off", ""}
        return bool(value)

    @staticmethod
    def _apply_grid(axis, visible: bool):
        if visible:
            axis.grid(True, linewidth=0.45, alpha=0.55)
        else:
            axis.grid(False)

    @classmethod
    def _apply_limits(cls, axis, name, minimum, maximum, positive_only=False):
        low = cls._optional_float(minimum)
        high = cls._optional_float(maximum)
        if positive_only:
            low = low if low is not None and low > 0 else None
            high = high if high is not None and high > 0 else None
        if low is not None and high is not None and low >= high:
            return
        if name == "x":
            axis.set_xlim(left=low, right=high)
        else:
            axis.set_ylim(bottom=low, top=high)

    @classmethod
    def _tick_values(cls, value):
        if value is None:
            return []
        raw_values = value if isinstance(value, (list, tuple)) else str(value).replace(";", ",").split(",")
        parsed = [cls._optional_float(raw) for raw in raw_values]
        return [number for number in parsed if number is not None]

    @classmethod
    def _apply_ticks(cls, axis, name, values, interval, positive_only=False):
        ticks = cls._tick_values(values)
        if positive_only:
            ticks = [tick for tick in ticks if tick > 0]
        if not ticks:
            ticks = cls._interval_ticks(
                axis.get_xlim() if name == "x" else axis.get_ylim(),
                interval,
                positive_only=positive_only,
            )
        if not ticks:
            return
        # Matplotlib expands view limits to include every fixed tick. Keep the
        # configured (or automatic) range even when ticks lie outside it.
        if name == "x":
            limits = axis.get_xlim()
            axis.set_xticks(ticks)
            axis.set_xlim(limits)
        else:
            limits = axis.get_ylim()
            axis.set_yticks(ticks)
            axis.set_ylim(limits)

    @classmethod
    def _interval_ticks(cls, limits, interval, positive_only=False):
        step = cls._optional_float(interval)
        if step is None or step <= 0:
            return []
        low, high = sorted(float(value) for value in limits)
        start = math.ceil((low / step) - 1e-12) * step
        stop = math.floor((high / step) + 1e-12) * step
        count = int(math.floor(((stop - start) / step) + 1e-9)) + 1
        if count <= 0 or count > 2000:
            return []
        ticks = [start + (index * step) for index in range(count)]
        if positive_only:
            ticks = [tick for tick in ticks if tick > 0]
        return ticks
