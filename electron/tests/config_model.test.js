const test = require("node:test");
const assert = require("node:assert/strict");
const { withoutPlotSelection } = require("../config_model.js");

test("startup defaults omit graph and series selections without losing styling", () => {
  const source = {
    version: 1,
    timecourse: { items: ["OD"], samples: ["A.1"] },
    comparison: {
      sheets: ["OD"],
      palettePreset: "Tableau 10",
      samples: { "A.1": { enabled: false, color: "#123456", label: "対照１" } },
    },
    rate_tab: {
      plotMode: "Combined",
      samples: { "A.1": { enabled: false, color: "#123456", label: "A" } },
      items: { growth: { enabled: false, color: "#654321", label: "Growth" } },
    },
  };

  const defaults = withoutPlotSelection(source);

  assert.equal(defaults.timecourse, undefined);
  assert.equal(defaults.comparison.sheets, undefined);
  assert.deepEqual(defaults.comparison.samples["A.1"], { color: "#123456", label: "対照１" });
  assert.deepEqual(defaults.rate_tab.samples["A.1"], { color: "#123456", label: "A" });
  assert.deepEqual(defaults.rate_tab.items.growth, { color: "#654321", label: "Growth" });
  assert.equal(defaults.rate_tab.plotMode, "Combined");
  assert.deepEqual(source.timecourse.items, ["OD"]);
  assert.equal(source.rate_tab.items.growth.enabled, false);
});
