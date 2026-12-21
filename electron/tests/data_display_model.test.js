const test = require("node:test");
const assert = require("node:assert/strict");
const { finiteNumber, formatDataValue } = require("../data_display_model.js");

test("Data values use four fixed decimal places", () => {
  assert.equal(formatDataValue(1), "1.0000");
  assert.equal(formatDataValue("-2.34567"), "-2.3457");
  assert.equal(formatDataValue(0.00001), "0.0000");
});

test("Blank and nonnumeric Data values remain text", () => {
  assert.equal(formatDataValue(null), "");
  assert.equal(formatDataValue(""), "");
  assert.equal(formatDataValue("sample"), "sample");
  assert.equal(finiteNumber(false), null);
  assert.equal(finiteNumber("1.25"), 1.25);
});
