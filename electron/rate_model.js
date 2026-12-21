(function initRateModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RateModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const palettes = {
    "Okabe-Ito": ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#000000"],
    "Tableau 10": ["#4E79A7", "#F28E2B", "#E15759", "#76B7B2", "#59A14F", "#EDC948", "#B07AA1", "#FF9DA7", "#9C755F", "#BAB0AC"],
    "ColorBrewer Set2": ["#66C2A5", "#FC8D62", "#8DA0CB", "#E78AC3", "#A6D854", "#FFD92F", "#E5C494", "#B3B3B3"],
    "ColorBrewer Dark2": ["#1B9E77", "#D95F02", "#7570B3", "#E7298A", "#66A61E", "#E6AB02", "#A6761D", "#666666"],
    Viridis: ["#440154", "#46327E", "#365C8D", "#277F8E", "#1FA187", "#4AC16D", "#A0DA39", "#FDE725"],
    Plasma: ["#0D0887", "#5302A3", "#8B0AA5", "#B83289", "#DB5C68", "#F48849", "#FEBD2A", "#F0F921"],
    Inferno: ["#000004", "#280B53", "#65156E", "#9F2A63", "#D44842", "#F57D15", "#FAC228", "#FCFFA4"],
    Magma: ["#000004", "#221150", "#5F187F", "#982D80", "#D3436E", "#F8765C", "#FEBB81", "#FCFDBF"],
    Cividis: ["#00224E", "#213B6E", "#4C556C", "#6C6E72", "#8E8978", "#B1A570", "#D9C55C", "#FEE838"],
    Turbo: ["#30123B", "#4776EE", "#1BD0D5", "#61FC6C", "#D2E935", "#FE9B2D", "#DA3907", "#7A0403"],
  };
  const continuousPalettes = new Set([
    "Viridis",
    "Plasma",
    "Inferno",
    "Magma",
    "Cividis",
    "Turbo",
  ]);
  const palette = palettes["Okabe-Ito"];
  const groupMarkers = [
    { value: "o", label: "Circle" },
    { value: "s", label: "Square" },
    { value: "^", label: "Triangle up" },
    { value: "D", label: "Diamond" },
    { value: "v", label: "Triangle down" },
    { value: "p", label: "Pentagon" },
    { value: "X", label: "X" },
    { value: "P", label: "Plus" },
    { value: "*", label: "Star" },
  ];
  const figureSizePresets = {
    "Single column": { width: 85, height: 70 },
    "One-and-half column": { width: 120, height: 80 },
    "Double column": { width: 180, height: 100 },
    Square: { width: 90, height: 90 },
  };
  const growthRateLabel = "Specific growth rate \u03bc (/h)";

  function cleanText(value) {
    const text = String(value ?? "");
    const cleaned = text.replace(/[\uD800-\uDFFF]/g, "\uFFFD");
    return cleaned.includes("Specific growth rate") && cleaned.includes("(/h)")
      ? growthRateLabel
      : cleaned;
  }

  function normalizePaletteSegments(value, fallback = 8) {
    const parsed = Math.round(Number(value));
    const fallbackValue = Math.round(Number(fallback));
    const normalized = Number.isFinite(parsed) ? parsed : fallbackValue;
    return Math.min(64, Math.max(2, Number.isFinite(normalized) ? normalized : 8));
  }

  function normalizeXTickLabelAngle(value, fallback = 0) {
    const parsed = Number(value);
    const fallbackValue = Number(fallback);
    const normalized = Number.isFinite(parsed) ? parsed : fallbackValue;
    return Math.min(180, Math.max(-180, Number.isFinite(normalized) ? normalized : 0));
  }

  function normalizeMarker(value, fallback = "o") {
    const marker = String(value ?? "");
    if (groupMarkers.some((entry) => entry.value === marker)) return marker;
    const fallbackMarker = String(fallback ?? "o");
    return groupMarkers.some((entry) => entry.value === fallbackMarker) ? fallbackMarker : "o";
  }

  function isContinuousPalette(preset) {
    return continuousPalettes.has(preset);
  }

  function paletteColors(preset, segments = 8) {
    const anchors = palettes[preset] || palette;
    if (!isContinuousPalette(preset)) return [...anchors];
    const count = normalizePaletteSegments(segments, anchors.length);
    const rgb = anchors.map((color) => [
      Number.parseInt(color.slice(1, 3), 16),
      Number.parseInt(color.slice(3, 5), 16),
      Number.parseInt(color.slice(5, 7), 16),
    ]);
    return Array.from({ length: count }, (_, index) => {
      const position = count === 1 ? 0 : (index / (count - 1)) * (rgb.length - 1);
      const left = Math.floor(position);
      const right = Math.min(rgb.length - 1, left + 1);
      const fraction = position - left;
      const channels = rgb[left].map((value, channel) => (
        Math.round(value + ((rgb[right][channel] - value) * fraction))
      ));
      return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    });
  }

  function defaultRateConfig() {
    return {
      version: 4,
      plotMode: "Separate",
      separator: ".",
      xAxisMode: "sample",
      colorMode: "sample",
      palettePreset: "Okabe-Ito",
      paletteSegments: 8,
      colorCycleInterval: 8,
      colorRepeatEach: false,
      markerCycleInterval: 9,
      markerRepeatEach: false,
      lineCycleInterval: 1,
      lineRepeatEach: false,
      errorType: "Sample SD",
      showError: true,
      showSwarm: true,
      swarmJitter: 0.10,
      swarmMarkerSize: 24,
      markerEdgeColor: "#ffffff",
      markerEdgeWidth: 0.7,
      showValues: false,
      showTitle: true,
      showXLabel: true,
      showYLabel: true,
      showXTickLabels: true,
      showYTickLabels: true,
      showLegend: true,
      xTickLabelAngle: 0,
      xLabel: "Sample",
      yLabel: "Rate",
      yScale: "linear",
      title: "",
      sizePreset: "Single column",
      plotWidthMm: 85,
      plotHeightMm: 70,
      previewDpi: 144,
      exportFormat: "svg",
      exportDpi: 300,
      exportLayout: "grid",
      exportRows: "",
      exportColumns: "",
      transparentBackground: false,
      fontFamily: "Noto Sans JP",
      fontSize: 9,
      barWidth: 0.72,
      lineWidth: 0.8,
      yMin: "",
      yMax: "",
      yTicks: "",
      showGrid: true,
      samples: {},
      groups: {},
      items: {},
    };
  }

  function hydrateConfig(rate, saved = {}) {
    const config = { ...defaultRateConfig(), ...saved };
    config.fontFamily = "Noto Sans JP";
    if (!saved.xAxisMode && saved.yAxisMode) config.xAxisMode = saved.yAxisMode;
    config.samples = { ...(saved.samples || {}) };
    config.groups = { ...(saved.groups || {}) };
    config.items = { ...(saved.items || {}) };
    config.paletteSegments = normalizePaletteSegments(config.paletteSegments);
    config.xTickLabelAngle = normalizeXTickLabelAngle(config.xTickLabelAngle);
    config.exportLayout = config.exportLayout === "individual" ? "individual" : "grid";
    const activePalette = paletteColors(config.palettePreset, config.paletteSegments);
    (rate?.samples || []).forEach((sample, index) => {
      config.samples[sample] = {
        enabled: true,
        label: sample,
        color: activePalette[index % activePalette.length],
        ...(config.samples[sample] || {}),
      };
      if (!/^#[0-9a-f]{6}$/i.test(config.samples[sample].color)) {
        config.samples[sample].color = activePalette[index % activePalette.length];
      }
    });
    const separator = String(config.separator ?? ".");
    [...new Set((rate?.samples || []).map((sample) => (
      separator && sample.includes(separator) ? sample.split(separator)[0].trim() : sample
    )))].forEach((group, index) => {
      const savedGroup = config.groups[group] || {};
      const styleOverrides = { ...(savedGroup.styleOverrides || {}) };
      for (const style of ["color", "marker", "lineStyle"]) {
        if (savedGroup[style] == null && styleOverrides[style] == null) styleOverrides[style] = false;
      }
      config.groups[group] = {
        color: activePalette[index % activePalette.length],
        marker: groupMarkers[index % groupMarkers.length].value,
        lineStyle: "-",
        ...savedGroup,
        styleOverrides,
      };
      if (!/^#[0-9a-f]{6}$/i.test(config.groups[group].color)) {
        config.groups[group].color = activePalette[index % activePalette.length];
      }
      config.groups[group].marker = normalizeMarker(
        config.groups[group].marker,
        groupMarkers[index % groupMarkers.length].value,
      );
    });
    (rate?.items || []).forEach((item, index) => {
      const savedItem = config.items[item] || {};
      config.items[item] = {
        enabled: true,
        invert: false,
        label: rate?.customItems?.[item] || item,
        color: activePalette[index % activePalette.length],
        yLabel: rate?.customItems?.[item] || item,
        yScale: "linear",
        yMin: "",
        yMax: "",
        yTicks: "",
        ...savedItem,
      };
      config.items[item].label = cleanText(config.items[item].label || item);
      config.items[item].yLabel = cleanText(config.items[item].yLabel || config.items[item].label || item);
      config.items[item].yScale = config.items[item].yScale === "log" ? "log" : "linear";
      if (!/^#[0-9a-f]{6}$/i.test(config.items[item].color)) {
        config.items[item].color = activePalette[index % activePalette.length];
      }
    });
    config.yScale = config.yScale === "log" ? "log" : "linear";
    return config;
  }

  function sampleLabel(sample, config) {
    return String(config.samples?.[sample]?.label ?? "").trim() || sample;
  }

  function groupStyleSamples(rate, config) {
    const items = (rate?.items || []).filter((item) => config.items?.[item]?.enabled !== false);
    return (rate?.samples || []).filter((sample) => (
      config.samples?.[sample]?.enabled !== false
      && items.some((item) => Number.isFinite(rate.values?.[sample]?.[item]))
    ));
  }

  function axisLabel(sample, config) {
    if (config.xAxisMode === "group") {
      const separator = String(config.separator ?? "");
      return separator && sample.includes(separator) ? sample.split(separator)[0].trim() : sample;
    }
    return sampleLabel(sample, config);
  }

  function sampleSd(values) {
    if (values.length < 2) return null;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + ((value - mean) ** 2), 0)
      / (values.length - 1);
    return Math.sqrt(variance);
  }

  function errorValue(values, type) {
    if (type === "None" || values.length < 2) return null;
    const sd = sampleSd(values);
    if (type === "SE") return sd / Math.sqrt(values.length);
    if (type === "95% CI") return (sd / Math.sqrt(values.length)) * 1.96;
    return sd;
  }

  function buildCharts(rate, inputConfig) {
    const config = hydrateConfig(rate, inputConfig);
    const samples = rate.samples.filter((sample) => config.samples[sample]?.enabled !== false);
    const items = rate.items.filter((item) => config.items[item]?.enabled !== false);
    const categories = [];
    const members = new Map();
    samples.forEach((sample) => {
      // Display names must not merge independent samples in sample mode.
      const label = config.xAxisMode === "sample" ? sample : axisLabel(sample, config);
      if (!members.has(label)) {
        categories.push(label);
        members.set(label, []);
      }
      members.get(label).push(sample);
    });

    const series = items.map((item) => {
      const itemConfig = config.items[item];
      return {
        key: item,
        label: itemConfig.label || item,
        color: itemConfig.color,
        points: categories.map((category) => {
          const categorySamples = members.get(category);
          const values = categorySamples
            .map((sample) => rate.values[sample]?.[item])
            .filter((value) => Number.isFinite(value))
            .map((value) => itemConfig.invert ? -value : value);
          const value = values.length
            ? values.reduce((sum, current) => sum + current, 0) / values.length
            : null;
          const representative = categorySamples[0];
          return {
            category,
            samples: categorySamples,
            value,
            error: errorValue(values, config.errorType),
            color: config.colorMode === "sample"
              ? (config.xAxisMode === "group"
                ? config.groups[category]?.color
                : config.samples[representative].color)
              : itemConfig.color,
          };
        }),
      };
    });

    const displayCategories = categories.map((category) => (
      config.xAxisMode === "sample" ? sampleLabel(category, config) : category
    ));
    if (config.plotMode === "Separate") {
      return series.map((entry) => ({ title: entry.label, categories: displayCategories, series: [entry] }));
    }
    return [{ title: config.title || "Specific rates", categories: displayCategories, series }];
  }

  function applyPalette(rate, config, preset, segments = config.paletteSegments) {
    config.palettePreset = palettes[preset] ? preset : "Okabe-Ito";
    config.paletteSegments = normalizePaletteSegments(segments);
    const colors = paletteColors(config.palettePreset, config.paletteSegments);
    (rate?.samples || []).forEach((sample, index) => {
      config.samples[sample].color = colors[index % colors.length];
    });
    Object.keys(config.groups || {}).forEach((group, index) => {
      config.groups[group].color = colors[index % colors.length];
    });
    (rate?.items || []).forEach((item, index) => {
      config.items[item].color = colors[index % colors.length];
    });
    return config;
  }

  function paletteColor(preset, oneBasedIndex, segments = 8) {
    const colors = paletteColors(preset, segments);
    const index = Math.max(1, Number(oneBasedIndex) || 1) - 1;
    return colors[index % colors.length];
  }

  function applyFigureSize(config, preset) {
    config.sizePreset = preset;
    const size = figureSizePresets[preset];
    if (size) {
      config.plotWidthMm = size.width;
      config.plotHeightMm = size.height;
    }
    return config;
  }

  return {
    palettes,
    palette,
    groupMarkers,
    continuousPalettes,
    figureSizePresets,
    defaultRateConfig,
    hydrateConfig,
    applyPalette,
    paletteColor,
    paletteColors,
    isContinuousPalette,
    normalizePaletteSegments,
    normalizeXTickLabelAngle,
    normalizeMarker,
    applyFigureSize,
    axisLabel,
    sampleLabel,
    groupStyleSamples,
    buildCharts,
    sampleSd,
  };
}));
