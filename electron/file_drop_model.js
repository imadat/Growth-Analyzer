(function initFileDropModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FileDropModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const supportedExtensions = new Set([".xlsx", ".xls", ".growthdata"]);

  function extension(filename) {
    const value = String(filename || "").trim().toLowerCase();
    const dot = value.lastIndexOf(".");
    return dot >= 0 ? value.slice(dot) : "";
  }

  function isSupported(file) {
    return Boolean(file) && supportedExtensions.has(extension(file.name));
  }

  function select(files) {
    const dropped = Array.from(files || []);
    if (dropped.length !== 1) {
      return {
        file: null,
        error: "Drop one Excel workbook or .growthdata file at a time.",
      };
    }
    if (!isSupported(dropped[0])) {
      return {
        file: null,
        error: "Only .xlsx, .xls, and .growthdata files can be opened.",
      };
    }
    return { file: dropped[0], error: null };
  }

  return { extension, isSupported, select };
}));
