const test = require("node:test");
const assert = require("node:assert/strict");
const ComparisonModel = require("../comparison_model.js");
const {
  defaultRateConfig,
  hydrateConfig,
  applyPalette,
  paletteColor,
  paletteColors,
  isContinuousPalette,
  normalizeXTickLabelAngle,
  normalizeMarker,
  groupMarkers,
  groupStyleSamples,
  applyFigureSize,
  buildCharts,
} = require("../rate_model.js");

const rate = {
  samples: ["control.1", "control.2"],
  items: ["growth", "glucose"],
  values: {
    "control.1": { growth: 1, glucose: -2 },
    "control.2": { growth: 3, glucose: -4 },
  },
};

test("Rate group cycles follow selected samples and rate items, including custom data", () => {
  const data = {
    samples: ["A.1", "A.2", "B.1", "C.1", "D.1"], items: ["growth", "Yield"],
    values: { "A.1": { growth: 1 }, "A.2": { growth: 2 }, "B.1": { growth: 0 }, "C.1": { Yield: 4 }, "D.1": { growth: 5 } },
  };
  const config = hydrateConfig(data, { xAxisMode: "group", samples: { "A.1": { enabled: false }, "A.2": { enabled: false } } });
  const colors = paletteColors(config.palettePreset);
  ComparisonModel.hydrateGroups(config, ["A", "B", "C", "D"], colors);
  const selected = () => ComparisonModel.groupNames(groupStyleSamples(data, config), config.separator);
  assert.deepEqual(selected(), ["B", "C", "D"]);
  for (const style of Object.keys(ComparisonModel.cycles)) ComparisonModel.applyStyleCycle(config, selected(), style, 2);
  assert.deepEqual(selected().map(g => config.groups[g].marker), ["o", "s", "o"]);
  assert.deepEqual(selected().map(g => config.groups[g].lineStyle), ["-", "--", "-"]);
  config.items.Yield.enabled = false;
  ComparisonModel.refreshSelectedCycles(config, selected());
  assert.deepEqual(selected(), ["B", "D"]);
  assert.equal(config.groups.D.marker, "s");
  assert.equal(config.groups.D.lineStyle, "--");
  config.items.growth.enabled = false;
  assert.deepEqual(selected(), []);
});

test("Rate cycle settings and manual line styles survive JSON restoration", () => {
  const config = hydrateConfig(rate, { xAxisMode: "group", lineCycleInterval: 3, lineRepeatEach: true });
  ComparisonModel.hydrateGroups(config, ["control"], paletteColors(config.palettePreset));
  ComparisonModel.setGroupStyle(config, "control", "lineStyle", ":");
  const restored = hydrateConfig(rate, JSON.parse(JSON.stringify(config)));
  ComparisonModel.hydrateGroups(restored, ["control"], paletteColors(restored.palettePreset));
  ComparisonModel.refreshSelectedCycles(restored, ["control"]);
  assert.equal(restored.lineCycleInterval, 3);
  assert.equal(restored.lineRepeatEach, true);
  assert.equal(restored.groups.control.lineStyle, ":");
});

test("saved intervals apply automatically to new workbook group names", () => {
  const samples = ["NewA.1", "NewB.1", "NewC.1", "NewD.1"];
  const data = { samples, items: ["growth"], values: Object.fromEntries(samples.map(s => [s, { growth: 1 }])) };
  const config = hydrateConfig(data, { xAxisMode: "group", colorCycleInterval: 2, markerCycleInterval: 2, lineCycleInterval: 2 });
  const groups = ComparisonModel.groupNames(samples);
  ComparisonModel.hydrateGroups(config, groups, paletteColors(config.palettePreset));
  ComparisonModel.refreshSelectedCycles(config, groups);
  assert.deepEqual(groups.map(g => config.groups[g].marker), ["o", "s", "o", "s"]);
  assert.deepEqual(groups.map(g => config.groups[g].lineStyle), ["-", "--", "-", "--"]);
  const colors = paletteColors(config.palettePreset);
  assert.deepEqual(groups.map(g => config.groups[g].color), [colors[0], colors[1], colors[0], colors[1]]);
});

test("Rate defaults are Separate, dot-separated, and use sample names on X", () => {
  const config = defaultRateConfig();
  assert.equal(config.plotMode, "Separate");
  assert.equal(config.separator, ".");
  assert.equal(config.xAxisMode, "sample");
  assert.equal(config.xLabel, "Sample");
  assert.equal(config.yScale, "linear");
  assert.equal(config.palettePreset, "Okabe-Ito");
  assert.equal(config.paletteSegments, 8);
  assert.equal(config.showSwarm, true);
  assert.equal(config.showXLabel, true);
  assert.equal(config.xTickLabelAngle, 0);
  assert.equal(config.sizePreset, "Single column");
  assert.equal(config.exportFormat, "svg");
  assert.equal(config.exportDpi, 300);
  assert.equal(config.exportLayout, "grid");
  assert.equal(config.exportRows, "");
  assert.equal(config.exportColumns, "");
  assert.equal(config.transparentBackground, false);
});

test("Rate X tick-label angle is normalized to a finite supported range", () => {
  assert.equal(normalizeXTickLabelAngle(45), 45);
  assert.equal(normalizeXTickLabelAngle(-30), -30);
  assert.equal(normalizeXTickLabelAngle(270), 180);
  assert.equal(normalizeXTickLabelAngle(-270), -180);
  assert.equal(normalizeXTickLabelAngle("invalid"), 0);
  assert.equal(hydrateConfig(rate, { xTickLabelAngle: "35" }).xTickLabelAngle, 35);
});

test("Continuous palettes can be divided into a configured number of segments", () => {
  const continuous = ["Viridis", "Plasma", "Inferno", "Magma", "Cividis", "Turbo"];
  continuous.forEach((preset) => {
    assert.equal(isContinuousPalette(preset), true);
    assert.equal(paletteColors(preset, 5).length, 5);
  });
  assert.equal(isContinuousPalette("Okabe-Ito"), false);
  assert.deepEqual(paletteColors("Viridis", 3), ["#440154", "#23908B", "#FDE725"]);
  assert.equal(paletteColors("Viridis", 12).length, 12);
  assert.equal(paletteColors("Viridis", 1).length, 2);
  assert.equal(paletteColors("Viridis", 100).length, 64);
  assert.equal(paletteColors("Okabe-Ito", 3).length, 8);

  const config = hydrateConfig(rate, { palettePreset: "Viridis", paletteSegments: 3 });
  applyPalette(rate, config, "Viridis", 3);
  assert.equal(config.paletteSegments, 3);
  assert.equal(config.samples["control.1"].color, "#440154");
  assert.equal(config.samples["control.2"].color, "#23908B");
  assert.equal(paletteColor("Viridis", 3, 3), "#FDE725");
  assert.deepEqual(
    continuous.map((preset) => [
      preset,
      paletteColors(preset, 2)[0],
      paletteColors(preset, 2)[1],
    ]),
    [
      ["Viridis", "#440154", "#FDE725"],
      ["Plasma", "#0D0887", "#F0F921"],
      ["Inferno", "#000004", "#FCFFA4"],
      ["Magma", "#000004", "#FCFDBF"],
      ["Cividis", "#00224E", "#FEE838"],
      ["Turbo", "#30123B", "#7A0403"],
    ],
  );
});

test("X axis can switch between sample, grouped, and arbitrary custom labels", () => {
  const config = hydrateConfig(rate, { plotMode: "Combined", xAxisMode: "custom" });
  config.samples["control.1"].label = "A";
  config.samples["control.2"].label = "B";
  let chart = buildCharts(rate, config)[0];
  assert.deepEqual(chart.categories, ["A", "B"]);

  config.xAxisMode = "group";
  chart = buildCharts(rate, config)[0];
  assert.deepEqual(chart.categories, ["control"]);
  assert.equal(chart.series[0].points[0].value, 2);
});

test("Bar colors can be configured per sample or rate item", () => {
  const config = hydrateConfig(rate);
  config.samples["control.1"].color = "#112233";
  let chart = buildCharts(rate, config)[0];
  assert.equal(chart.series[0].points[0].color, "#112233");

  config.colorMode = "item";
  config.items.growth.color = "#abcdef";
  chart = buildCharts(rate, config)[0];
  assert.equal(chart.series[0].points[0].color, "#abcdef");
});

test("sample display names survive JSON without merging independent values", () => {
  const config = hydrateConfig(rate, { fontFamily: "DejaVu Sans" });
  config.samples["control.1"].label = "対照";
  config.samples["control.2"].label = "対照";
  const restored = hydrateConfig(rate, JSON.parse(JSON.stringify(config)));
  const chart = buildCharts(rate, restored)[0];
  assert.equal(restored.fontFamily, "Noto Sans JP");
  assert.deepEqual(chart.categories, ["対照", "対照"]);
  assert.deepEqual(chart.series[0].points.map((point) => point.value), [1, 3]);
  assert.deepEqual(chart.series[0].points.map((point) => point.samples), [["control.1"], ["control.2"]]);

  restored.samples["control.1"].label = "  ";
  assert.equal(buildCharts(rate, restored)[0].categories[0], "control.1");
  restored.xAxisMode = "group";
  assert.deepEqual(buildCharts(rate, restored)[0].categories, ["control"]);
});

test("Group colors and palette presets can be customized", () => {
  const config = hydrateConfig(rate, {
    xAxisMode: "group",
    groups: { control: { marker: "D" } },
  });
  applyPalette(rate, config, "Tableau 10");
  config.groups.control.color = "#123456";
  const chart = buildCharts(rate, config)[0];

  assert.equal(config.palettePreset, "Tableau 10");
  assert.equal(chart.series[0].points[0].color, "#123456");
  assert.equal(config.groups.control.marker, "D");
  assert.equal(groupMarkers.length, 9);
  assert.equal(normalizeMarker("unsupported"), "o");
  assert.equal(config.items.growth.yLabel, "growth");
  assert.equal(config.items.growth.yScale, "linear");
});

test("Y scale is configurable globally and per rate graph", () => {
  const config = hydrateConfig(rate, {
    yScale: "log",
    items: {
      growth: { yScale: "log" },
      glucose: { yScale: "unsupported" },
    },
  });

  assert.equal(config.yScale, "log");
  assert.equal(config.items.growth.yScale, "log");
  assert.equal(config.items.glucose.yScale, "linear");
});

test("Malformed growth-rate labels are normalized when config is hydrated", () => {
  const growthRate = {
    samples: ["control.1"],
    items: ["Specific growth rate \u03bc (/h)"],
    values: { "control.1": { "Specific growth rate \u03bc (/h)": 0.4 } },
  };
  const broken = "Specific growth rate \uDCEF\uFFFD\uFFFD\uDCEF\uFFFD\uFFFD (/h)";
  const config = hydrateConfig(growthRate, {
    items: {
      "Specific growth rate \u03bc (/h)": {
        label: broken,
        yLabel: broken,
      },
    },
  });

  assert.equal(
    config.items["Specific growth rate \u03bc (/h)"].label,
    "Specific growth rate \u03bc (/h)",
  );
  assert.equal(
    config.items["Specific growth rate \u03bc (/h)"].yLabel,
    "Specific growth rate \u03bc (/h)",
  );
});

test("A profile color can be assigned by one-based index and figure preset", () => {
  const config = defaultRateConfig();
  const third = paletteColor("Okabe-Ito", 3);
  applyFigureSize(config, "Double column");

  assert.equal(third, "#009E73");
  assert.equal(config.plotWidthMm, 180);
  assert.equal(config.plotHeightMm, 100);
});
