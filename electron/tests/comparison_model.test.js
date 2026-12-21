const test = require("node:test");
const assert = require("node:assert/strict");
const ComparisonModel = require("../comparison_model.js");
const ConfigModel = require("../config_model.js");

const groups = ["A", "B", "C", "D", "E", "F", "G"];
const colors = ["#0072B2", "#E69F00"];
const values = (config, style) => groups.map((group) => config.groups[group][style]);

test("marker and line cycles repeat independently in group order", () => {
  const config = { groups: {} };
  ComparisonModel.hydrateGroups(config, groups, colors);
  ComparisonModel.applyStyleCycle(config, groups, "marker", 3);
  assert.deepEqual(values(config, "marker"), ["o", "s", "^", "o", "s", "^", "o"]);
  assert.deepEqual(values(config, "lineStyle"), Array(7).fill("-"));

  ComparisonModel.applyStyleCycle(config, groups, "lineStyle", 2);
  assert.deepEqual(values(config, "lineStyle"), ["-", "--", "-", "--", "-", "--", "-"]);
  assert.deepEqual(values(config, "marker"), ["o", "s", "^", "o", "s", "^", "o"]);
  assert.equal(config.groups.B.color, colors[1]);

  config.groups.A.lineStyle = ":";
  ComparisonModel.applyStyleCycle(config, groups, "marker", 1);
  assert.deepEqual(values(config, "marker"), Array(7).fill("o"));
  assert.equal(config.groups.A.lineStyle, ":");
});

test("saved cycles and individual overrides survive JSON/defaults and sheet selection", () => {
  const config = { markerCycleInterval: 3, lineCycleInterval: 4 };
  ComparisonModel.hydrateGroups(config, groups, colors);
  config.groups.B.marker = "*";
  config.groups.C.lineStyle = "--";
  const saved = JSON.stringify(config);
  const restored = ConfigModel.withoutPlotSelection({ comparison: JSON.parse(saved) }).comparison;
  ComparisonModel.hydrateGroups(restored, ["C", "F"], colors);
  assert.equal(JSON.stringify(restored), saved);
  ComparisonModel.hydrateGroups(restored, [...groups, "H"], colors);
  assert.equal(restored.groups.H.marker, "s");
  assert.equal(restored.groups.H.lineStyle, "-.");
  assert.equal(restored.groups.B.marker, "*");
  assert.equal(restored.groups.C.lineStyle, "--");
});

test("legacy settings retain custom markers and default to solid lines", () => {
  const config = { groups: { A: { color: "#ffffff", marker: "D" } } };
  ComparisonModel.hydrateGroups(config, groups, colors);
  assert.equal(config.markerCycleInterval, 9);
  assert.equal(config.lineCycleInterval, 1);
  assert.equal(config.groups.A.marker, "D");
  assert.equal(config.groups.A.color, "#ffffff");
  assert.deepEqual(values(config, "lineStyle"), Array(7).fill("-"));
});

test("invalid loaded intervals and styles fall back to supported values", () => {
  for (const invalid of [undefined, null, "", "invalid", 0, -1, 1.5, Infinity, 10]) {
    assert.equal(ComparisonModel.normalizeCycleInterval(invalid, "marker"), 9);
    assert.equal(ComparisonModel.normalizeCycleInterval(invalid, "lineStyle"), 1);
  }
  assert.equal(ComparisonModel.normalizeCycleInterval("3", "marker"), 3);
  assert.equal(ComparisonModel.normalizeCycleInterval("4", "lineStyle"), 4);
  const config = {
    markerCycleInterval: 3,
    lineCycleInterval: 2,
    groups: { B: { marker: "invalid", lineStyle: "invalid" } },
  };
  ComparisonModel.hydrateGroups(config, groups, colors);
  assert.equal(config.groups.B.marker, "s");
  assert.equal(config.groups.B.lineStyle, "--");
});

test("replicates share one cycle position and group order follows sample order", () => {
  assert.deepEqual(
    ComparisonModel.groupNames(["B.1", "B.2", "A.1", "C.1", "A.2"]),
    ["B", "A", "C"],
  );
  assert.deepEqual(ComparisonModel.groupNames(["B_1", "B_2", "A_1"], "_"), ["B", "A"]);
});

test("intervals count only selected groups and compact after selection changes", () => {
  const samples = groups.flatMap((group) => [`${group}.1`, `${group}.2`]);
  const config = {
    samples: Object.fromEntries(samples.map((sample) => [sample, { enabled: ["C.2", "E.1", "E.2", "G.1"].includes(sample) }])),
  };
  ComparisonModel.hydrateGroups(config, groups, colors);
  const hiddenBefore = JSON.stringify([config.groups.A, config.groups.B, config.groups.D, config.groups.F]);
  const selected = ComparisonModel.selectedGroupNames(config, samples);
  assert.deepEqual(selected, ["C", "E", "G"]);
  for (const style of Object.keys(ComparisonModel.cycles)) {
    ComparisonModel.applyStyleCycle(config, selected, style, 2, colors);
  }
  assert.deepEqual(selected.map(g => config.groups[g].color), [colors[0], colors[1], colors[0]]);
  assert.deepEqual(selected.map(g => config.groups[g].marker), ["o", "s", "o"]);
  assert.deepEqual(selected.map(g => config.groups[g].lineStyle), ["-", "--", "-"]);
  assert.equal(JSON.stringify([config.groups.A, config.groups.B, config.groups.D, config.groups.F]), hiddenBefore);

  config.samples["C.2"].enabled = false;
  const remaining = ComparisonModel.selectedGroupNames(config, samples);
  ComparisonModel.refreshSelectedCycles(config, remaining, colors);
  assert.deepEqual(remaining, ["E", "G"]);
  assert.deepEqual(remaining.map(g => config.groups[g].marker), ["o", "s"]);
  assert.deepEqual(remaining.map(g => config.groups[g].color), colors);
  assert.deepEqual(remaining.map(g => config.groups[g].lineStyle), ["-", "--"]);
  assert.deepEqual(ComparisonModel.selectedGroupNames(config, ["C.2", "G.1"]), ["G"]);
});

test("repeat-each intervals skip hidden groups and manual styles survive reselection and JSON", () => {
  const config = { colorRepeatEach: true, markerRepeatEach: true, lineRepeatEach: true };
  ComparisonModel.hydrateGroups(config, groups, colors);
  const selected = ["B", "D", "F", "G"];
  ComparisonModel.applyStyleCycle(config, selected, "color", 3, colors);
  ComparisonModel.applyStyleCycle(config, selected, "marker", 2);
  ComparisonModel.applyStyleCycle(config, selected, "lineStyle", 2);
  assert.deepEqual(selected.map(g => config.groups[g].color), [colors[0], colors[0], colors[0], colors[1]]);
  assert.deepEqual(selected.map(g => config.groups[g].marker), ["o", "o", "s", "s"]);
  assert.deepEqual(selected.map(g => config.groups[g].lineStyle), ["-", "-", "--", "--"]);

  ComparisonModel.setGroupStyle(config, "F", "color", "#123456");
  ComparisonModel.setGroupStyle(config, "F", "marker", "*");
  ComparisonModel.setGroupStyle(config, "F", "lineStyle", ":");
  const restored = ConfigModel.withoutPlotSelection({ comparison: JSON.parse(JSON.stringify(config)) }).comparison;
  ComparisonModel.hydrateGroups(restored, groups, colors);
  ComparisonModel.refreshSelectedCycles(restored, [], colors);
  ComparisonModel.refreshSelectedCycles(restored, ["F", "G"], colors);
  assert.equal(restored.groups.F.color, "#123456");
  assert.equal(restored.groups.F.marker, "*");
  assert.equal(restored.groups.F.lineStyle, ":");
  assert.equal(restored.groups.G.marker, "o");
  assert.equal(restored.groups.G.lineStyle, "-");
  ComparisonModel.applyStyleCycle(restored, ["F", "G"], "marker", 1);
  assert.equal(restored.groups.F.marker, "o");
  assert.equal(restored.groups.G.marker, "s");
  assert.equal(restored.groups.F.lineStyle, ":");
  assert.equal(restored.groups.F.color, "#123456");
});

test("color intervals cycle the selected palette without changing markers or lines", () => {
  const config = { palettePreset: "Okabe-Ito", markerCycleInterval: 3, lineCycleInterval: 2 };
  ComparisonModel.hydrateGroups(config, groups, ComparisonModel.cycleOptions(config, "color"));
  const markers = values(config, "marker");
  const lines = values(config, "lineStyle");
  ComparisonModel.applyStyleCycle(config, groups, "color", 3);
  assert.deepEqual(values(config, "color"), [
    "#E69F00", "#56B4E9", "#009E73", "#E69F00", "#56B4E9", "#009E73", "#E69F00",
  ]);
  assert.deepEqual(values(config, "marker"), markers);
  assert.deepEqual(values(config, "lineStyle"), lines);
  config.colorRepeatEach = true;
  ComparisonModel.applyStyleCycle(config, groups, "color", 3);
  assert.deepEqual(values(config, "color"), [
    "#E69F00", "#E69F00", "#E69F00", "#56B4E9", "#56B4E9", "#56B4E9", "#009E73",
  ]);
});

test("each style can hold for N groups and wrap independently through all options", () => {
  const manyGroups = Array.from({ length: 30 }, (_, i) => `G${i}`);
  const config = {
    colorCycleInterval: 3, colorRepeatEach: true,
    markerCycleInterval: 3, markerRepeatEach: true,
    lineCycleInterval: 2, lineRepeatEach: true,
  };
  ComparisonModel.hydrateGroups(config, manyGroups, colors);
  const firstSeven = (style) => manyGroups.slice(0, 7).map((g) => config.groups[g][style]);
  assert.deepEqual(firstSeven("color"), [colors[0], colors[0], colors[0], colors[1], colors[1], colors[1], colors[0]]);
  assert.deepEqual(firstSeven("marker"), ["o", "o", "o", "s", "s", "s", "^"]);
  assert.deepEqual(firstSeven("lineStyle"), ["-", "-", "--", "--", ":", ":", "-."]);
  assert.equal(config.groups.G8.lineStyle, "-");
  assert.equal(config.groups.G27.marker, "o");

  config.markerRepeatEach = false;
  ComparisonModel.applyStyleCycle(config, manyGroups, "marker", 3);
  assert.deepEqual(firstSeven("marker"), ["o", "s", "^", "o", "s", "^", "o"]);
  assert.deepEqual(firstSeven("lineStyle"), ["-", "-", "--", "--", ":", ":", "-."]);
});

test("repeat mode accepts longer intervals than the number of available styles", () => {
  const config = { lineRepeatEach: true, markerRepeatEach: true, colorRepeatEach: true };
  for (const style of ["color", "marker", "lineStyle"]) {
    assert.equal(ComparisonModel.normalizeCycleInterval(12, style, config), 12);
    assert.notEqual(ComparisonModel.normalizeCycleInterval(1.5, style, config), 1.5);
    assert.notEqual(ComparisonModel.normalizeCycleInterval(Number.MAX_SAFE_INTEGER + 1, style, config), Number.MAX_SAFE_INTEGER + 1);
  }
  const manyGroups = Array.from({ length: 13 }, (_, i) => `G${i}`);
  ComparisonModel.hydrateGroups(config, manyGroups, colors);
  ComparisonModel.applyStyleCycle(config, manyGroups, "lineStyle", 12);
  assert.equal(config.groups.G11.lineStyle, "-");
  assert.equal(config.groups.G12.lineStyle, "--");
});

test("repeat flags, colors and individual overrides survive defaults and JSON", () => {
  const config = { colorCycleInterval: 2, colorRepeatEach: true, markerRepeatEach: true, markerCycleInterval: 3 };
  ComparisonModel.hydrateGroups(config, groups, colors);
  config.groups.B.color = "#ffffff";
  config.groups.B.marker = "*";
  const saved = JSON.stringify(config);
  const restored = ConfigModel.withoutPlotSelection({ comparison: JSON.parse(saved) }).comparison;
  ComparisonModel.hydrateGroups(restored, ["G", "B"], colors);
  assert.equal(JSON.stringify(restored), saved);
  assert.equal(restored.colorRepeatEach, true);
  assert.equal(restored.markerRepeatEach, true);
  assert.equal(restored.lineRepeatEach, false);
  const legacy = { groups: { A: { color: "#ffffff" } } };
  ComparisonModel.hydrateGroups(legacy, groups, colors);
  assert.equal(legacy.colorRepeatEach, false);
  assert.equal(legacy.groups.A.color, "#ffffff");
});

test("color cycles adapt to continuous palette size while repeat counts remain independent", () => {
  const config = { palettePreset: "Viridis", paletteSegments: 6, colorCycleInterval: 5 };
  ComparisonModel.hydrateGroups(config, groups, ComparisonModel.cycleOptions(config, "color"));
  config.paletteSegments = 2;
  ComparisonModel.applyStyleCycle(config, groups, "color", config.colorCycleInterval);
  assert.equal(config.colorCycleInterval, 2);
  assert.deepEqual(values(config, "color"), ["#440154", "#FDE725", "#440154", "#FDE725", "#440154", "#FDE725", "#440154"]);
  config.colorRepeatEach = true;
  ComparisonModel.applyStyleCycle(config, groups, "color", 6);
  assert.equal(config.colorCycleInterval, 6);
  assert.equal(config.groups.F.color, "#440154");
  assert.equal(config.groups.G.color, "#FDE725");
});

test("legend dimensions accept positive integers, preserve Auto and survive saved defaults", () => {
  for (const value of [undefined, null, "", "Auto", 0, -1, 1.5, "2.5", Infinity, true, [2], {}, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(ComparisonModel.normalizeLegendDimension(value), "");
  }
  assert.equal(ComparisonModel.normalizeLegendDimension("3"), 3);
  assert.equal(ComparisonModel.normalizeLegendDimension(2), 2);
  const config = { legendRows: 2, legendColumns: "" };
  assert.deepEqual(ConfigModel.withoutPlotSelection({ comparison: config }).comparison, config);
});
