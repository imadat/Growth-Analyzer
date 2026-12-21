import base64
import io
import math

from matplotlib.figure import Figure
from matplotlib.lines import Line2D
from matplotlib.patches import Patch

from services.figure_export_service import FigureExportService
from services.plot_font_service import PlotFontService


class LegendPlotService:
    """Render a publication-ready, legend-only matplotlib image."""

    @classmethod
    def render(
        cls,
        entries: list[dict],
        *,
        font_size: float = 9.0,
        font_family: str = PlotFontService.FAMILY,
        line_width: float = 1.5,
        marker_size: float = 3.5,
        dpi: int = 144,
        rows=None,
        columns=None,
        vertical=True,
    ) -> dict | None:
        built = cls._build_figure(
            entries,
            font_size=font_size,
            font_family=font_family,
            line_width=line_width,
            marker_size=marker_size,
            dpi=dpi,
            rows=rows,
            columns=columns,
            vertical=vertical,
        )
        if built is None:
            return None
        figure, entries, width_mm, height_mm = built

        png = io.BytesIO()
        figure.savefig(
            png,
            format="png",
            dpi=dpi,
            facecolor="white",
            bbox_inches="tight",
            pad_inches=0.04,
        )
        svg = io.StringIO()
        figure.savefig(
            svg,
            format="svg",
            facecolor="white",
            bbox_inches="tight",
            pad_inches=0.04,
        )
        return {
            "png": "data:image/png;base64," + base64.b64encode(png.getvalue()).decode("ascii"),
            "svg": svg.getvalue(),
            "width_mm": width_mm,
            "height_mm": height_mm,
            "entries": len(entries),
            "renderer": "matplotlib",
        }

    @classmethod
    def export(
        cls,
        entries: list[dict],
        output: dict | None = None,
        *,
        font_size: float = 9.0,
        font_family: str = PlotFontService.FAMILY,
        line_width: float = 1.5,
        marker_size: float = 3.5,
        rows=None,
        columns=None,
        vertical=True,
    ) -> dict | None:
        settings = output or {}
        dpi = settings.get("dpi", 300)
        build_dpi = FigureExportService.normalize_dpi(dpi)
        built = cls._build_figure(
            entries,
            font_size=font_size,
            font_family=font_family,
            line_width=line_width,
            marker_size=marker_size,
            dpi=build_dpi,
            rows=rows,
            columns=columns,
            vertical=vertical,
        )
        if built is None:
            return None
        figure, unique_entries, width_mm, height_mm = built
        rendered = FigureExportService.render(
            figure,
            settings.get("format", "svg"),
            dpi=dpi,
            transparent=bool(settings.get("transparent", False)),
        )
        return {
            **rendered,
            "width_mm": width_mm,
            "height_mm": height_mm,
            "entries": len(unique_entries),
        }

    @classmethod
    def _build_figure(
        cls,
        entries: list[dict],
        *,
        font_size: float,
        font_family: str,
        line_width: float,
        marker_size: float,
        dpi: int,
        rows=None,
        columns=None,
        vertical=True,
    ):
        entries = cls._unique_entries(entries)
        if not entries:
            return None

        max_label_length = max(len(entry["label"]) for entry in entries)
        item_width_mm = min(max(32.0, 18.0 + max_label_length * 1.6), 85.0)
        auto_columns = min(len(entries), 4, max(1, int(180.0 // item_width_mm)))
        columns = cls.resolve_columns(len(entries), rows, columns, default=auto_columns)
        rows = math.ceil(len(entries) / columns)
        width_mm = max(40.0, item_width_mm * columns)
        height_mm = max(14.0, 7.0 + rows * 8.0)

        PlotFontService.configure()
        figure = Figure(
            figsize=(width_mm / 25.4, height_mm / 25.4),
            dpi=dpi,
            facecolor="white",
        )
        axis = figure.add_subplot(111)
        axis.set_axis_off()
        ordered_entries = cls.order_items(entries, columns, vertical=vertical)
        handles = [
            cls._handle(entry, line_width=line_width, marker_size=marker_size)
            for entry in ordered_entries
        ]
        axis.legend(
            handles=handles,
            labels=[entry["label"] for entry in ordered_entries],
            loc="center",
            ncol=columns,
            frameon=False,
            fontsize=max(float(font_size), 1.0),
            columnspacing=1.4,
            handletextpad=0.6,
        )
        PlotFontService.apply(figure)
        figure.subplots_adjust(left=0, right=1, top=1, bottom=0)
        return figure, entries, width_mm, height_mm

    @staticmethod
    def order_items(items, columns, *, vertical=True):
        """Convert row-first order to matplotlib's column-first packing order."""
        if vertical:
            return items
        return [item for column in range(columns) for item in items[column::columns]]

    @classmethod
    def resolve_columns(cls, count, rows=None, columns=None, *, default=1):
        """Explicit columns take priority; otherwise derive columns from rows."""
        count = max(1, count)
        column_count = cls._positive_integer(columns)
        if column_count is not None:
            return min(column_count, count)
        row_count = cls._positive_integer(rows)
        if row_count is not None:
            return max(1, math.ceil(count / row_count))
        return min(count, max(1, default))

    @staticmethod
    def _positive_integer(value):
        if isinstance(value, bool):
            return None
        try:
            number = float(value)
        except (TypeError, ValueError, OverflowError):
            return None
        return int(number) if math.isfinite(number) and number.is_integer() and number > 0 else None

    @staticmethod
    def _handle(entry: dict, *, line_width: float, marker_size: float):
        color = str(entry.get("color", "#000000"))
        marker = str(entry.get("marker", "o"))
        if marker not in {"o", "s", "^", "D", "v", "p", "X", "P", "*"}:
            marker = "o"
        if entry.get("kind") == "line":
            return Line2D(
                [],
                [],
                color=color,
                linewidth=line_width,
                linestyle=entry.get("lineStyle") if entry.get("lineStyle") in ("-", "--", ":", "-.") else "-",
                marker=marker if marker_size > 0 else None,
                markersize=marker_size,
                markeredgecolor=entry.get("markerEdgeColor", color),
                markeredgewidth=entry.get("markerEdgeWidth", 0.8),
            )
        if entry.get("kind") == "marker":
            return Line2D(
                [],
                [],
                color=color,
                linestyle="None",
                marker=marker,
                markersize=marker_size,
                markerfacecolor=color,
                markeredgecolor=entry.get("markerEdgeColor", "white"),
                markeredgewidth=entry.get("markerEdgeWidth", 0.7),
            )
        return Patch(facecolor=color, edgecolor="black", linewidth=0.8)

    @staticmethod
    def _unique_entries(entries: list[dict]) -> list[dict]:
        result = []
        seen = set()
        for entry in entries:
            label = str(entry.get("label", "")).strip()
            key = entry.get("key", label)
            if not label or key in seen:
                continue
            seen.add(key)
            result.append({**entry, "label": label})
        return result
