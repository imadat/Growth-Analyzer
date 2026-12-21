import base64
import unittest

from matplotlib.colors import to_rgba

from services.legend_plot_service import LegendPlotService
from services.timecourse_plot_service import TimecoursePlotService


class TimecoursePlotServiceTest(unittest.TestCase):
    def test_display_names_are_used_in_both_legends_and_preserve_series(self):
        series = [
            {"name": "A.1", "label": "対照", "points": [{"x": 0, "y": 1}]},
            {"name": "A.2", "label": "対照", "points": [{"x": 0, "y": 2}]},
        ]
        figure, _ = TimecoursePlotService._build_figure({"series": series})
        self.assertEqual([text.get_text() for text in figure.axes[0].get_legend().get_texts()], ["対照", "対照"])
        self.assertEqual([line.get_ydata()[0] for line in figure.axes[0].lines], [1, 2])
        result = TimecoursePlotService.export({"series": series, "output": {"target": "legend"}})
        self.assertEqual(result["entries"], 2)
        self.assertIn("NotoSansJP", base64.b64decode(result["data"]).decode())
        self.assertEqual(TimecoursePlotService._sample_label({"name": "A.1", "label": "  "}), "A.1")

    def test_timecourse_preview_is_rendered_by_matplotlib(self):
        result = TimecoursePlotService.render(
            {
                "series": [
                    {
                        "name": "sample.1",
                        "color": "#2f6f62",
                        "points": [{"x": 0, "y": 0.2}, {"x": 1, "y": 0.4}],
                    }
                ],
                "x_label": "Time",
                "y_label": "OD",
            }
        )

        self.assertEqual(result["renderer"], "matplotlib")
        self.assertTrue(base64.b64decode(result["png"].split(",", 1)[1]).startswith(b"\x89PNG"))
        self.assertIn("<svg", result["svg"])
        self.assertEqual(result["legend"]["entries"], 1)
        self.assertIn("sample.1", result["legend"]["svg"])

    def test_group_comparison_supports_custom_axes_colors_and_error_band(self):
        result = TimecoursePlotService.render(
            {
                "series": [
                    {"name": "A.1", "group": "A", "points": [{"x": 0, "y": 1}, {"x": 1, "y": 2}]},
                    {"name": "A.2", "group": "A", "points": [{"x": 0, "y": 2}, {"x": 1, "y": 3}]},
                ],
                "config": {
                    "mode": "group",
                    "groups": {"A": {"color": "#009E73"}},
                    "showError": True,
                    "errorType": "Sample SD",
                    "showTitle": True,
                    "title": "Custom comparison",
                    "showXLabel": False,
                    "showYLabel": True,
                    "yLabel": "OD600",
                    "widthMm": 120,
                    "heightMm": 80,
                },
            }
        )

        self.assertEqual(result["width_mm"], 120.0)
        self.assertEqual(result["height_mm"], 80.0)
        self.assertIn("Custom comparison", result["svg"])
        self.assertIn("OD600", result["svg"])
        self.assertEqual(result["legend"]["entries"], 1)
        self.assertIn("A", result["legend"]["svg"])
        self.assertEqual(
            TimecoursePlotService._legend_entries(
                [
                    {"name": "A.1", "group": "A", "points": [{"x": 0, "y": 1}]},
                    {"name": "A.2", "group": "A", "points": [{"x": 0, "y": 2}]},
                ],
                {"mode": "group", "groups": {"A": {"color": "#009E73"}}},
            )[0]["color"],
            "#009E73",
        )

    def test_group_marker_is_used_by_the_plot_and_legend(self):
        request = {
            "series": [
                {"name": "A.1", "group": "A", "points": [{"x": 0, "y": 1}]},
                {"name": "A.2", "group": "A", "points": [{"x": 0, "y": 2}]},
            ],
            "config": {
                "mode": "group",
                "groups": {"A": {"color": "#009E73", "marker": "D"}},
            },
        }
        figure, _ = TimecoursePlotService._build_figure(request)
        legend_entry = TimecoursePlotService._legend_entries(
            request["series"], request["config"]
        )[0]
        legend_handle = LegendPlotService._handle(
            legend_entry, line_width=1.5, marker_size=3.5
        )

        self.assertEqual(figure.axes[0].lines[0].get_marker(), "D")
        self.assertEqual(legend_entry["marker"], "D")
        self.assertEqual(legend_handle.get_marker(), "D")

    def test_comparison_supports_on_demand_eps_export(self):
        result = TimecoursePlotService.export(
            {
                "series": [
                    {"name": "sample.1", "points": [{"x": 0, "y": 1}, {"x": 1, "y": 2}]}
                ],
                "config": {"showLegend": False},
                "output": {"target": "figure", "format": "eps", "dpi": 300, "transparent": True},
            }
        )

        self.assertTrue(base64.b64decode(result["data"]).startswith(b"%!PS"))
        self.assertFalse(result["transparent"])

    def test_group_line_styles_match_plot_and_both_legends(self):
        styles = ["-", "--", ":", "-."]
        series = [
            {"name": name, "group": name, "points": [{"x": 0, "y": i + 1}, {"x": 1, "y": i + 2}]}
            for i, name in enumerate(["A", "B", "C", "D"])
        ]
        config = {
            "mode": "group",
            "groups": {
                entry["group"]: {"marker": "D", "lineStyle": style}
                for entry, style in zip(series, styles)
            },
        }
        figure, _ = TimecoursePlotService._build_figure({"series": series, "config": config})
        axis = figure.axes[0]
        self.assertEqual([line.get_linestyle() for line in axis.lines], styles)
        self.assertEqual([line.get_linestyle() for line in axis.get_legend().get_lines()], styles)
        entries = TimecoursePlotService._legend_entries(series, config)
        handles = [LegendPlotService._handle(entry, line_width=1.5, marker_size=3.5) for entry in entries]
        self.assertEqual([handle.get_linestyle() for handle in handles], styles)
        self.assertTrue(all(handle.get_marker() == "D" for handle in handles))
        for target in ("figure", "legend"):
            output = TimecoursePlotService.export({
                "series": series, "config": config,
                "output": {"target": target, "format": "svg"},
            })
            self.assertIn("stroke-dasharray", base64.b64decode(output["data"]).decode())

    def test_missing_or_invalid_group_line_styles_remain_solid(self):
        for style in (None, "invalid", 3, [], {}):
            with self.subTest(style=style):
                series = [{"name": "A.1", "group": "A", "points": [{"x": 0, "y": 1}]}]
                config = {"mode": "group", "groups": {"A": {"lineStyle": style}}}
                figure, _ = TimecoursePlotService._build_figure({"series": series, "config": config})
                self.assertEqual(figure.axes[0].lines[0].get_linestyle(), "-")
                entry = TimecoursePlotService._legend_entries(series, config)[0]
                self.assertEqual(entry["lineStyle"], "-")

    def test_missing_points_are_omitted_and_zero_is_retained(self):
        points = TimecoursePlotService._valid_points(
            [
                {"x": 0, "y": None},
                {"x": 1, "y": ""},
                {"x": 2, "y": float("nan")},
                {"x": 3, "y": 0},
            ]
        )

        self.assertEqual(points, [(3.0, 0.0)])

    def test_sheet_specific_axes_support_labels_limits_and_ticks(self):
        figure, _ = TimecoursePlotService._build_figure(
            {
                "series": [
                    {"name": "A.1", "points": [{"x": 0, "y": 1}, {"x": 4, "y": 5}]}
                ],
                "config": {
                    "xLabel": "Elapsed time",
                    "yLabel": "Glucose",
                    "yScale": "log",
                    "title": "Glucose profile",
                    "showTitle": True,
                    "xMin": "1",
                    "xMax": "3",
                    "yMin": "2",
                    "yMax": "6",
                    "xTicks": "1, 2, 3",
                    "yTicks": "2, 4, 6",
                    "markerEdgeColor": "#ff00ff",
                    "markerEdgeWidth": 1.25,
                },
            }
        )
        axis = figure.axes[0]

        self.assertEqual(axis.get_xlabel(), "Elapsed time")
        self.assertEqual(axis.get_ylabel(), "Glucose")
        self.assertEqual(axis.get_title(), "Glucose profile")
        self.assertEqual(axis.get_yscale(), "log")
        self.assertEqual(axis.get_xlim(), (1.0, 3.0))
        self.assertEqual(axis.get_ylim(), (2.0, 6.0))
        self.assertEqual(axis.get_xticks().tolist(), [1.0, 2.0, 3.0])
        self.assertEqual(axis.get_yticks().tolist(), [2.0, 4.0, 6.0])
        self.assertEqual(to_rgba(axis.lines[0].get_markeredgecolor()), to_rgba("#ff00ff"))
        self.assertEqual(axis.lines[0].get_markeredgewidth(), 1.25)

    def test_comparison_ticks_do_not_expand_axis_limits(self):
        for mode in ("sample", "group"):
            for scale in ("linear", "log"):
                for limits in ({"xMin": "4", "xMax": "12"}, {"xMax": "12"}, {}):
                    with self.subTest(mode=mode, scale=scale, limits=limits):
                        request = {
                            "series": [
                                {"name": "A.1", "group": "A", "points": [
                                    {"x": 0, "y": 0.1}, {"x": 24, "y": 1},
                                ]},
                            ],
                            "config": {
                                "mode": mode, "yLabel": "OD", "yScale": scale,
                                "yMin": "0.1", "yMax": "1", **limits,
                            },
                        }
                        baseline, _ = TimecoursePlotService._build_figure(request)
                        request["config"].update({
                            "xTicks": "-10, 0, 4, 8, 12, 24, 50",
                            "yTicks": "0.01, 0.1, 1, 10",
                        })
                        figure, _ = TimecoursePlotService._build_figure(request)
                        axis = figure.axes[0]
                        self.assertEqual(axis.get_xlim(), baseline.axes[0].get_xlim())
                        self.assertEqual(axis.get_ylim(), (0.1, 1.0))
                        self.assertIn(8.0, axis.get_xticks())

    def test_tick_intervals_fill_the_visible_axis_ranges(self):
        figure, _ = TimecoursePlotService._build_figure(
            {
                "series": [
                    {"name": "A.1", "points": [{"x": 0, "y": 0}, {"x": 4, "y": 8}]}
                ],
                "config": {
                    "xMin": "0",
                    "xMax": "4",
                    "yMin": "0",
                    "yMax": "8",
                    "xTickInterval": "1",
                    "yTickInterval": "2",
                },
            }
        )
        axis = figure.axes[0]

        self.assertEqual(axis.get_xticks().tolist(), [0.0, 1.0, 2.0, 3.0, 4.0])
        self.assertEqual(axis.get_yticks().tolist(), [0.0, 2.0, 4.0, 6.0, 8.0])

    def test_explicit_ticks_take_precedence_over_tick_intervals(self):
        figure, _ = TimecoursePlotService._build_figure(
            {
                "series": [
                    {"name": "A.1", "points": [{"x": 0, "y": 1}, {"x": 4, "y": 9}]}
                ],
                "config": {
                    "xMin": "0",
                    "xMax": "4",
                    "yMin": "1",
                    "yMax": "9",
                    "xTicks": "1, 3",
                    "yTicks": "1, 5, 9",
                    "xTickInterval": "1",
                    "yTickInterval": "2",
                },
            }
        )
        axis = figure.axes[0]

        self.assertEqual(axis.get_xticks().tolist(), [1.0, 3.0])
        self.assertEqual(axis.get_yticks().tolist(), [1.0, 5.0, 9.0])

    def test_log_y_axis_omits_nonpositive_points_and_invalid_ticks(self):
        figure, _ = TimecoursePlotService._build_figure(
            {
                "series": [
                    {
                        "name": "A.1",
                        "points": [
                            {"x": 0, "y": -1},
                            {"x": 1, "y": 0},
                            {"x": 2, "y": 0.1},
                            {"x": 3, "y": 10},
                        ],
                    }
                ],
                "config": {
                    "yScale": "log",
                    "yMin": "0",
                    "yMax": "100",
                    "yTicks": "-1, 0, 0.1, 1, 10",
                },
            }
        )
        axis = figure.axes[0]

        self.assertEqual(axis.get_yscale(), "log")
        self.assertEqual(axis.lines[0].get_ydata().tolist(), [0.1, 10.0])
        self.assertGreater(axis.get_ylim()[0], 0)
        self.assertEqual(axis.get_ylim()[1], 100.0)
        self.assertEqual(axis.get_yticks().tolist(), [0.1, 1.0, 10.0])

    def test_show_grid_controls_grid_visibility(self):
        request = {
            "series": [
                {"name": "A.1", "points": [{"x": 0, "y": 1}, {"x": 1, "y": 2}]}
            ],
        }
        figure_on, _ = TimecoursePlotService._build_figure(
            {**request, "config": {"showGrid": True}}
        )
        figure_off, _ = TimecoursePlotService._build_figure(
            {**request, "config": {"showGrid": "false"}}
        )

        self.assertTrue(any(line.get_visible() for line in figure_on.axes[0].get_xgridlines()))
        self.assertFalse(any(line.get_visible() for line in figure_off.axes[0].get_xgridlines()))
        self.assertFalse(any(line.get_visible() for line in figure_off.axes[0].get_ygridlines()))

    def test_analysis_highlights_and_focuses_the_calculation_regions(self):
        figure, _ = TimecoursePlotService._build_figure(
            {
                "series": [
                    {
                        "name": "A.1",
                        "points": [
                            {"x": 0, "y": 2},
                            {"x": 1, "y": 4},
                            {"x": 2, "y": 6},
                            {"x": 3, "y": 10},
                        ],
                    }
                ],
                "config": {
                    "fillCalculatedArea": True,
                    "fillRegions": [{"xMin": 1, "xMax": 2}],
                    "fillColor": "#ff0000",
                    "fillAlpha": 0.25,
                    "enlargeFilledArea": True,
                },
            }
        )
        axis = figure.axes[0]

        self.assertEqual(len(axis.patches), 1)
        self.assertAlmostEqual(axis.patches[0].get_alpha(), 0.25)
        self.assertEqual(axis.get_xlim(), (0.95, 2.05))
        self.assertEqual(axis.get_ylim(), (3.9, 6.1))

    def test_analysis_can_skip_unused_legend_preview(self):
        result = TimecoursePlotService.render(
            {
                "series": [{"name": "A.1", "points": [{"x": 0, "y": 1}]}],
                "config": {"includeLegendPreview": False},
            }
        )

        self.assertIsNone(result["legend"])


if __name__ == "__main__":
    unittest.main()
