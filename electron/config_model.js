(function initConfigModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ConfigModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value ?? {}));
  }

  function withoutPlotSelection(raw) {
    const config = cloneJson(raw);
    delete config.timecourse;
    delete config.custom_data;
    if (config.comparison && typeof config.comparison === "object") {
      delete config.comparison.sheets;
      Object.values(config.comparison.samples || {}).forEach((sample) => {
        if (sample && typeof sample === "object") delete sample.enabled;
      });
    }
    if (config.rate_tab && typeof config.rate_tab === "object") {
      Object.values(config.rate_tab.samples || {}).forEach((sample) => {
        if (sample && typeof sample === "object") delete sample.enabled;
      });
      Object.values(config.rate_tab.items || {}).forEach((item) => {
        if (item && typeof item === "object") delete item.enabled;
      });
    }
    return config;
  }

  return { withoutPlotSelection };
}));
