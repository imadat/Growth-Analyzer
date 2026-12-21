import base64
import unittest
from xml.etree import ElementTree

import matplotlib as mpl
from matplotlib.backends.backend_agg import FigureCanvasAgg

from services.legend_plot_service import LegendPlotService
from services.timecourse_plot_service import TimecoursePlotService


class LegendLayoutTest(unittest.TestCase):
    def setUp(self):
        self.series = [
            {"name": f"{group}.{replicate}", "group": group,
             "points": [{"x": 0, "y": index + 1}, {"x": 1, "y": index + 2}]}
            for index, group in enumerate("ABCDEF") for replicate in (1, 2)
        ]

    def dimensions(self, figure):
        canvas = FigureCanvasAgg(figure)
        canvas.draw()
        legend = figure.axes[0].get_legend()
        positions = [text.get_window_extent(canvas.get_renderer()) for text in legend.get_texts()]
        return len({round(p.y0, 1) for p in positions}), len({round(p.x0, 1) for p in positions})

    @staticmethod
    def svg_legend_rows(svg):
        root = ElementTree.fromstring(svg)
        texts = root.findall(".//svg:g[@id='legend_1']//svg:text", {"svg": "http://www.w3.org/2000/svg"})
        rows = {}
        for text in texts:
            rows.setdefault(round(float(text.attrib["y"]), 1), []).append(
                (float(text.attrib["x"]), "".join(text.itertext()))
            )
        return [[label for _, label in sorted(row)] for _, row in sorted(rows.items())]

    def test_legend_direction_applies_to_preview_figure_and_standalone_exports(self):
        for count in (5, 6):
            horizontal = [list("ABC"), list("DEF"[:count - 3])]
            vertical = [list("ACE"), list("BDF"[:count - 3])]
            for setting, expected in [({}, horizontal), ({"legendVertical": False}, horizontal), ({"legendVertical": True}, vertical)]:
                with self.subTest(count=count, setting=setting), mpl.rc_context({"svg.fonttype": "none"}):
                    request = {
                        "series": self.series[:count * 2],
                        "config": {"mode": "group", "legendColumns": 3, "includePngPreview": False, **setting},
                    }
                    preview = TimecoursePlotService.render(request)
                    self.assertEqual(self.svg_legend_rows(preview["svg"]), expected)
                    self.assertEqual(self.svg_legend_rows(preview["legend"]["svg"]), expected)
                    for target in ("figure", "legend"):
                        exported = TimecoursePlotService.export({
                            **request, "output": {"target": target, "format": "svg"},
                        })
                        svg = base64.b64decode(exported["data"]).decode("utf-8")
                        self.assertEqual(self.svg_legend_rows(svg), expected)

    def test_reordering_keeps_styles_matched_to_labels(self):
        colors = ["#ff0000", "#00ff00", "#0000ff", "#cc0000", "#00cc00"]
        markers = ["o", "s", "^", "D", "v"]
        styles = ["-", "--", ":", "-.", "-"]
        entries = [
            {"label": label, "kind": "line", "color": color, "marker": marker, "lineStyle": style}
            for label, color, marker, style in zip("ABCDE", colors, markers, styles)
        ]
        figure, *_ = LegendPlotService._build_figure(
            entries, font_size=9, font_family="Noto Sans JP", line_width=1.5,
            marker_size=3.5, dpi=144, columns=3, vertical=False,
        )
        legend = figure.axes[0].get_legend()
        for text, handle in zip(legend.get_texts(), legend.legend_handles):
            index = "ABCDE".index(text.get_text())
            self.assertEqual(handle.get_color(), colors[index])
            self.assertEqual(handle.get_marker(), markers[index])
            self.assertEqual(handle.get_linestyle(), styles[index])

    def test_inline_legend_uses_rows_columns_or_auto_without_losing_entries(self):
        for settings, expected in [
            ({}, (6, 1)),
            ({"legendRows": "", "legendColumns": ""}, (6, 1)),
            ({"legendRows": 2}, (2, 3)),
            ({"legendColumns": 2}, (3, 2)),
            ({"legendRows": 1, "legendColumns": 2}, (3, 2)),
            ({"legendColumns": 99}, (1, 6)),
        ]:
            with self.subTest(settings=settings):
                figure, _ = TimecoursePlotService._build_figure({
                    "series": self.series, "config": {"mode": "group", **settings},
                })
                self.assertEqual(self.dimensions(figure), expected)
                self.assertEqual(len(figure.axes[0].get_legend().get_texts()), 6)

    def test_sample_legend_counts_independent_samples(self):
        figure, _ = TimecoursePlotService._build_figure({
            "series": self.series,
            "config": {"legendRows": 4, "widthMm": 120},
        })
        self.assertEqual(self.dimensions(figure), (4, 3))
        self.assertEqual(len(figure.axes[0].get_legend().get_texts()), 12)

    def test_standalone_layout_and_exports_match_requested_dimensions_when_hidden(self):
        for rows, columns, expected in [(2, None, (2, 3)), (None, 2, (3, 2)), (1, None, (1, 6))]:
            with self.subTest(rows=rows, columns=columns):
                config = {"mode": "group", "showLegend": False, "legendRows": rows, "legendColumns": columns}
                entries = TimecoursePlotService._legend_entries(self.series, config)
                built = LegendPlotService._build_figure(
                    entries, font_size=9, font_family="Noto Sans JP", line_width=1.5,
                    marker_size=3.5, dpi=144, rows=rows, columns=columns,
                )
                figure, _, width, height = built
                self.assertEqual(self.dimensions(figure), expected)
                request = {"series": self.series, "config": config}
                preview = TimecoursePlotService.render(request)["legend"]
                exported = TimecoursePlotService.export({**request, "output": {"target": "legend", "format": "svg"}})
                self.assertEqual(preview["entries"], 6)
                self.assertEqual(exported["entries"], 6)
                self.assertEqual((preview["width_mm"], preview["height_mm"]), (width, height))
                self.assertEqual((exported["width_mm"], exported["height_mm"]), (width, height))

    def test_invalid_dimensions_use_auto_and_keep_legacy_layout(self):
        for value in (None, "", "Auto", 0, -2, 1.5, float("inf"), True, []):
            with self.subTest(value=value):
                self.assertEqual(LegendPlotService.resolve_columns(6, value, value, default=4), 4)
        self.assertEqual(LegendPlotService.resolve_columns(0, columns=99), 1)
        self.assertEqual(LegendPlotService.resolve_columns(6, rows="3"), 2)
        self.assertEqual(LegendPlotService.resolve_columns(6, columns="2"), 2)


if __name__ == "__main__":
    unittest.main()
