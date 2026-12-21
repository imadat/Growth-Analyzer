const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const FileOpenModel = require("../file_open_model");

test("finds a growthdata file in Windows launch arguments", () => {
  const filepath = String.raw`C:\Users\researcher\Growth data\run 01.growthdata`;

  assert.equal(
    FileOpenModel.growthDataPathFromArgs([
      String.raw`C:\Program Files\Growth Analyzer\Growth Analyzer.exe`,
      filepath,
    ]),
    path.resolve(filepath),
  );
});

test("accepts a case-insensitive relative growthdata path", () => {
  const cwd = String.raw`C:\Experiments`;

  assert.equal(
    FileOpenModel.growthDataPathFromArgs(["Growth Analyzer.exe", "run.GROWTHDATA"], cwd),
    path.resolve(cwd, "run.GROWTHDATA"),
  );
});

test("ignores launch arguments that are not growthdata files", () => {
  assert.equal(
    FileOpenModel.growthDataPathFromArgs(["Growth Analyzer.exe", "--inspect", "run.xlsx"]),
    null,
  );
});

test("Open data uses Excel as the default file type", () => {
  assert.deepEqual(FileOpenModel.openDataFilters(), [
    { name: "Excel workbooks", extensions: ["xlsx", "xls"] },
    { name: "Growth Analyzer data", extensions: ["growthdata"] },
    { name: "All files", extensions: ["*"] },
  ]);
});

test("Export Results defaults beside the currently open data file", () => {
  const excel = path.resolve(String.raw`C:\Experiments\Run 01\growth.xlsx`);
  const archive = path.resolve(String.raw`C:\Experiments\Run 02\saved.growthdata`);
  const exportedArchive = path.resolve(
    String.raw`C:\Experiments\Run 03\growth_data-results.growthdata`,
  );
  const repeatedArchive = path.resolve(
    String.raw`C:\Experiments\Run 04\growth_data-results-results.growthdata`,
  );

  assert.equal(
    FileOpenModel.resultsExportDefaultPath(excel),
    path.join(path.dirname(excel), "growth-results.xlsx"),
  );
  assert.equal(
    FileOpenModel.resultsExportDefaultPath(archive),
    path.join(path.dirname(archive), "saved-results.xlsx"),
  );
  assert.equal(
    FileOpenModel.resultsExportDefaultPath(exportedArchive),
    path.join(path.dirname(exportedArchive), "growth_data-results.xlsx"),
  );
  assert.equal(
    FileOpenModel.resultsExportDefaultPath(repeatedArchive),
    path.join(path.dirname(repeatedArchive), "growth_data-results.xlsx"),
  );
});

test("Growth Analyzer data defaults beside the open workbook", () => {
  const excel = path.resolve(String.raw`C:\Experiments\Run 01\growth_data.xlsx`);
  const archive = path.resolve(String.raw`C:\Experiments\Run 02\saved.growthdata`);

  assert.equal(
    FileOpenModel.growthDataSaveDefaultPath(excel),
    path.join(path.dirname(excel), "growth_data.growthdata"),
  );
  assert.equal(FileOpenModel.growthDataOverwritePath(excel), null);
  assert.equal(FileOpenModel.growthDataOverwritePath(archive), archive);
});

test("figure exports default beside the currently open data file", () => {
  const excel = path.resolve(String.raw`C:\Experiments\Run 01\growth.xlsx`);
  const archive = path.resolve(String.raw`C:\Experiments\Run 02\saved.growthdata`);

  assert.equal(FileOpenModel.openDataDirectory(excel), path.dirname(excel));
  assert.equal(
    FileOpenModel.figureExportDefaultPath(archive, "comparison-OD.svg"),
    path.join(path.dirname(archive), "comparison-OD.svg"),
  );
});

test("figure exports retain the previous default when no data file is open", () => {
  assert.equal(FileOpenModel.openDataDirectory(""), null);
  assert.equal(
    FileOpenModel.figureExportDefaultPath(null, "rate-figure.svg"),
    "rate-figure.svg",
  );
});
