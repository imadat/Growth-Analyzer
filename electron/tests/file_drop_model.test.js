const test = require("node:test");
const assert = require("node:assert/strict");

const FileDropModel = require("../file_drop_model");

test("accepts Excel and growthdata files regardless of extension case", () => {
  for (const name of ["run.xlsx", "legacy.XLS", "analysis.GROWTHDATA"]) {
    const file = { name };
    assert.deepEqual(FileDropModel.select([file]), { file, error: null });
  }
});

test("rejects unsupported files and multiple-file drops", () => {
  assert.match(FileDropModel.select([{ name: "notes.csv" }]).error, /Only/);
  assert.match(
    FileDropModel.select([{ name: "one.xlsx" }, { name: "two.xlsx" }]).error,
    /one .* at a time/,
  );
});
