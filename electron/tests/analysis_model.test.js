const test = require("node:test");
const assert = require("node:assert/strict");
const {
  availableSamples,
  availableSamplesForItems,
  hydrateItems,
  hydrateSelection,
  hydrateComparisonSamples,
  buildCharts,
  calculationRegions,
  numericValue,
  numericPoints,
} = require("../analysis_model.js");

const workbook = {
  sheetNames: ["OD", "Glucose", "Acetate"],
  sheets: {
    OD: {
      numericColumns: ["A.1", "A.2"],
      rows: [
        { Time: 0, "A.1": 0.1, "A.2": 0.2 },
        { Time: 1, "A.1": 0.3, "A.2": 0.4 },
        { Time: 2, "A.1": 0.7, "A.2": 0.8 },
        { Time: 3, "A.1": 1.0, "A.2": 1.2 },
      ],
    },
    Glucose: { numericColumns: ["A.1", "A.2"], rows: [] },
    Acetate: { numericColumns: ["A.2", "B.1"], rows: [] },
  },
};

test("time-course selection supports multiple items and samples", () => {
  const selection = hydrateSelection(workbook, {
    items: ["OD", "Acetate"],
    samples: ["A.2", "B.1"],
  });

  assert.deepEqual(selection.items, ["OD", "Acetate"]);
  assert.deepEqual(selection.samples, ["A.2", "B.1"]);
  assert.deepEqual(buildCharts(workbook, selection), [
    { item: "OD", sample: "A.2" },
    { item: "Acetate", sample: "A.2" },
    { item: "OD", sample: "B.1" },
    { item: "Acetate", sample: "B.1" },
  ]);
});

test("time-course charts form sample rows and selected-item columns", () => {
  assert.deepEqual(
    buildCharts(workbook, { items: ["OD", "Glucose"], samples: ["A.1", "A.2"] }),
    [
      { item: "OD", sample: "A.1" },
      { item: "Glucose", sample: "A.1" },
      { item: "OD", sample: "A.2" },
      { item: "Glucose", sample: "A.2" },
    ],
  );
});

test("calculation fill regions follow the configured Y and time ranges", () => {
  assert.deepEqual(
    calculationRegions(workbook, "A.1", {
      use_y_range: true,
      y_range_sheet: "OD",
      y_min: 0.2,
      y_max: 0.8,
      use_time_range: false,
    }),
    [{ xMin: 1, xMax: 2 }],
  );
  assert.deepEqual(
    calculationRegions(workbook, "A.2", {
      use_y_range: true,
      y_range_sheet: "OD",
      y_min: 0.2,
      y_max: 0.8,
      use_time_range: true,
      time_min: 1,
      time_max: 1,
    }),
    [{ xMin: 1, xMax: 1 }],
  );
});

test("calculation fill never expands beyond Data settings", () => {
  assert.deepEqual(
    calculationRegions(workbook, "A.1", {
      use_y_range: true,
      y_range_sheet: "Missing",
      y_min: 0.2,
      y_max: 0.8,
      use_time_range: false,
    }),
    [],
  );
  assert.deepEqual(
    calculationRegions(workbook, "A.1", {
      use_y_range: false,
      use_time_range: true,
      time_min: 0.5,
      time_max: 2.5,
    }),
    [{ xMin: 1, xMax: 2 }],
  );
});

test("calculation fill uses one custom range for every item in a sample", () => {
  const settings = {
    use_y_range: false,
    use_time_range: true,
    time_min: 0,
    time_max: 3,
    use_custom_time_ranges: true,
    custom_time_ranges: {
      "A.1": { enabled: true, time_min: 1, time_max: 2 },
    },
  };

  assert.deepEqual(calculationRegions(workbook, "A.1", settings, "OD"), [{ xMin: 1, xMax: 2 }]);
  assert.deepEqual(calculationRegions(workbook, "A.1", settings, "Glucose"), [{ xMin: 1, xMax: 2 }]);
  assert.deepEqual(calculationRegions(workbook, "A.2", settings, "OD"), [{ xMin: 0, xMax: 3 }]);
});

test("time-course selection falls back to the first valid choices", () => {
  const selection = hydrateSelection(workbook, {
    items: ["Missing"],
    samples: ["Missing"],
  });

  assert.deepEqual(availableSamples(workbook), ["A.1", "A.2", "B.1"]);
  assert.deepEqual(selection, { items: ["OD"], samples: ["A.1"] });
});

test("time-course selection preserves an intentional clear-all state", () => {
  assert.deepEqual(
    hydrateSelection(workbook, { items: [], samples: [] }),
    { items: [], samples: [] },
  );
});

test("comparison selection hydrates multiple sheets and their sample union", () => {
  assert.deepEqual(hydrateItems(workbook, ["OD", "Acetate"]), ["OD", "Acetate"]);
  assert.deepEqual(
    availableSamplesForItems(workbook, ["OD", "Acetate"]),
    ["A.1", "A.2", "B.1"],
  );
  assert.deepEqual(hydrateItems(workbook, []), []);
  assert.deepEqual(hydrateItems(workbook, ["Missing"]), ["OD"]);
});

test("comparison samples default to all selected while saved choices are preserved", () => {
  const samples = Array.from({ length: 8 }, (_, index) => `S${index + 1}`);
  const hydrated = hydrateComparisonSamples(
    samples,
    { S2: { enabled: false, color: "#123456" } },
    ["#000001", "#000002", "#000003"],
  );

  assert.equal(Object.values(hydrated).filter((sample) => sample.enabled).length, 7);
  assert.equal(hydrated.S1.enabled, true);
  assert.deepEqual(hydrated.S2, { enabled: false, color: "#123456" });
  assert.equal(hydrated.S8.enabled, true);
});

test("blank and NaN values are omitted while numeric zero is retained", () => {
  const points = numericPoints([
    { Time: 0, sample: null },
    { Time: 1, sample: "" },
    { Time: 2, sample: "   " },
    { Time: 3, sample: Number.NaN },
    { Time: 4, sample: "NaN" },
    { Time: 5, sample: 0 },
    { Time: "", sample: 9 },
    { Time: 6, sample: "1.25" },
  ], "sample");

  assert.deepEqual(points, [{ x: 5, y: 0 }, { x: 6, y: 1.25 }]);
  assert.equal(numericValue(null), null);
  assert.equal(numericValue("Infinity"), null);
  assert.equal(numericValue(0), 0);
});
