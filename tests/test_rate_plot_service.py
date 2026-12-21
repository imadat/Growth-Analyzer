import base64
import unittest

from services.rate_plot_service import RatePlotService


class RatePlotServiceTest(unittest.TestCase):
    def setUp(self):
        self.rate = {
            "samples": ["control.1", "control.2"],
            "items": ["Specific growth rate \u03bc (/h)"],
            "values": {
                "control.1": {"Specific growth rate \u03bc (/h)": 0.41},
                "control.2": {"Specific growth rate \u03bc (/h)": 0.45},
            },
        }

    def test_render_uses_matplotlib_and_returns_png_and_svg(self):
        rendered = RatePlotService.render(self.rate, {"plotMode": "Separate"})

        self.assertEqual(rendered["renderer"], "matplotlib")
        encoded = rendered["png"].split(",", 1)[1]
        self.assertTrue(base64.b64decode(encoded).startswith(b"\x89PNG"))
        self.assertIn("<svg", rendered["svg"])

    def test_group_mode_uses_dot_separator_and_sample_sd(self):
        config = {
            "xAxisMode": "group",
            "separator": ".",
            "showError": True,
            "errorType": "Sample SD",
        }

        groups = RatePlotService._axis_groups(self.rate["samples"], config)
        error = RatePlotService._error([0.41, 0.45], config)

        self.assertEqual(groups, [("control", ["control.1", "control.2"])])
        self.assertAlmostEqual(error, 0.0282842712)

    def test_display_names_change_ticks_and_legend_without_merging_samples(self):
        config = {
            "samples": {sample: {"label": "対照"} for sample in self.rate["samples"]},
        }
        figure, context = RatePlotService._build_figure(self.rate, config)
        axis = figure.axes[0]
        self.assertEqual([text.get_text() for text in axis.get_xticklabels()], ["対照", "対照"])
        self.assertEqual([bar.get_height() for bar in axis.patches], [0.41, 0.45])
        entries = RatePlotService._legend_entries(
            self.rate, config, context["samples"], context["items"], context["axis_groups"],
        )
        self.assertEqual([entry["label"] for entry in entries], ["対照", "対照"])
        rendered = RatePlotService.export(self.rate, config, {"target": "legend"})
        self.assertEqual(rendered["entries"], 2)
        self.assertIn("NotoSansJP", base64.b64decode(rendered["data"]).decode())
        config["samples"]["control.1"]["label"] = "  "
        self.assertEqual(RatePlotService._category_label("control.1", config), "control.1")
        config["xAxisMode"] = "group"
        self.assertEqual(RatePlotService._axis_groups(self.rate["samples"], config), [
            ("control", ["control.1", "control.2"]),
        ])

    def test_group_color_and_responsive_subplot_layout(self):
        config = {
            "xAxisMode": "group",
            "colorMode": "sample",
            "groups": {"control": {"color": "#123456", "marker": "D"}},
            "containerWidthPx": 800,
            "minimumPanelWidthPx": 360,
        }

        color = RatePlotService._bar_color(config, "control", "control.1", "rate", 0)
        layout = RatePlotService._subplot_layout(3, config)

        self.assertEqual(color, "#123456")
        self.assertEqual(RatePlotService._group_marker(config, "control"), "D")
        self.assertEqual(RatePlotService._group_marker(config, "missing"), "o")
        self.assertEqual(layout, (2, 2))

    def test_export_grid_rows_and_columns_can_be_defined(self):
        self.assertEqual(
            RatePlotService._subplot_layout(
                5,
                {"layoutRows": 2, "layoutColumns": 3},
            ),
            (2, 3),
        )
        self.assertEqual(
            RatePlotService._subplot_layout(5, {"layoutColumns": 2}),
            (3, 2),
        )
        self.assertEqual(
            RatePlotService._subplot_layout(5, {"layoutRows": 2}),
            (2, 3),
        )
        with self.assertRaisesRegex(ValueError, "enough cells"):
            RatePlotService._subplot_layout(
                5,
                {"layoutRows": 2, "layoutColumns": 2},
            )

    def test_each_rate_item_has_its_own_y_axis_and_swarm(self):
        item = self.rate["items"][0]
        rendered = RatePlotService.render(
            self.rate,
            {
                "showSwarm": True,
                "items": {
                    item: {
                        "enabled": True,
                        "label": "Growth",
                        "yLabel": "Custom Y label",
                        "yMin": "0",
                        "yMax": "1",
                        "yTicks": "0,0.5,1",
                    }
                },
            },
        )

        self.assertIn("Custom Y label", rendered["svg"])
        self.assertIn("PathCollection", rendered["svg"])

    def test_each_rate_item_can_use_a_log_y_axis(self):
        item = self.rate["items"][0]
        rate = {
            "samples": ["positive", "zero", "negative"],
            "items": [item],
            "values": {
                "positive": {item: 0.4},
                "zero": {item: 0},
                "negative": {item: -0.2},
            },
        }
        figure, _ = RatePlotService._build_figure(
            rate,
            {
                "showError": False,
                "items": {
                    item: {
                        "enabled": True,
                        "yScale": "log",
                        "yMin": "0",
                        "yMax": "10",
                        "yTicks": "-1, 0, 0.1, 1, 10",
                    }
                },
            },
        )
        axis = figure.axes[0]
        finite_heights = [patch.get_height() for patch in axis.patches if RatePlotService._finite(patch.get_height())]

        self.assertEqual(axis.get_yscale(), "log")
        self.assertEqual(finite_heights, [0.4])
        self.assertGreater(axis.get_ylim()[0], 0)
        self.assertEqual(axis.get_ylim()[1], 10.0)
        self.assertEqual(axis.get_yticks().tolist(), [0.1, 1.0, 10.0])

    def test_combined_rate_plot_uses_the_global_y_scale(self):
        item = self.rate["items"][0]
        rate = {
            **self.rate,
            "items": [item, "yield"],
            "values": {
                sample: {**values, "yield": values[item] * 2}
                for sample, values in self.rate["values"].items()
            },
        }

        figure, _ = RatePlotService._build_figure(
            rate,
            {"plotMode": "Combined", "yScale": "log"},
        )

        self.assertEqual(figure.axes[0].get_yscale(), "log")

    def test_axis_names_and_title_can_be_hidden(self):
        item = self.rate["items"][0]
        rendered = RatePlotService.render(
            self.rate,
            {
                "showTitle": False,
                "showXLabel": False,
                "showYLabel": False,
                "items": {item: {"enabled": True, "label": "Hidden title", "yLabel": "Hidden Y"}},
            },
        )

        self.assertNotIn("Hidden title", rendered["svg"])
        self.assertNotIn("Hidden Y", rendered["svg"])

    def test_malformed_unicode_labels_are_sanitized_before_matplotlib(self):
        item = self.rate["items"][0]
        broken = "Specific growth rate \udcef\ufffd\ufffd\udcef\ufffd\ufffd (/h)"

        rendered = RatePlotService.render(
            self.rate,
            {"items": {item: {"enabled": True, "label": broken, "yLabel": broken}}},
        )

        self.assertIn("Specific growth rate", rendered["svg"])
        self.assertNotIn("\\udcef", rendered["svg"])

    def test_show_grid_controls_y_grid_visibility(self):
        figure_on, _ = RatePlotService._build_figure(self.rate, {"showGrid": True})
        figure_off, _ = RatePlotService._build_figure(self.rate, {"showGrid": "false"})

        self.assertTrue(any(line.get_visible() for line in figure_on.axes[0].get_ygridlines()))
        self.assertFalse(any(line.get_visible() for line in figure_off.axes[0].get_ygridlines()))

    def test_legend_is_exportable_when_inline_legend_is_hidden(self):
        rendered = RatePlotService.render(
            self.rate,
            {
                "showLegend": False,
                "samples": {
                    "control.1": {"color": "#E69F00"},
                    "control.2": {"color": "#56B4E9"},
                },
            },
        )

        legend = rendered["legend"]
        self.assertEqual(legend["renderer"], "matplotlib")
        self.assertEqual(legend["entries"], 2)
        self.assertTrue(base64.b64decode(legend["png"].split(",", 1)[1]).startswith(b"\x89PNG"))
        self.assertIn("control.1", legend["svg"])
        self.assertIn("control.2", legend["svg"])

    def test_legend_entries_follow_group_and_item_color_modes(self):
        item = self.rate["items"][0]
        group_config = {
            "xAxisMode": "group",
            "separator": ".",
            "colorMode": "sample",
            "groups": {"control": {"color": "#123456", "marker": "s"}},
        }
        group_entries = RatePlotService._legend_entries(
            self.rate,
            group_config,
            self.rate["samples"],
            [item],
            RatePlotService._axis_groups(self.rate["samples"], group_config),
        )
        item_config = {
            "colorMode": "item",
            "items": {item: {"label": "Growth", "color": "#654321"}},
        }
        item_entries = RatePlotService._legend_entries(
            self.rate,
            item_config,
            self.rate["samples"],
            [item],
            RatePlotService._axis_groups(self.rate["samples"], item_config),
        )

        self.assertEqual(group_entries[0]["label"], "control")
        self.assertEqual(group_entries[0]["color"], "#123456")
        self.assertEqual(group_entries[0]["kind"], "line")
        self.assertEqual(group_entries[0]["marker"], "s")
        self.assertEqual(item_entries[0]["label"], "Growth")
        self.assertEqual(item_entries[0]["color"], "#654321")

    def test_x_tick_label_angle_is_configurable(self):
        figure, _ = RatePlotService._build_figure(
            self.rate,
            {"xTickLabelAngle": -35},
        )
        labels = figure.axes[0].get_xticklabels()

        self.assertEqual(
            [label.get_rotation() for label in labels],
            [325.0, 325.0],
        )
        self.assertEqual([label.get_ha() for label in labels], ["left", "left"])
        self.assertEqual(
            RatePlotService._x_tick_label_angle({"xTickLabelAngle": 270}),
            180.0,
        )
        self.assertEqual(
            RatePlotService._x_tick_label_angle({"xTickLabelAngle": -270}),
            -180.0,
        )
        self.assertEqual(
            RatePlotService._x_tick_label_angle({"xTickLabelAngle": "invalid"}),
            0.0,
        )

    def test_figure_and_legend_support_on_demand_output_formats(self):
        figure = RatePlotService.export(
            self.rate,
            {"showLegend": False},
            {"target": "figure", "format": "pdf", "dpi": 600, "transparent": True},
        )
        legend = RatePlotService.export(
            self.rate,
            {"showLegend": False},
            {"target": "legend", "format": "tiff", "dpi": 300},
        )

        self.assertTrue(base64.b64decode(figure["data"]).startswith(b"%PDF"))
        self.assertEqual(figure["dpi"], 600)
        self.assertEqual(legend["format"], "tiff")
        self.assertEqual(legend["entries"], 2)

    def test_group_line_and_marker_styles_reach_bars_points_and_exports(self):
        rate = {
            "samples": ["A.1", "A.2", "B.1", "B.2"], "items": ["growth"],
            "values": {"A.1": {"growth": 1}, "A.2": {"growth": 2}, "B.1": {"growth": 3}, "B.2": {"growth": 4}},
        }
        config = {
            "xAxisMode": "group", "showError": False, "lineWidth": 1.5,
            "markerEdgeColor": "#123456", "markerEdgeWidth": 1.2,
            "groups": {"A": {"color": "#ff0000", "marker": "s", "lineStyle": "--"}, "B": {"color": "#0000ff", "marker": "^", "lineStyle": ":"}},
        }
        figure, context = RatePlotService._build_figure(rate, config)
        axis = figure.axes[0]
        self.assertEqual([bar.get_linestyle() for bar in axis.patches], ["--", ":"])
        self.assertEqual([bar.get_linewidth() for bar in axis.patches], [1.5, 1.5])
        self.assertEqual([len(points.get_paths()[0].vertices) for points in axis.collections], [5, 4])
        self.assertEqual([points.get_linewidths()[0] for points in axis.collections], [1.2, 1.2])
        entries = RatePlotService._legend_entries(rate, config, context["samples"], context["items"], context["axis_groups"])
        self.assertEqual([entry["lineStyle"] for entry in entries], ["--", ":"])
        self.assertEqual([entry["marker"] for entry in entries], ["s", "^"])
        for target in ("figure", "legend"):
            output = RatePlotService.export(rate, config, {"target": target, "format": "svg"})
            self.assertIn("stroke-dasharray", base64.b64decode(output["data"]).decode())
        self.assertEqual(RatePlotService._group_line_style({"xAxisMode": "group", "groups": {"A": {"lineStyle": "invalid"}}}, "A"), "-")
        config["xAxisMode"] = "sample"
        self.assertEqual(RatePlotService._group_line_style(config, "A"), "-")

    def test_missing_values_are_not_treated_as_zero(self):
        self.assertFalse(RatePlotService._finite(None))
        self.assertFalse(RatePlotService._finite(""))
        self.assertFalse(RatePlotService._finite(float("nan")))
        self.assertTrue(RatePlotService._finite(0))


if __name__ == "__main__":
    unittest.main()
