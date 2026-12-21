(function initComparisonModel(root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./rate_model.js"));
  else root.ComparisonModel = factory(root.RateModel);
}(typeof globalThis !== "undefined" ? globalThis : this, (RateModel) => {
  const lineStyles = [
    { value: "-", label: "Solid" },
    { value: "--", label: "Dashed" },
    { value: ":", label: "Dotted" },
    { value: "-.", label: "Dash-dot" },
  ];
  const cycles = {
    color: { name: "Color", key: "colorCycleInterval", repeatKey: "colorRepeatEach" },
    marker: { name: "Marker", options: RateModel.groupMarkers, key: "markerCycleInterval", repeatKey: "markerRepeatEach" },
    lineStyle: { name: "Line", options: lineStyles, key: "lineCycleInterval", repeatKey: "lineRepeatEach", fallback: 1 },
  };

  function cycleOptions(config, style, colors) {
    return style === "color"
      ? colors || RateModel.paletteColors(config.palettePreset, config.paletteSegments)
      : cycles[style].options.map((entry) => entry.value);
  }

  function normalizeCycleInterval(value, style, config = {}, colors) {
    const { fallback, repeatKey } = cycles[style];
    const count = cycleOptions(config, style, colors).length;
    const number = Number(value);
    const valid = Number.isSafeInteger(number) && number >= 1
      && (config[repeatKey] === true || number <= count);
    return valid ? number : fallback || count;
  }

  function normalizeCycles(config, colors) {
    Object.entries(cycles).forEach(([style, { key, repeatKey }]) => {
      config[repeatKey] = config[repeatKey] === true;
      config[key] = normalizeCycleInterval(config[key], style, config, colors);
    });
  }

  function normalizeLineStyle(value, fallback = "-") {
    return lineStyles.some((entry) => entry.value === value) ? value : fallback;
  }

  function normalizeLegendDimension(value) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : "";
  }

  function groupNames(samples, separator = ".") {
    return [...new Set(samples.map((sample) => (
      separator && sample.includes(separator) ? sample.split(separator)[0].trim() : sample
    )))];
  }

  function selectedGroupNames(config, samples) {
    return groupNames(
      samples.filter((sample) => config.samples?.[sample]?.enabled),
      config.separator || ".",
    );
  }

  function cycleValue(config, style, index, colors) {
    const { key, repeatKey } = cycles[style];
    const options = cycleOptions(config, style, colors);
    const interval = normalizeCycleInterval(config[key], style, config, colors);
    const position = config[repeatKey] === true
      ? Math.floor(index / interval) % options.length
      : index % interval;
    return options[position];
  }

  function hydrateGroups(config, groups, colors) {
    config.groups ||= {};
    normalizeCycles(config, colors);
    groups.forEach((group, index) => {
      const saved = config.groups[group] || {};
      const styleOverrides = {};
      Object.keys(cycles).forEach((style) => {
        styleOverrides[style] = saved.styleOverrides?.[style] ?? (
          saved[style] != null && saved[style] !== cycleValue(config, style, index, colors)
        );
      });
      config.groups[group] = {
        color: cycleValue(config, "color", index, colors),
        ...saved,
        marker: RateModel.normalizeMarker(saved.marker, cycleValue(config, "marker", index)),
        lineStyle: normalizeLineStyle(saved.lineStyle, cycleValue(config, "lineStyle", index)),
        styleOverrides,
      };
    });
  }

  function applyStyleCycle(config, groups, style, interval, colors) {
    config[cycles[style].key] = normalizeCycleInterval(interval, style, config, colors);
    groups.forEach((group, index) => {
      config.groups[group][style] = cycleValue(config, style, index, colors);
      config.groups[group].styleOverrides ||= {};
      config.groups[group].styleOverrides[style] = false;
    });
  }

  function setGroupStyle(config, group, style, value) {
    const settings = config.groups?.[group];
    if (!settings) return;
    settings[style] = value;
    settings.styleOverrides ||= {};
    settings.styleOverrides[style] = true;
  }

  function refreshSelectedCycles(config, groups, colors) {
    let changed = false;
    groups.forEach((group, index) => {
      const settings = config.groups[group];
      Object.keys(cycles).forEach((style) => {
        if (settings.styleOverrides?.[style]) return;
        const value = cycleValue(config, style, index, colors);
        if (settings[style] !== value) changed = true;
        settings[style] = value;
      });
    });
    return changed;
  }

  return { cycles, cycleOptions, lineStyles, normalizeCycleInterval, normalizeCycles, normalizeLineStyle, normalizeLegendDimension, groupNames, selectedGroupNames, hydrateGroups, applyStyleCycle, setGroupStyle, refreshSelectedCycles };
}));
