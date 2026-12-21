const path = require("node:path");

function growthDataPath(value, cwd = process.cwd()) {
  if (typeof value !== "string") return null;
  const candidate = value.trim().replace(/^"|"$/g, "");
  if (!candidate || path.extname(candidate).toLowerCase() !== ".growthdata") {
    return null;
  }
  return path.resolve(cwd || process.cwd(), candidate);
}

function growthDataPathFromArgs(argv, cwd = process.cwd()) {
  if (!Array.isArray(argv)) return null;
  for (const value of argv.slice(1)) {
    const candidate = growthDataPath(value, cwd);
    if (candidate) return candidate;
  }
  return null;
}

function openDataFilters() {
  return [
    { name: "Excel workbooks", extensions: ["xlsx", "xls"] },
    { name: "Growth Analyzer data", extensions: ["growthdata"] },
    { name: "All files", extensions: ["*"] },
  ];
}

function resultsExportDefaultPath(filepath) {
  const source = path.resolve(String(filepath || ""));
  const basename = path.basename(source, path.extname(source))
    .replace(/(?:-results?)+$/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .slice(0, 100) || "growth-analysis";
  return path.join(path.dirname(source), `${basename}-results.xlsx`);
}

function growthDataSaveDefaultPath(filepath) {
  const source = path.resolve(String(filepath || ""));
  const basename = path.basename(source, path.extname(source))
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .slice(0, 100) || "growth-analysis";
  return path.join(path.dirname(source), `${basename}.growthdata`);
}

function growthDataOverwritePath(filepath) {
  const source = String(filepath || "").trim();
  if (!source || path.extname(source).toLowerCase() !== ".growthdata") return null;
  return path.resolve(source);
}

function openDataDirectory(filepath) {
  const source = String(filepath || "").trim();
  return source ? path.dirname(path.resolve(source)) : null;
}

function figureExportDefaultPath(filepath, filename) {
  const directory = openDataDirectory(filepath);
  return directory ? path.join(directory, filename) : filename;
}

module.exports = {
  growthDataPath,
  growthDataPathFromArgs,
  openDataFilters,
  resultsExportDefaultPath,
  growthDataSaveDefaultPath,
  growthDataOverwritePath,
  openDataDirectory,
  figureExportDefaultPath,
};
