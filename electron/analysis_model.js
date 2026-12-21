(function initAnalysisModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AnalysisModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  function availableItems(workbook) {
    return [...(workbook?.sheetNames || [])];
  }

  function availableSamples(workbook) {
    return availableSamplesForItems(workbook, availableItems(workbook));
  }

  function availableSamplesForItems(workbook, selectedItems) {
    const samples = [];
    const seen = new Set();
    const available = new Set(availableItems(workbook));
    (selectedItems || []).filter((item) => available.has(item)).forEach((item) => {
      (workbook?.sheets?.[item]?.numericColumns || []).forEach((sample) => {
        if (seen.has(sample)) return;
        seen.add(sample);
        samples.push(sample);
      });
    });
    return samples;
  }

  function hydrateItems(workbook, savedItems = null) {
    const items = availableItems(workbook);
    const saved = Array.isArray(savedItems) ? savedItems : null;
    const selected = new Set(saved || []);
    const hydrated = items.filter((item) => selected.has(item));
    return hydrated.length || saved?.length === 0 ? hydrated : items.slice(0, 1);
  }

  function hydrateSelection(workbook, saved = {}) {
    const samples = availableSamples(workbook);
    const savedItems = Array.isArray(saved.items) ? saved.items : null;
    const savedSamples = Array.isArray(saved.samples) ? saved.samples : null;
    const selectedSamples = new Set(savedSamples || []);
    const hydratedSamples = samples.filter((sample) => selectedSamples.has(sample));
    return {
      items: hydrateItems(workbook, savedItems),
      samples: hydratedSamples.length || savedSamples?.length === 0
        ? hydratedSamples
        : samples.slice(0, 1),
    };
  }

  function hydrateComparisonSamples(samples, saved = {}, colors = []) {
    const result = { ...(saved || {}) };
    (samples || []).forEach((sample, index) => {
      result[sample] = {
        enabled: true,
        color: colors.length ? colors[index % colors.length] : "#0072B2",
        ...(saved?.[sample] || {}),
      };
    });
    return result;
  }

  function buildCharts(workbook, selection) {
    const selectedItems = new Set(selection?.items || []);
    const selectedSamples = new Set(selection?.samples || []);
    const items = availableItems(workbook).filter((item) => selectedItems.has(item));
    const samples = availableSamples(workbook).filter((sample) => selectedSamples.has(sample));
    return samples.flatMap((sample) => items.map((item) => ({ item, sample })));
  }

  function numericValue(value) {
    if (value == null || String(value).trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function numericPoints(rows, sample) {
    return (rows || []).map((row) => ({
      x: numericValue(row?.Time),
      y: numericValue(row?.[sample]),
    })).filter((point) => point.x != null && point.y != null);
  }

  function calculationRegions(workbook, sample, settings = {}) {
    const firstSheet = workbook?.sheets?.[workbook?.sheetNames?.[0]];
    const sourceRows = workbook?.sheets?.OD?.rows || firstSheet?.rows || [];
    const rangeSheet = workbook?.sheets?.[settings.y_range_sheet || "OD"];
    const rangeRows = rangeSheet?.rows || [];
    const hasRangeSeries = (rangeSheet?.numericColumns || []).includes(sample);
    const yMin = numericValue(settings.y_min);
    const yMax = numericValue(settings.y_max);
    const custom = settings.use_custom_time_ranges
      ? settings.custom_time_ranges?.[sample]
      : null;
    const useTimeRange = custom?.enabled === true ? true : Boolean(settings.use_time_range);
    const timeMin = numericValue(custom?.enabled === true ? custom.time_min : settings.time_min);
    const timeMax = numericValue(custom?.enabled === true ? custom.time_max : settings.time_max);

    const selectedTimes = sourceRows.map((row, index) => {
      const time = numericValue(row?.Time);
      if (time == null) return null;
      let selected = true;
      if (settings.use_y_range !== false) {
        if (!hasRangeSeries) {
          selected = false;
        } else {
          const yValue = numericValue(rangeRows[index]?.[sample]);
          selected = yValue != null
            && (yMin == null || yValue >= yMin)
            && (yMax == null || yValue <= yMax);
        }
      }
      if (useTimeRange) {
        selected = selected
          && (timeMin == null || time >= timeMin)
          && (timeMax == null || time <= timeMax);
      }
      return selected ? time : null;
    });

    const segments = [];
    let current = [];
    selectedTimes.forEach((time) => {
      if (time == null) {
        if (current.length) segments.push(current);
        current = [];
      } else {
        current.push(time);
      }
    });
    if (current.length) segments.push(current);

    return segments.map((times) => {
      let xMin = Math.min(times[0], times[times.length - 1]);
      let xMax = Math.max(times[0], times[times.length - 1]);
      if (useTimeRange) {
        if (timeMin != null) xMin = Math.max(xMin, timeMin);
        if (timeMax != null) xMax = Math.min(xMax, timeMax);
      }
      return { xMin, xMax };
    }).filter((region) => region.xMin <= region.xMax);
  }

  return {
    availableItems,
    availableSamples,
    availableSamplesForItems,
    hydrateItems,
    hydrateSelection,
    hydrateComparisonSamples,
    buildCharts,
    calculationRegions,
    numericValue,
    numericPoints,
  };
}));
