(function initDataDisplayModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DataDisplayModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  function finiteNumber(value) {
    if (value == null || typeof value === "boolean") return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function formatDataValue(value, decimalPlaces = 4) {
    const number = finiteNumber(value);
    if (number == null) return value == null ? "" : String(value);
    return number.toFixed(decimalPlaces);
  }

  return { finiteNumber, formatDataValue };
}));
