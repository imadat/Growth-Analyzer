const test = require("node:test");
const assert = require("node:assert/strict");
const Custom = require("../custom_data_model.js");
const Rate = require("../rate_model.js");
const { withoutPlotSelection } = require("../config_model.js");

const calculated = { samples: ["A.1", "A.2"], items: ["growth"],
  values: { "A.1": { growth: 0.2 }, "A.2": { growth: 0.3 } }, details: {} };

test("custom values use the same grouping, error bars and styles as rates", () => {
  const custom = Custom.importTsv(Custom.empty(), "Sample\t収率 (g/g)\nA.1\t0\nA.2\t2\nB.1\t-3\nB.2\t");
  const rate = Custom.merge(calculated, custom);
  const key = Custom.key("収率 (g/g)");
  const config = Rate.hydrateConfig(rate, { xAxisMode: "group", errorType: "SE", fontSize: 11 });
  config.items.growth.enabled = false;
  config.groups.A.color = "#123456";
  const chart = Rate.buildCharts(rate, config)[0];
  assert.equal(chart.title, "収率 (g/g)");
  assert.equal(config.items[key].yLabel, "収率 (g/g)");
  assert.deepEqual(chart.categories, ["A", "B"]);
  assert.equal(chart.series[0].points[0].value, 1);
  assert.equal(chart.series[0].points[0].error, 1);
  assert.equal(chart.series[0].points[0].color, "#123456");
  assert.equal(chart.series[0].points[1].value, -3);
  assert.equal(chart.series[0].points[1].error, null);
  assert.equal(config.fontSize, 11);
  assert.deepEqual(calculated.items, ["growth"]);
});

test("recalculation and archive restoration preserve values without duplicating custom items", () => {
  const custom = Custom.importTsv(Custom.empty(), "Sample\tYield\nA.1\t2e-3\nExtra.1\t-1");
  const rate = Custom.merge(calculated, custom);
  const restored = Custom.merge(JSON.parse(JSON.stringify(rate)), custom);
  assert.deepEqual(restored, rate);
  const recalculated = Custom.merge({ ...calculated, values: { "A.1": { growth: 9 } } }, custom);
  assert.equal(recalculated.values["A.1"].growth, 9);
  assert.equal(recalculated.values["A.1"][Custom.key("Yield")], 0.002);
  const cleared = Custom.merge(rate, Custom.empty());
  assert.deepEqual(cleared.items, ["growth"]);
  assert.deepEqual(cleared.samples, calculated.samples);
  const removedLastItem = Custom.merge(rate, { ...custom, items: [] });
  assert.deepEqual(removedLastItem.samples, calculated.samples);
});

test("pasting updates matching cells and preserves other items and samples", () => {
  const initial = Custom.importTsv(Custom.empty(), "Sample\tYield\tWeight\nA.1\t1\t2\nB.1\t3\t4");
  const updated = Custom.importTsv(initial, "Sample\tYield\tNew\nA.1\t\t5\nC.1\t6\t7");
  assert.deepEqual(updated.rows[0].values, { Yield: null, Weight: 2, New: 5 });
  assert.equal(updated.rows[1].values.Yield, 3);
  assert.equal(updated.rows[2].values.New, 7);
  assert.equal(initial.rows[0].values.Yield, 1);
});

test("invalid tables are rejected atomically, while missing and zero stay distinct", () => {
  const initial = Custom.empty();
  for (const text of ["Sample\tX\nA\tNaN", "Sample\tX\nA\tInfinity", "Sample\tX\nA\t1e999", "Sample\tX\nA\ttext", "Sample\tX\nA\t1\nA\t2", "Sample\tX\tX\nA\t1\t2", "Sample\tX\n\t1", "Sample\tX\nA\t1\t2"]) {
    assert.throws(() => Custom.importTsv(initial, text));
  }
  assert.deepEqual(initial, Custom.empty());
  assert.equal(Custom.number("  "), null);
  assert.equal(Custom.number("0"), 0);
  assert.throws(() => Custom.number(false));
});

test("portable settings retain custom data but startup defaults exclude measurements", () => {
  const custom_data = Custom.importTsv(Custom.empty(), "Sample\tX\nA\t0");
  const config = { custom_data, rate_tab: { fontSize: 12 } };
  assert.deepEqual(Custom.normalize(JSON.parse(JSON.stringify(config)).custom_data), custom_data);
  assert.equal(withoutPlotSelection(config).custom_data, undefined);
  assert.equal(withoutPlotSelection(config).rate_tab.fontSize, 12);
  assert.deepEqual(config.custom_data, custom_data);
});
