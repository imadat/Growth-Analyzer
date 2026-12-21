const state = {
  filepath: null,
  workbook: null,
  rate: null,
  calculatedRate: null,
  customData: CustomDataModel.empty(),
  dataView: "raw",
  rateFigure: null,
  rateConfig: RateModel.defaultRateConfig(),
  comparisonFigures: {},
  comparisonConfig: defaultComparisonConfig(),
  analysisSelection: { items: [], samples: [] },
  analysisConfig: defaultAnalysisConfig(),
  calculationConfig: defaultCalculationConfig(),
  qualityConfig: defaultQualityConfig(),
  tukeyConfig: defaultTukeyConfig(),
  activeTab: "data",
  currentSheet: null,
};

let analysisRenderVersion = 0;
let analysisPlotTimer = null;
let comparisonRenderVersion = 0;
let comparisonPlotTimer = null;
let startupDefaults = null;

function defaultCalculationConfig() {
  return {
    dcw_coeff: 0.3,
    time_unit: "hours",
    use_y_range: true,
    y_range_sheet: "OD",
    y_min: 0.2,
    y_max: 0.8,
    use_time_range: false,
    time_min: null,
    time_max: null,
    use_custom_time_ranges: false,
    custom_time_ranges: {},
  };
}

function defaultQualityConfig() {
  return { r2Threshold: 0.9 };
}

function defaultTukeyConfig() {
  return {
    metric: "",
    groupMode: "prefix",
    separator: ".",
    alpha: 0.05,
  };
}

function defaultAnalysisConfig() {
  return {
    widthMm: 45,
    heightMm: 45,
    fontSize: 8,
    lineWidth: 1.2,
    markerSize: 3.5,
    fillCalculatedArea: true,
    enlargeFilledArea: false,
    fillColor: "#d95f59",
    fillAlpha: 0.15,
  };
}

function defaultComparisonConfig() {
  return {
    mode: "sample",
    separator: ".",
    palettePreset: "Okabe-Ito",
    paletteSegments: 8,
    showError: true,
    errorType: "Sample SD",
    showTitle: true,
    showXLabel: true,
    showYLabel: true,
    showXTickLabels: true,
    showYTickLabels: true,
    showLegend: true,
    legendRows: "",
    legendColumns: "",
    legendVertical: false,
    showGrid: true,
    title: "",
    xLabel: "Time",
    yLabel: "",
    yScale: "linear",
    xMin: "",
    xMax: "",
    yMin: "",
    yMax: "",
    xTicks: "",
    yTicks: "",
    xTickInterval: "",
    yTickInterval: "",
    sizePreset: "Single column",
    widthMm: 85,
    heightMm: 70,
    fontSize: 9,
    lineWidth: 1.5,
    markerSize: 3.5,
    markerEdgeColor: "#ffffff",
    markerEdgeWidth: 0.8,
    colorCycleInterval: 8,
    colorRepeatEach: false,
    markerCycleInterval: 9,
    markerRepeatEach: false,
    lineCycleInterval: 1,
    lineRepeatEach: false,
    exportFormat: "svg",
    exportDpi: 300,
    transparentBackground: false,
    sheets: [],
    sheetConfigs: {},
    samples: {},
    groups: {},
  };
}

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const svgNs = "http://www.w3.org/2000/svg";

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function toast(message, error = false) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.toggle("error", error);
  element.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 3200);
}

function plotFailureText(error) {
  const detail = String(error?.message || error || "").trim();
  return detail ? `Plot rendering failed: ${detail}` : "Plot rendering failed.";
}

function setBusy(value) {
  $("#busy").classList.toggle("hidden", !value);
}

function analysisSettings() {
  const optionalNumber = (selector) => {
    const value = $(selector).value.trim();
    return value === "" ? null : Number(value);
  };
  const coefficient = Number($("#dcwCoeff").value);
  const customTimeRanges = customTimeRangesFromForm();
  state.calculationConfig = {
    dcw_coeff: Number.isFinite(coefficient) ? coefficient : 0.3,
    time_unit: $("#timeUnit").value || "hours",
    use_y_range: $("#useYRange").checked,
    y_range_sheet: $("#yRangeSheet").value || state.calculationConfig.y_range_sheet || "OD",
    y_min: optionalNumber("#rangeYMin"),
    y_max: optionalNumber("#rangeYMax"),
    use_time_range: $("#useTimeRange").checked,
    time_min: optionalNumber("#timeMin"),
    time_max: optionalNumber("#timeMax"),
    use_custom_time_ranges: $("#useCustomTimeRanges").checked,
    custom_time_ranges: customTimeRanges,
  };
  return { ...state.calculationConfig };
}

function syncCalculationConfigForm() {
  const config = state.calculationConfig;
  $("#dcwCoeff").value = config.dcw_coeff;
  $("#timeUnit").value = config.time_unit;
  $("#useYRange").checked = config.use_y_range;
  if ([...$("#yRangeSheet").options].some((option) => option.value === config.y_range_sheet)) {
    $("#yRangeSheet").value = config.y_range_sheet;
  }
  $("#rangeYMin").value = config.y_min ?? "";
  $("#rangeYMax").value = config.y_max ?? "";
  $("#useTimeRange").checked = config.use_time_range;
  $("#timeMin").value = config.time_min ?? "";
  $("#timeMax").value = config.time_max ?? "";
  $("#useCustomTimeRanges").checked = config.use_custom_time_ranges;
  $("#customTimeRangePanel").classList.toggle("hidden", !config.use_custom_time_ranges);
}

function customTimeSamples() {
  return state.workbook ? AnalysisModel.availableSamples(state.workbook) : [];
}

function normalizedCustomTimeRanges(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = {};
  const optionalNumber = (value) => {
    if (value == null || String(value).trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  Object.entries(raw).forEach(([sample, value]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    let settings = value;
    if (!("enabled" in value || "time_min" in value || "time_max" in value)) {
      settings = value.growth
        || Object.values(value).find((entry) => entry?.enabled === true)
        || Object.values(value)[0];
    }
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) return;
    result[sample] = {
      enabled: settings.enabled === true,
      time_min: optionalNumber(settings.time_min),
      time_max: optionalNumber(settings.time_max),
    };
  });
  return result;
}

function customTimeRange(sample) {
  state.calculationConfig.custom_time_ranges ||= {};
  state.calculationConfig.custom_time_ranges[sample] ||= {
    enabled: false,
    time_min: null,
    time_max: null,
  };
  return state.calculationConfig.custom_time_ranges[sample];
}

function customTimeRangeSettingsFromRow(row) {
  const optionalNumber = (control) => {
    const value = control?.value?.trim() || "";
    const parsed = Number(value);
    return value !== "" && Number.isFinite(parsed) ? parsed : null;
  };
  return {
    enabled: Boolean(row.querySelector("[data-custom-time-enabled]")?.checked),
    time_min: optionalNumber(row.querySelector("[data-custom-time-min]")),
    time_max: optionalNumber(row.querySelector("[data-custom-time-max]")),
  };
}

function customTimeRangesFromForm() {
  const rows = $$("#customTimeRanges .custom-time-row");
  if (!rows.length) {
    return cloneJson(state.calculationConfig.custom_time_ranges || {});
  }
  return Object.fromEntries(rows.map((row) => [
    row.dataset.sample,
    customTimeRangeSettingsFromRow(row),
  ]));
}

function syncCustomTimeRangeRow(row) {
  state.calculationConfig.custom_time_ranges ||= {};
  state.calculationConfig.custom_time_ranges[row.dataset.sample] = (
    customTimeRangeSettingsFromRow(row)
  );
}

function renderCustomTimeRanges() {
  const host = $("#customTimeRanges");
  host.replaceChildren();
  $("#customTimeRangePanel").classList.toggle(
    "hidden",
    !state.calculationConfig.use_custom_time_ranges,
  );
  if (!state.workbook || !state.calculationConfig.use_custom_time_ranges) return;
  customTimeSamples().forEach((sample) => {
    const settings = customTimeRange(sample);
    const row = document.createElement("div");
    row.className = "custom-time-row";
    row.dataset.sample = sample;
    const enabled = input("checkbox", settings.enabled);
    enabled.dataset.customTimeEnabled = "";
    const label = document.createElement("div");
    label.className = "custom-time-label";
    label.textContent = sample;
    label.title = sample;
    const minimum = input("number", settings.time_min ?? "");
    const maximum = input("number", settings.time_max ?? "");
    minimum.dataset.customTimeMin = "";
    maximum.dataset.customTimeMax = "";
    minimum.step = "any";
    maximum.step = "any";
    minimum.disabled = !settings.enabled;
    maximum.disabled = !settings.enabled;
    enabled.addEventListener("change", () => {
      syncCustomTimeRangeRow(row);
      minimum.disabled = !enabled.checked;
      maximum.disabled = !enabled.checked;
      scheduleAnalysisPlot();
    });
    const updateNumber = () => {
      syncCustomTimeRangeRow(row);
      scheduleAnalysisPlot();
    };
    minimum.addEventListener("input", updateNumber);
    maximum.addEventListener("input", updateNumber);
    row.append(enabled, label, minimum, maximum);
    host.append(row);
  });
}

async function loadWorkbook(filepath) {
  if (!filepath) return;
  if (String(filepath).toLowerCase().endsWith(".growthdata")) {
    await loadGrowthData(filepath);
    return;
  }
  const previousFilepath = state.filepath;
  setBusy(true);
  try {
    const result = await window.growthAnalyzer.runAnalysis({
      command: "load",
      filepath,
      analysis: analysisSettings(),
    });
    state.filepath = filepath;
    state.workbook = result.workbook;
    state.analysisSelection = AnalysisModel.hydrateSelection(
      result.workbook,
      previousFilepath === filepath
        ? state.analysisSelection
        : (startupDefaults?.timecourse || {}),
    );
    state.analysisSelection.samples = AnalysisModel.availableSamples(result.workbook);
    state.comparisonConfig.sheets = AnalysisModel.hydrateItems(
      result.workbook,
      previousFilepath === filepath
        ? state.comparisonConfig.sheets
        : (startupDefaults?.comparison?.sheets ?? null),
    );
    state.calculatedRate = result.rate;
    if (previousFilepath !== filepath) state.customData = CustomDataModel.empty();
    state.rate = CustomDataModel.merge(state.calculatedRate, state.customData);
    state.rateFigure = null;
    state.rateConfig = RateModel.hydrateConfig(state.rate, state.rateConfig);
    clearTukeyResults();
    state.currentSheet = result.workbook.sheetNames[0];
    $("#fileName").textContent = result.workbook.filename;
    $("#fileName").title = filepath;
    $("#saveGrowthDataButton").disabled = false;
    $("#reloadButton").disabled = false;
    $("#exportResultsButton").disabled = false;
    $("#emptyState").classList.add("hidden");
    populateWorkbookControls();
    renderAll();
    if (result.workbook.skippedSheets.length) {
      toast(`Skipped incompatible sheets: ${result.workbook.skippedSheets.join(", ")}`, true);
    } else {
      toast(`Loaded ${result.workbook.filename}`);
    }
  } catch (error) {
    toast(error.message || String(error), true);
  } finally {
    setBusy(false);
  }
}

async function loadGrowthData(filepath) {
  if (!filepath) return;
  setBusy(true);
  try {
    const result = await window.growthAnalyzer.runAnalysis({
      command: "open_growthdata",
      filepath,
    });
    state.filepath = filepath;
    state.workbook = result.workbook;
    state.calculatedRate = CustomDataModel.calculatedOnly(result.rate);
    state.customData = CustomDataModel.normalize(result.configuration?.custom_data || CustomDataModel.empty());
    state.rate = CustomDataModel.merge(state.calculatedRate, state.customData);
    state.rateFigure = null;
    state.comparisonFigures = {};
    state.currentSheet = result.workbook.sheetNames[0];
    applyConfiguration(result.configuration || {});
    clearTukeyResults();
    $("#fileName").textContent = result.workbook.filename;
    $("#fileName").title = filepath;
    $("#saveGrowthDataButton").disabled = false;
    $("#reloadButton").disabled = false;
    $("#exportResultsButton").disabled = false;
    $("#emptyState").classList.add("hidden");
    populateWorkbookControls();
    renderAll();
    if (result.workbook.skippedSheets.length) {
      toast(`Loaded ${result.workbook.filename}; skipped incompatible sheets: ${result.workbook.skippedSheets.join(", ")}`, true);
    } else {
      toast(`Restored ${result.workbook.filename}`);
    }
  } catch (error) {
    toast(`Could not open Growth Analyzer data: ${error.message || String(error)}`, true);
  } finally {
    setBusy(false);
  }
}

async function recalculate() {
  if (!state.filepath) return false;
  setBusy(true);
  try {
    const result = await window.growthAnalyzer.runAnalysis({
      command: "analyze",
      filepath: state.filepath,
      analysis: analysisSettings(),
    });
    state.calculatedRate = result.rate;
    state.rate = CustomDataModel.merge(state.calculatedRate, state.customData);
    state.rateFigure = null;
    state.rateConfig = RateModel.hydrateConfig(state.rate, state.rateConfig);
    populateTukeyMetrics();
    clearTukeyResults();
    renderRateControls();
    renderRateTable();
    renderAnalysisPlot();
    scheduleRatePlot();
    toast("Rates recalculated");
    return true;
  } catch (error) {
    toast(error.message || String(error), true);
    return false;
  } finally {
    setBusy(false);
  }
}

function setOptions(select, values, selected) {
  select.replaceChildren();
  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    option.selected = value === selected;
    select.append(option);
  });
}

function populateWorkbookControls() {
  const names = state.workbook.sheetNames;
  const selectedRangeSheet = names.includes(state.calculationConfig.y_range_sheet)
    ? state.calculationConfig.y_range_sheet
    : "OD";
  state.calculationConfig.y_range_sheet = selectedRangeSheet;
  setOptions($("#yRangeSheet"), names, selectedRangeSheet);
  syncCalculationConfigForm();
  renderCustomTimeRanges();
  renderAnalysisControls();
  syncAnalysisConfigForm();
  renderComparisonSheetControls();
  populateComparisonSamples();
  syncComparisonConfigForm();
}

function renderAll() {
  renderSheetList();
  renderDataTable();
  renderCustomDataEditor();
  populateTukeyMetrics();
  renderAnalysisPlot();
  renderComparisonPlot();
  renderRateControls();
  syncRateConfigForm();
  renderRateTable();
  scheduleRatePlot();
  showTab(state.activeTab);
}

function showTab(name) {
  state.activeTab = name;
  $$(".tab-button").forEach((button) => button.classList.toggle("active", button.dataset.tab === name));
  $$(".tab-panel").forEach((panel) => panel.classList.add("hidden"));
  if (state.workbook) $(`#${name}Tab`).classList.remove("hidden");
}

function toggleRightSidebar(tabSelector, panelSelector, buttonSelector, label) {
  const tab = $(tabSelector);
  const panel = $(panelSelector);
  const button = $(buttonSelector);
  const collapsed = !panel.classList.contains("is-collapsed");
  panel.classList.toggle("is-collapsed", collapsed);
  tab.classList.toggle("right-sidebar-collapsed", collapsed);
  button.textContent = collapsed ? "\u2039" : "\u203a";
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute("aria-label", `${collapsed ? "Show" : "Hide"} ${label}`);
  button.title = button.getAttribute("aria-label");
  if (tabSelector === "#rateTab" && state.rate) {
    requestAnimationFrame(scheduleRatePlot);
  }
}

function renderSheetList() {
  const host = $("#sheetList");
  host.replaceChildren();
  state.workbook.sheetNames.forEach((name) => {
    const button = document.createElement("button");
    button.className = `list-button${state.dataView === "raw" && name === state.currentSheet ? " active" : ""}`;
    button.textContent = name;
    button.addEventListener("click", () => {
      state.currentSheet = name;
      state.dataView = "raw";
      renderSheetList();
      renderDataTable();
    });
    host.append(button);
  });
  $("#customDataButton").classList.toggle("active", state.dataView === "custom");
}

function renderDataTable() {
  const custom = state.dataView === "custom";
  $("#customDataEditor").classList.toggle("hidden", !custom);
  $("#dataTable").parentElement.classList.toggle("hidden", custom);
  if (custom) {
    $("#dataTitle").textContent = "Custom data";
    $("#dataMeta").textContent = `${state.customData.rows.length} samples × ${state.customData.items.length} items`;
    return;
  }
  const sheet = state.workbook.sheets[state.currentSheet];
  $("#dataTitle").textContent = state.currentSheet;
  $("#dataMeta").textContent = `${sheet.rows.length} rows × ${sheet.columns.length} samples`;
  const table = $("#dataTable");
  table.replaceChildren();
  const columns = ["Time", ...sheet.columns];
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  columns.forEach((column) => {
    const cell = document.createElement("th");
    cell.textContent = column;
    headRow.append(cell);
  });
  head.append(headRow);
  const body = document.createElement("tbody");
  sheet.rows.forEach((row) => {
    const tr = document.createElement("tr");
    columns.forEach((column) => {
      const td = document.createElement("td");
      const value = row[column];
      const numeric = DataDisplayModel.finiteNumber(value) != null;
      td.textContent = DataDisplayModel.formatDataValue(value);
      td.classList.toggle("numeric", numeric);
      tr.append(td);
    });
    body.append(tr);
  });
  table.append(head, body);
}

function commitCustomData(raw, redraw = true) {
  const custom = CustomDataModel.normalize(raw);
  const rate = CustomDataModel.merge(state.calculatedRate, custom);
  state.customData = custom;
  state.rate = rate;
  state.rateConfig = RateModel.hydrateConfig(rate, state.rateConfig);
  state.rateFigure = null;
  clearTukeyResults();
  populateTukeyMetrics();
  renderRateControls();
  scheduleRatePlot();
  if (redraw) renderCustomDataEditor();
  if (state.dataView === "custom") renderDataTable();
  $("#customDataStatus").textContent = "Custom data updated. Select the items in Rate to plot them.";
}

function customDataAction(action) {
  try {
    action();
  } catch (error) {
    $("#customDataStatus").textContent = error.message;
    toast(error.message, true);
  }
}

function renderCustomDataEditor() {
  const custom = state.customData;
  const table = $("#customDataTable");
  table.replaceChildren();
  $("#plotCustomDataButton").disabled = !custom.items.length;
  $("#customSampleSuggestions").replaceChildren();
  (state.calculatedRate?.samples || []).forEach((sample) => {
    const option = document.createElement("option");
    option.value = sample;
    $("#customSampleSuggestions").append(option);
  });
  if (!custom.items.length) {
    $("#customDataStatus").textContent = "Add an item or paste a table to begin. Workbook samples are filled in when the first item is added.";
    return;
  }
  const head = document.createElement("thead");
  const header = document.createElement("tr");
  const sampleHeading = document.createElement("th");
  sampleHeading.textContent = "Sample";
  header.append(sampleHeading);
  custom.items.forEach((item) => {
    const cell = document.createElement("th");
    const name = document.createElement("span");
    name.textContent = item;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button";
    remove.textContent = "Remove item";
    remove.setAttribute("aria-label", `Remove item ${item}`);
    remove.addEventListener("click", () => customDataAction(() => {
      commitCustomData({ ...state.customData, items: state.customData.items.filter((entry) => entry !== item) });
    }));
    cell.append(name, remove);
    header.append(cell);
  });
  header.append(document.createElement("th"));
  head.append(header);
  const body = document.createElement("tbody");
  custom.rows.forEach((row, index) => {
    const tr = document.createElement("tr");
    const sampleCell = document.createElement("td");
    const sample = input("text", row.sample);
    sample.setAttribute("aria-label", `Sample name, row ${index + 1}`);
    sample.addEventListener("change", () => customDataAction(() => {
      const next = cloneJson(state.customData);
      next.rows[index].sample = sample.value;
      try { commitCustomData(next); } catch (error) { sample.value = row.sample; throw error; }
    }));
    sampleCell.append(sample);
    tr.append(sampleCell);
    custom.items.forEach((item) => {
      const cell = document.createElement("td");
      const value = input("text", row.values[item] ?? "");
      value.inputMode = "decimal";
      value.placeholder = "—";
      value.setAttribute("aria-label", `${row.sample}: ${item}`);
      value.addEventListener("change", () => customDataAction(() => {
        const next = cloneJson(state.customData);
        try {
          next.rows[index].values[item] = CustomDataModel.number(value.value);
          commitCustomData(next, false);
          value.value = next.rows[index].values[item] ?? "";
        } catch (error) {
          value.value = state.customData.rows[index].values[item] ?? "";
          throw error;
        }
      }));
      cell.append(value);
      tr.append(cell);
    });
    const actions = document.createElement("td");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button";
    remove.textContent = "Remove sample";
    remove.setAttribute("aria-label", `Remove custom values for ${row.sample}`);
    remove.addEventListener("click", () => customDataAction(() => {
      commitCustomData({ ...state.customData, rows: state.customData.rows.filter((_, i) => i !== index) });
    }));
    actions.append(remove);
    tr.append(actions);
    body.append(tr);
  });
  table.append(head, body);
}

$("#customDataButton").addEventListener("click", () => {
  state.dataView = "custom";
  renderSheetList();
  renderDataTable();
  renderCustomDataEditor();
});

$("#addCustomItemForm").addEventListener("submit", (event) => {
  event.preventDefault();
  customDataAction(() => {
    const next = cloneJson(state.customData);
    next.items.push($("#customItemName").value.trim());
    if (!next.rows.length) next.rows = (state.calculatedRate?.samples || []).map((sample) => ({ sample, values: {} }));
    commitCustomData(next);
    $("#customItemName").value = "";
  });
});

$("#addCustomSampleForm").addEventListener("submit", (event) => {
  event.preventDefault();
  customDataAction(() => {
    const next = cloneJson(state.customData);
    next.rows.push({ sample: $("#customSampleName").value.trim(), values: {} });
    commitCustomData(next);
    $("#customSampleName").value = "";
  });
});

$("#importCustomDataButton").addEventListener("click", () => customDataAction(() => {
  commitCustomData(CustomDataModel.importTsv(state.customData, $("#customDataPaste").value));
  $("#customDataPaste").value = "";
}));

$("#plotCustomDataButton").addEventListener("click", () => {
  state.rate.items.forEach((item) => { state.rateConfig.items[item].enabled = Object.hasOwn(state.rate.customItems, item); });
  const customSamples = new Set(state.customData.rows.map((row) => row.sample));
  state.rate.samples.forEach((sample) => { state.rateConfig.samples[sample].enabled = customSamples.has(sample); });
  renderRateControls();
  showTab("rate");
  scheduleRatePlot();
});

function populateTukeyMetrics() {
  const metrics = state.rate?.items || [];
  const selected = metrics.includes(state.tukeyConfig.metric)
    ? state.tukeyConfig.metric
    : (metrics[0] || "");
  state.tukeyConfig.metric = selected;
  setOptions($("#tukeyMetric"), metrics, selected);
  [...$("#tukeyMetric").options].forEach((option) => {
    if (state.rate?.customItems?.[option.value]) option.textContent = `${state.rate.customItems[option.value]} (custom)`;
  });
  syncTukeyConfigForm();
  $("#runTukeyButton").disabled = metrics.length === 0;
}

function syncTukeyConfigForm() {
  $("#tukeyMetric").value = state.tukeyConfig.metric;
  $("#tukeyGroupMode").value = state.tukeyConfig.groupMode;
  $("#tukeySeparator").value = state.tukeyConfig.separator;
  $("#tukeyAlpha").value = state.tukeyConfig.alpha;
}

function clearTukeyResults() {
  $("#tukeyResultsPanel").classList.add("hidden");
  $("#tukeySummaryTable").replaceChildren();
  $("#tukeyComparisonTable").replaceChildren();
  $("#tukeyStatus").textContent = "";
}

function tukeyColumnLabel(column) {
  return ({
    group: "Group",
    n: "n",
    mean: "Mean",
    sd: "SD",
    se: "SE",
    ci95: "95% CI",
    group1: "Group 1",
    group2: "Group 2",
    meandiff: "Mean difference",
    "p-adj": "Adjusted p",
    lower: "Lower 95% CI",
    upper: "Upper 95% CI",
    reject: "Significant",
  })[column] || column;
}

function renderRecordTable(table, records, preferredColumns) {
  table.replaceChildren();
  if (!records.length) return;
  const available = new Set(records.flatMap((record) => Object.keys(record)));
  const columns = preferredColumns.filter((column) => available.has(column));
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  columns.forEach((column) => {
    const cell = document.createElement("th");
    cell.textContent = tukeyColumnLabel(column);
    headRow.append(cell);
  });
  head.append(headRow);
  const body = document.createElement("tbody");
  records.forEach((record) => {
    const row = document.createElement("tr");
    columns.forEach((column) => {
      const cell = document.createElement("td");
      const value = record[column];
      const numeric = DataDisplayModel.finiteNumber(value) != null;
      cell.textContent = numeric
        ? (column === "n" ? String(value) : DataDisplayModel.formatDataValue(value))
        : (typeof value === "boolean" ? (value ? "Yes" : "No") : (value ?? ""));
      cell.classList.toggle("numeric", numeric);
      if (column === "reject") cell.className = value ? "significant" : "not-significant";
      row.append(cell);
    });
    body.append(row);
  });
  table.append(head, body);
}

async function runTukeyKramer() {
  if (!state.rate) return;
  const alpha = Number($("#tukeyAlpha").value);
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    toast("Alpha must be greater than 0 and less than 1.", true);
    return;
  }
  state.tukeyConfig = {
    metric: $("#tukeyMetric").value,
    groupMode: $("#tukeyGroupMode").value,
    separator: $("#tukeySeparator").value,
    alpha,
  };
  const button = $("#runTukeyButton");
  button.disabled = true;
  $("#tukeyStatus").textContent = "Running Tukey–Kramer test...";
  try {
    const result = await window.growthAnalyzer.runAnalysis({
      command: "tukey_kramer",
      rate: state.rate,
      metric: state.tukeyConfig.metric,
      group_mode: state.tukeyConfig.groupMode,
      separator: state.tukeyConfig.separator,
      alpha: state.tukeyConfig.alpha,
    });
    const tukey = result.tukey;
    renderRecordTable(
      $("#tukeySummaryTable"),
      tukey.group_summary,
      ["group", "n", "mean", "sd", "se", "ci95"],
    );
    renderRecordTable(
      $("#tukeyComparisonTable"),
      tukey.comparisons,
      ["group1", "group2", "meandiff", "p-adj", "lower", "upper", "reject"],
    );
    $("#tukeyResultsPanel").classList.remove("hidden");
    if (tukey.status === "ok") {
      $("#tukeyStatus").textContent = `${tukey.comparisons.length} pairwise comparison(s); alpha = ${formatNumber(tukey.alpha)}.`;
    } else {
      $("#tukeyStatus").textContent = "At least two groups and residual replication are required.";
    }
  } catch (error) {
    $("#tukeyStatus").textContent = "Tukey–Kramer test failed.";
    toast(error.message || String(error), true);
  } finally {
    button.disabled = false;
  }
}

function renderSelectionChoices(host, values, selected, onChange) {
  host.replaceChildren();
  const selectedValues = new Set(selected);
  values.forEach((value) => {
    const label = document.createElement("label");
    label.className = "selection-choice";
    const checkbox = input("checkbox", selectedValues.has(value));
    const text = document.createElement("span");
    text.className = "row-label";
    text.textContent = value;
    checkbox.addEventListener("change", () => onChange(value, checkbox.checked));
    label.append(checkbox, text);
    host.append(label);
  });
}

function updateAnalysisStatus() {
  const items = AnalysisModel.availableItems(state.workbook);
  const samples = AnalysisModel.availableSamples(state.workbook);
  const itemCount = state.analysisSelection.items.length;
  $("#toggleAnalysisItems").textContent = itemCount === items.length ? "Clear" : "Select all";
  $("#toggleAnalysisItems").disabled = items.length === 0;
  const plotCount = itemCount * samples.length;
  $("#analysisSummary").textContent = `${itemCount} item${itemCount === 1 ? "" : "s"} | all ${samples.length} sample${samples.length === 1 ? "" : "s"} | ${plotCount} plot${plotCount === 1 ? "" : "s"}`;
}

function setAnalysisItemSelection(value, enabled) {
  const available = AnalysisModel.availableItems(state.workbook);
  const selected = new Set(state.analysisSelection.items);
  if (enabled) selected.add(value);
  else selected.delete(value);
  state.analysisSelection.items = available.filter((entry) => selected.has(entry));
  updateAnalysisStatus();
  renderAnalysisPlot();
}

function renderAnalysisControls() {
  renderSelectionChoices(
    $("#analysisItems"),
    AnalysisModel.availableItems(state.workbook),
    state.analysisSelection.items,
    setAnalysisItemSelection,
  );
  const sampleHost = $("#analysisSampleNames");
  sampleHost.replaceChildren();
  AnalysisModel.availableSamples(state.workbook).forEach((sample) => {
    sampleHost.append(sampleNameField(sample));
  });
  updateAnalysisStatus();
}

function toggleAnalysisItems() {
  const available = AnalysisModel.availableItems(state.workbook);
  state.analysisSelection.items = state.analysisSelection.items.length === available.length
    ? []
    : [...available];
  renderAnalysisControls();
  renderAnalysisPlot();
}

function selectedComparisonSheets() {
  const selected = new Set(state.comparisonConfig.sheets || []);
  return AnalysisModel.availableItems(state.workbook).filter((sheet) => selected.has(sheet));
}

function comparisonAvailableSamples() {
  return AnalysisModel.availableSamplesForItems(state.workbook, selectedComparisonSheets());
}

function selectedComparisonGroups() {
  return ComparisonModel.selectedGroupNames(state.comparisonConfig, comparisonAvailableSamples());
}

function selectedRateGroups() {
  return ComparisonModel.groupNames(
    RateModel.groupStyleSamples(state.rate, state.rateConfig), state.rateConfig.separator || ".",
  );
}

function hydrateRateGroupStyles() {
  const config = state.rateConfig;
  ComparisonModel.hydrateGroups(
    config, ComparisonModel.groupNames(state.rate?.samples || [], config.separator || "."),
    RateModel.paletteColors(config.palettePreset, config.paletteSegments),
  );
  if (config.xAxisMode === "group") {
    ComparisonModel.refreshSelectedCycles(config, selectedRateGroups());
  }
}

function updateComparisonStatus() {
  const sheets = selectedComparisonSheets();
  const samples = comparisonAvailableSamples();
  const selectedSamples = samples.filter(
    (sample) => state.comparisonConfig.samples[sample]?.enabled,
  ).length;
  $("#toggleComparisonSheets").textContent = sheets.length === state.workbook.sheetNames.length
    ? "Clear"
    : "Select all";
  $("#comparisonSummary").textContent = `${sheets.length} sheet${sheets.length === 1 ? "" : "s"} | ${selectedSamples} sample${selectedSamples === 1 ? "" : "s"}`;
  $("#comparisonExportFigure").disabled = sheets.length === 0;
  $("#comparisonExportFigure").title = sheets.length > 1
    ? "Export all selected comparison figures"
    : "Export the selected comparison figure";
  $("#comparisonExportLegend").disabled = sheets.length === 0 || selectedSamples === 0;
  $("#selectAllComparisonSamples").disabled = samples.length === 0
    || selectedSamples === samples.length;
  $("#unselectAllComparisonSamples").disabled = selectedSamples === 0;
}

function renderComparisonSheetControls() {
  renderSelectionChoices(
    $("#comparisonSheets"),
    AnalysisModel.availableItems(state.workbook),
    selectedComparisonSheets(),
    (sheet, enabled) => {
      const selected = new Set(state.comparisonConfig.sheets || []);
      if (enabled) selected.add(sheet);
      else selected.delete(sheet);
      state.comparisonConfig.sheets = AnalysisModel.availableItems(state.workbook)
        .filter((item) => selected.has(item));
      renderComparisonSheetControls();
      populateComparisonSamples();
      renderComparisonPlot();
    },
  );
  renderComparisonItemControls();
  updateComparisonStatus();
}

function toggleComparisonSheets() {
  const sheets = AnalysisModel.availableItems(state.workbook);
  state.comparisonConfig.sheets = selectedComparisonSheets().length === sheets.length
    ? []
    : [...sheets];
  renderComparisonSheetControls();
  populateComparisonSamples();
  renderComparisonPlot();
}

function groupName(sample, separator) {
  return separator && sample.includes(separator)
    ? sample.split(separator)[0].trim()
    : sample;
}

function sampleDisplayName(sample) {
  return RateModel.sampleLabel(sample, state.rateConfig);
}

function setSharedSampleLabel(sample, label) {
  state.rateConfig.samples[sample] ||= {};
  state.rateConfig.samples[sample].label = label;
  state.comparisonConfig.samples[sample] ||= {};
  state.comparisonConfig.samples[sample].label = label;
}

function sampleNameField(sample) {
  const field = document.createElement("label");
  field.className = "sample-name-field";
  const original = document.createElement("span");
  original.textContent = sample;
  original.title = sample;
  const control = input("text", state.rateConfig.samples[sample]?.label ?? sample);
  control.placeholder = sample;
  control.dataset.sampleLabel = sample;
  control.setAttribute("aria-label", `Display name for ${sample}`);
  control.addEventListener("input", () => {
    setSharedSampleLabel(sample, control.value);
    $$('input[data-sample-label]').forEach((other) => {
      if (other !== control && other.dataset.sampleLabel === sample) other.value = control.value;
    });
    scheduleAnalysisPlot();
    scheduleComparisonPlot();
    scheduleRatePlot();
  });
  field.append(original, control);
  return field;
}

function importSampleLabels(samples) {
  Object.entries(samples || {}).forEach(([sample, config]) => {
    if (typeof config?.label === "string") setSharedSampleLabel(sample, config.label);
  });
}

function setSharedSampleColor(sample, color) {
  if (state.comparisonConfig.samples[sample]) {
    state.comparisonConfig.samples[sample].color = color;
  }
  if (state.rateConfig.samples[sample]) state.rateConfig.samples[sample].color = color;
}

function setSharedGroupColor(group, color, manual = false) {
  if (state.comparisonConfig.groups[group]) state.comparisonConfig.groups[group].color = color;
  if (manual) ComparisonModel.setGroupStyle(state.comparisonConfig, group, "color", color);
  const override = manual || state.comparisonConfig.groups[group]?.styleOverrides?.color === true;
  if (state.rateConfig.groups[group] && (override || state.rateConfig.xAxisMode !== "group")) {
    state.rateConfig.groups[group].color = color;
    state.rateConfig.groups[group].styleOverrides ||= {};
    state.rateConfig.groups[group].styleOverrides.color = override;
  }
}

function setSharedGroupMarker(group, marker, manual = false) {
  const normalized = RateModel.normalizeMarker(marker);
  if (state.comparisonConfig.groups[group]) state.comparisonConfig.groups[group].marker = normalized;
  if (manual) ComparisonModel.setGroupStyle(state.comparisonConfig, group, "marker", normalized);
  const override = manual || state.comparisonConfig.groups[group]?.styleOverrides?.marker === true;
  if (state.rateConfig.groups[group] && (override || state.rateConfig.xAxisMode !== "group")) {
    state.rateConfig.groups[group].marker = normalized;
    state.rateConfig.groups[group].styleOverrides ||= {};
    state.rateConfig.groups[group].styleOverrides.marker = override;
  }
}

function setSharedGroupLine(group, lineStyle) {
  ComparisonModel.setGroupStyle(state.comparisonConfig, group, "lineStyle", lineStyle);
  ComparisonModel.setGroupStyle(state.rateConfig, group, "lineStyle", lineStyle);
  $$('select[data-line-group]').forEach((control) => {
    if (control.dataset.lineGroup === group) control.value = lineStyle;
  });
}

function reconcileSharedColors(samples) {
  if (!state.rate) return;
  const ratePreset = state.rateConfig.palettePreset;
  const comparisonPreset = state.comparisonConfig.palettePreset;
  const rateColors = RateModel.paletteColors(
    ratePreset,
    state.rateConfig.paletteSegments,
  );
  const comparisonColors = RateModel.paletteColors(
    comparisonPreset,
    state.comparisonConfig.paletteSegments,
  );
  samples.forEach((sample, index) => {
    const rate = state.rateConfig.samples[sample];
    const comparison = state.comparisonConfig.samples[sample];
    if (!rate || !comparison) return;
    const rateIsCustom = String(rate.color).toLowerCase() !== rateColors[index % rateColors.length].toLowerCase();
    const comparisonIsCustom = String(comparison.color).toLowerCase() !== comparisonColors[index % comparisonColors.length].toLowerCase();
    const color = comparisonIsCustom && !rateIsCustom ? comparison.color : rate.color;
    setSharedSampleColor(sample, color);
  });
  const separator = state.rateConfig.separator || state.comparisonConfig.separator || ".";
  const groups = [...new Set(samples.map((sample) => groupName(sample, separator)))];
  groups.forEach((group, index) => {
    const rate = state.rateConfig.groups[group];
    const comparison = state.comparisonConfig.groups[group];
    if (!rate || !comparison) return;
    // Once both tabs track overrides, keep their automatic cycles independent.
    // Explicit manual edits are synchronized by the shared style setters.
    if (rate.styleOverrides && comparison.styleOverrides) return;
    const rateIsCustom = String(rate.color).toLowerCase() !== rateColors[index % rateColors.length].toLowerCase();
    const comparisonIsCustom = String(comparison.color).toLowerCase() !== comparisonColors[index % comparisonColors.length].toLowerCase();
    const manualColor = comparison.styleOverrides?.color || rate.styleOverrides?.color;
    const color = comparison.styleOverrides?.color ? comparison.color
      : rate.styleOverrides?.color ? rate.color
        : state.rateConfig.xAxisMode === "group" ? comparison.color
          : comparisonIsCustom && !rateIsCustom ? comparison.color : rate.color;
    setSharedGroupColor(group, color, Boolean(manualColor));
    const defaultMarker = RateModel.groupMarkers[index % RateModel.groupMarkers.length].value;
    const rateMarker = RateModel.normalizeMarker(rate.marker, defaultMarker);
    const comparisonMarker = RateModel.normalizeMarker(comparison.marker, defaultMarker);
    setSharedGroupMarker(
      group,
      comparison.styleOverrides?.marker ? comparisonMarker
        : rate.styleOverrides?.marker ? rateMarker
          : state.rateConfig.xAxisMode === "group" ? comparisonMarker
            : comparisonMarker !== defaultMarker && rateMarker === defaultMarker ? comparisonMarker : rateMarker,
      Boolean(comparison.styleOverrides?.marker || rate.styleOverrides?.marker),
    );
  });
  state.comparisonConfig.palettePreset = state.rateConfig.palettePreset;
}

function refreshColorSwatches(profile, key, color) {
  $$('input[type="color"][data-color-profile]').forEach((control) => {
    if (control.dataset.colorProfile === profile && control.dataset.colorKey === key) {
      control.value = color;
    }
  });
}

function refreshGroupMarkerControls(group, marker) {
  $$('select[data-marker-group]').forEach((control) => {
    if (control.dataset.markerGroup === group) control.value = marker;
  });
}

function hydrateComparisonConfig(samples) {
  const config = state.comparisonConfig;
  config.paletteSegments = RateModel.normalizePaletteSegments(config.paletteSegments);
  const colors = RateModel.paletteColors(config.palettePreset, config.paletteSegments);
  config.samples = AnalysisModel.hydrateComparisonSamples(
    samples,
    config.samples,
    colors,
  );
  samples.forEach((sample) => {
    config.samples[sample].label = state.rateConfig.samples[sample]?.label ?? sample;
  });
  ComparisonModel.hydrateGroups(
    config,
    ComparisonModel.groupNames(AnalysisModel.availableSamples(state.workbook), config.separator || "."),
    colors,
  );
  return config;
}

function populateComparisonSamples() {
  const samples = comparisonAvailableSamples();
  const host = $("#comparisonSamples");
  host.replaceChildren();
  hydrateComparisonConfig(samples);
  reconcileSharedColors(samples);
  if (state.comparisonConfig.mode === "group") {
    const groups = selectedComparisonGroups();
    const changed = ComparisonModel.refreshSelectedCycles(state.comparisonConfig, groups);
    groups.forEach((group) => {
      setSharedGroupColor(group, state.comparisonConfig.groups[group].color);
      setSharedGroupMarker(group, state.comparisonConfig.groups[group].marker);
    });
    if (changed) {
      renderRateControls();
      scheduleRatePlot();
    }
  }
  samples.forEach((sample) => {
    const config = state.comparisonConfig.samples[sample];
    const group = groupName(sample, state.comparisonConfig.separator || ".");
    const grouped = state.comparisonConfig.mode === "group";
    const colorConfig = grouped ? state.comparisonConfig.groups[group] : config;
    const row = document.createElement("div");
    row.className = "rate-row sample-row";
    const enabled = input("checkbox", config.enabled);
    const text = sampleNameField(sample);
    const color = input("color", colorConfig.color);
    color.dataset.colorProfile = grouped ? "group" : "sample";
    color.dataset.colorKey = grouped ? group : sample;
    const paletteIndex = paletteIndexSelect(colorConfig.color, (selectedColor) => {
      if (grouped) setSharedGroupColor(group, selectedColor, true);
      else setSharedSampleColor(sample, selectedColor);
      color.value = selectedColor;
      refreshColorSwatches(grouped ? "group" : "sample", grouped ? group : sample, selectedColor);
      renderComparisonPlot();
      scheduleRatePlot();
    }, state.comparisonConfig.palettePreset, state.comparisonConfig.paletteSegments);
    enabled.addEventListener("change", () => {
      state.comparisonConfig.samples[sample].enabled = enabled.checked;
      populateComparisonSamples();
      renderComparisonPlot();
    });
    color.disabled = grouped;
    paletteIndex.disabled = grouped;
    if (grouped) {
      color.title = `This sample uses the ${group} group color from Comparison config.`;
      paletteIndex.title = color.title;
    }
    color.addEventListener("input", () => {
      setSharedSampleColor(sample, color.value);
      paletteIndex.value = "custom";
      refreshColorSwatches("sample", sample, color.value);
      renderComparisonPlot();
      scheduleRatePlot();
    });
    row.append(enabled, text, color, paletteIndex);
    host.append(row);
  });
  renderComparisonGroupColors();
  updateComparisonStatus();
}

function setComparisonSampleSelection(enabled) {
  const samples = comparisonAvailableSamples();
  hydrateComparisonConfig(samples);
  samples.forEach((sample) => {
    state.comparisonConfig.samples[sample].enabled = enabled;
  });
  populateComparisonSamples();
  renderComparisonPlot();
}

function renderComparisonGroupColors() {
  const section = $("#comparisonGroupColorSection");
  const host = $("#comparisonGroupColors");
  section.classList.toggle("hidden", state.comparisonConfig.mode !== "group");
  host.replaceChildren();
  if (state.comparisonConfig.mode !== "group") return;
  const groups = selectedComparisonGroups();
  groups.forEach((group) => {
    const config = state.comparisonConfig.groups[group];
    const row = document.createElement("div");
    row.className = "group-color-row";
    const label = document.createElement("span");
    label.className = "row-label";
    label.textContent = group;
    const color = input("color", config.color);
    color.dataset.colorProfile = "group";
    color.dataset.colorKey = group;
    const paletteIndex = paletteIndexSelect(config.color, (selectedColor) => {
      setSharedGroupColor(group, selectedColor, true);
      color.value = selectedColor;
      refreshColorSwatches("group", group, selectedColor);
      renderComparisonPlot();
      scheduleRatePlot();
    }, state.comparisonConfig.palettePreset, state.comparisonConfig.paletteSegments);
    color.addEventListener("input", () => {
      setSharedGroupColor(group, color.value, true);
      paletteIndex.value = "custom";
      refreshColorSwatches("group", group, color.value);
      renderComparisonPlot();
      scheduleRatePlot();
    });
    const marker = groupMarkerField(group, config.marker, (selectedMarker) => {
      setSharedGroupMarker(group, selectedMarker, true);
      refreshGroupMarkerControls(group, selectedMarker);
      renderComparisonPlot();
      scheduleRatePlot();
    });
    const line = groupLineField(group, config.lineStyle, (selectedLine) => {
      setSharedGroupLine(group, selectedLine);
      renderComparisonPlot();
      scheduleRatePlot();
    });
    row.append(label, color, paletteIndex, marker, line);
    host.append(row);
  });
}

function numericSeries(sheetName, samples, colorOrder = samples) {
  const sheet = state.workbook.sheets[sheetName];
  return samples.map((sample) => {
    const colorIndex = Math.max(colorOrder.indexOf(sample), 0);
    return {
      name: sample,
      label: sampleDisplayName(sample),
      color: RateModel.palette[colorIndex % RateModel.palette.length],
      points: AnalysisModel.numericPoints(sheet.rows, sample),
    };
  });
}

function figurePreviewSource(figure) {
  if (figure?.svg) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(figure.svg)}`;
  }
  return figure?.png || "";
}

function createFigureImage(figure, alt) {
  const image = document.createElement("img");
  image.className = "rate-figure";
  image.alt = alt;
  image.src = figurePreviewSource(figure);
  return image;
}

function lineChart(series, xLabel = "Time", yLabel = "Value") {
  const width = 900;
  const height = 520;
  const margin = { left: 72, right: 24, top: 28, bottom: 58 };
  const points = series.flatMap((entry) => entry.points);
  if (!points.length) return "<p class=\"muted\">No numeric values to plot.</p>";
  let minX = Math.min(...points.map((point) => point.x));
  let maxX = Math.max(...points.map((point) => point.x));
  let minY = Math.min(...points.map((point) => point.y));
  let maxY = Math.max(...points.map((point) => point.y));
  if (minX === maxX) maxX += 1;
  if (minY === maxY) maxY += 1;
  const padY = (maxY - minY) * 0.08;
  minY -= padY;
  maxY += padY;
  const sx = (value) => margin.left + ((value - minX) / (maxX - minX)) * (width - margin.left - margin.right);
  const sy = (value) => height - margin.bottom - ((value - minY) / (maxY - minY)) * (height - margin.top - margin.bottom);
  const grid = Array.from({ length: 6 }, (_, index) => {
    const ratio = index / 5;
    const y = margin.top + ratio * (height - margin.top - margin.bottom);
    const value = maxY - ratio * (maxY - minY);
    return `<line x1="${margin.left}" x2="${width - margin.right}" y1="${y}" y2="${y}" stroke="#e4e9e5"/><text x="${margin.left - 9}" y="${y + 4}" text-anchor="end" fill="#68736d" font-size="11">${formatNumber(value)}</text>`;
  }).join("");
  const paths = series.map((entry) => {
    const d = entry.points.map((point, index) => `${index ? "L" : "M"}${sx(point.x)},${sy(point.y)}`).join(" ");
    return `<path d="${d}" fill="none" stroke="${entry.color}" stroke-width="2"/><g>${entry.points.map((point) => `<circle cx="${sx(point.x)}" cy="${sy(point.y)}" r="2.5" fill="${entry.color}"/>`).join("")}</g>`;
  }).join("");
  const legend = series.map((entry, index) => `<g transform="translate(${margin.left + index * 145},${height - 16})"><line x2="20" stroke="${entry.color}" stroke-width="3"/><text x="27" y="4" font-size="11" fill="#34413b">${escapeXml(entry.name)}</text></g>`).join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img"><rect width="100%" height="100%" fill="white"/>${grid}<line x1="${margin.left}" x2="${width - margin.right}" y1="${height - margin.bottom}" y2="${height - margin.bottom}" stroke="#7e8983"/>${paths}<text x="${width / 2}" y="${height - 34}" text-anchor="middle" font-size="12">${escapeXml(xLabel)}</text><text transform="translate(18 ${height / 2}) rotate(-90)" text-anchor="middle" font-size="12">${escapeXml(yLabel)}</text>${legend}</svg>`;
}

async function renderAnalysisPlot() {
  if (!state.workbook) return;
  const renderVersion = ++analysisRenderVersion;
  const host = $("#analysisPlot");
  const charts = AnalysisModel.buildCharts(state.workbook, state.analysisSelection);
  const columnCount = state.analysisSelection.items.length;
  host.replaceChildren();
  host.style.gridTemplateColumns = columnCount ? `repeat(${columnCount}, max-content)` : "";
  updateAnalysisStatus();
  if (!state.analysisSelection.items.length || !state.analysisSelection.samples.length) {
    const message = document.createElement("p");
    message.className = "muted plot-empty";
    message.textContent = "Select at least one item and one sample.";
    host.append(message);
    return;
  }

  const plotHosts = charts.map(({ item, sample }) => {
    const card = document.createElement("article");
    card.className = "chart-card";
    card.dataset.item = item;
    card.dataset.sample = sample;
    card.setAttribute("aria-label", `${item}, sample ${sample}`);
    const chartHost = document.createElement("div");
    chartHost.className = "analysis-chart-host muted";
    chartHost.textContent = "Rendering with matplotlib...";
    card.append(chartHost);
    host.append(card);
    return chartHost;
  });

  const plots = charts.map(({ item, sample }) => ({
    series: numericSeries(item, [sample], state.analysisSelection.samples),
    x_label: "Time",
    y_label: item,
    config: {
      ...state.analysisConfig,
      title: `${item} | Sample ${sampleDisplayName(sample)}`,
      xLabel: "Time",
      yLabel: item,
      showTitle: true,
      showXLabel: true,
      showYLabel: true,
      showLegend: false,
      showGrid: true,
      includeLegendPreview: false,
      includePngPreview: false,
      fillRegions: AnalysisModel.calculationRegions(
        state.workbook,
        sample,
        analysisSettings(),
      ),
    },
  }));

  try {
    // Show completed plots without waiting for the entire sample/item matrix.
    for (let offset = 0; offset < plots.length; offset += 4) {
      if (renderVersion !== analysisRenderVersion) return;
      const result = await window.growthAnalyzer.runAnalysis({
        command: "render_timecourses",
        plots: plots.slice(offset, offset + 4),
      });
      if (renderVersion !== analysisRenderVersion) return;
      result.figures.forEach((figure, batchIndex) => {
        const index = offset + batchIndex;
        const chartHost = plotHosts[index];
        const { item, sample } = charts[index];
        chartHost.replaceChildren(createFigureImage(
          figure,
          `${item}, sample ${sample}, time-course plot rendered by matplotlib`,
        ));
        chartHost.classList.remove("muted");
      });
    }
  } catch (error) {
    if (renderVersion !== analysisRenderVersion) return;
    plotHosts.forEach((chartHost) => {
      if (chartHost.classList.contains("muted")) chartHost.textContent = plotFailureText(error);
    });
    toast(error.message || String(error), true);
  }
}

function scheduleAnalysisPlot() {
  clearTimeout(analysisPlotTimer);
  analysisPlotTimer = setTimeout(renderAnalysisPlot, 150);
}

async function renderComparisonPlot() {
  if (!state.workbook) return;
  const renderVersion = ++comparisonRenderVersion;
  const sheets = selectedComparisonSheets();
  const host = $("#comparisonPlot");
  host.replaceChildren();
  state.comparisonFigures = {};
  updateComparisonStatus();
  if (!sheets.length) {
    const message = document.createElement("p");
    message.className = "muted plot-empty";
    message.textContent = "Select at least one sheet.";
    host.append(message);
    return;
  }

  // Avoid starting one frozen Python process per sheet at the same time.
  for (const sheet of sheets) {
    if (renderVersion !== comparisonRenderVersion) return;
    const card = document.createElement("article");
    card.className = "chart-card";
    const title = document.createElement("h3");
    title.textContent = sheet;
    const chartHost = document.createElement("div");
    chartHost.className = "comparison-chart-host muted";
    chartHost.textContent = "Rendering with matplotlib...";
    card.append(title, chartHost);
    host.append(card);
    const { series } = selectedComparisonSeries(sheet);
    const config = comparisonPlotConfig(sheet);
    try {
      const result = await window.growthAnalyzer.runAnalysis({
        command: "render_timecourse",
        series,
        x_label: config.xLabel,
        y_label: config.yLabel,
        config,
      });
      if (renderVersion !== comparisonRenderVersion) return;
      state.comparisonFigures[sheet] = result.figure;
      const image = createFigureImage(
        result.figure,
        `${sheet} comparison plot rendered by matplotlib`,
      );
      chartHost.replaceChildren(image);
      chartHost.classList.remove("muted");
    } catch (error) {
      if (renderVersion !== comparisonRenderVersion) return;
      chartHost.textContent = plotFailureText(error);
      toast(error.message || String(error), true);
    }
  }
}

function scheduleComparisonPlot() {
  clearTimeout(comparisonPlotTimer);
  comparisonPlotTimer = setTimeout(renderComparisonPlot, 150);
}

function selectedComparisonSeries(sheet) {
  const sampleOrder = comparisonAvailableSamples();
  const sheetSamples = new Set(state.workbook.sheets[sheet]?.numericColumns || []);
  const samples = sampleOrder.filter(
    (sample) => sheetSamples.has(sample) && state.comparisonConfig.samples[sample]?.enabled,
  );
  const separator = state.comparisonConfig.separator || ".";
  const series = numericSeries(sheet, samples, sampleOrder).map((entry) => ({
    ...entry,
    color: state.comparisonConfig.samples[entry.name].color,
    group: separator && entry.name.includes(separator)
      ? entry.name.split(separator)[0].trim()
      : entry.name,
  }));
  return { sheet, series };
}

function selectedComparisonLegendSeries(sheets) {
  const seen = new Set();
  return sheets.flatMap((sheet) => selectedComparisonSeries(sheet).series.filter((entry) => {
    if (seen.has(entry.name)) return false;
    seen.add(entry.name);
    return true;
  }));
}

function renderRateControls() {
  if (!state.rate) return;
  state.rateConfig = RateModel.hydrateConfig(state.rate, state.rateConfig);
  hydrateRateGroupStyles();
  syncRateStyleCycleForm();
  const sampleHost = $("#rateSamples");
  sampleHost.replaceChildren();
  state.rate.samples.forEach((sample) => {
    const cfg = state.rateConfig.samples[sample];
    const group = groupName(sample, state.rateConfig.separator || ".");
    const usesGroupColor = state.rateConfig.colorMode === "sample"
      && state.rateConfig.xAxisMode === "group";
    const usesSampleColor = state.rateConfig.colorMode === "sample" && !usesGroupColor;
    const colorConfig = usesGroupColor ? state.rateConfig.groups[group] : cfg;
    const row = document.createElement("div");
    row.className = "rate-row sample-row";
    if (state.rateConfig.colorMode === "item") {
      row.style.gridTemplateColumns = "22px minmax(0, 1fr)";
    }
    const enabled = input("checkbox", cfg.enabled);
    const label = sampleNameField(sample);
    const color = input("color", colorConfig.color);
    color.dataset.colorProfile = usesGroupColor ? "group" : "sample";
    color.dataset.colorKey = usesGroupColor ? group : sample;
    const paletteIndex = paletteIndexSelect(colorConfig.color, (selectedColor) => {
      if (usesGroupColor) setSharedGroupColor(group, selectedColor, true);
      else setSharedSampleColor(sample, selectedColor);
      color.value = selectedColor;
      refreshColorSwatches(usesGroupColor ? "group" : "sample", usesGroupColor ? group : sample, selectedColor);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    enabled.addEventListener("change", () => {
      state.rateConfig.samples[sample].enabled = enabled.checked;
      renderRateControls();
      scheduleRatePlot();
    });
    color.disabled = !usesSampleColor;
    paletteIndex.disabled = !usesSampleColor;
    color.classList.toggle("hidden", state.rateConfig.colorMode === "item");
    paletteIndex.classList.toggle("hidden", state.rateConfig.colorMode === "item");
    if (!usesSampleColor) {
      color.title = usesGroupColor
        ? `This sample uses the ${group} group color from Rate config.`
        : "Sample colors are inactive while bars are colored by rate item.";
      paletteIndex.title = color.title;
    }
    color.addEventListener("input", () => {
      setSharedSampleColor(sample, color.value);
      paletteIndex.value = "custom";
      refreshColorSwatches("sample", sample, color.value);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    row.append(enabled, label, color, paletteIndex);
    sampleHost.append(row);
  });
  renderGroupColorControls();

  const itemHost = $("#rateItems");
  itemHost.replaceChildren();
  state.rate.items.forEach((item) => {
    const cfg = state.rateConfig.items[item];
    const card = document.createElement("div");
    card.className = "rate-item-card comparison-item-card";
    const heading = document.createElement("div");
    heading.className = "config-item-heading";
    const enabled = input("checkbox", cfg.enabled);
    const invert = input("checkbox", cfg.invert);
    invert.title = "Invert sign";
    const enabledControl = document.createElement("label");
    enabledControl.className = "config-item-enabled";
    const itemName = document.createElement("span");
    itemName.className = "comparison-item-heading";
    itemName.textContent = item;
    itemName.title = item;
    enabledControl.append(enabled, itemName);
    const invertControl = document.createElement("label");
    invertControl.className = "config-item-invert";
    const invertText = document.createElement("span");
    invertText.textContent = "Invert sign";
    invertControl.append(invert, invertText);

    const axes = document.createElement("div");
    axes.className = "item-axis-grid comparison-item-axis-grid";
    const appendField = (caption, control, wide = false) => {
      const field = document.createElement("label");
      field.className = `field mini${wide ? " wide" : ""}`;
      const text = document.createElement("span");
      text.textContent = caption;
      field.append(text, control);
      axes.append(field);
    };
    const label = input("text", cfg.label);
    label.title = item;
    const color = input("color", cfg.color);
    const usesItemColor = state.rateConfig.colorMode === "item";
    const paletteIndex = paletteIndexSelect(cfg.color, (selectedColor) => {
      cfg.color = selectedColor;
      color.value = selectedColor;
      scheduleRatePlot();
    });
    enabled.addEventListener("change", () => {
      state.rateConfig.items[item].enabled = enabled.checked;
      renderRateControls();
      scheduleRatePlot();
    });
    invert.addEventListener("change", () => { cfg.invert = invert.checked; scheduleRatePlot(); });
    label.addEventListener("input", () => { cfg.label = label.value; scheduleRatePlot(); });
    color.addEventListener("input", () => { cfg.color = color.value; paletteIndex.value = "custom"; scheduleRatePlot(); });
    color.disabled = !usesItemColor;
    paletteIndex.disabled = !usesItemColor;
    if (!usesItemColor) {
      color.title = "Rate-item colors are inactive while bars are colored by sample or group.";
      paletteIndex.title = color.title;
    }
    appendField("Label", label, true);
    if (usesItemColor) {
      appendField("Color", color);
      appendField("Palette color", paletteIndex);
    }
    const scaleField = document.createElement("label");
    scaleField.className = "field mini wide";
    const scaleCaption = document.createElement("span");
    scaleCaption.textContent = "Y scale";
    const scale = document.createElement("select");
    scale.className = "rate-item-y-scale";
    [["Linear", "linear"], ["Log", "log"]].forEach(([caption, value]) => {
      const option = document.createElement("option");
      option.textContent = caption;
      option.value = value;
      scale.append(option);
    });
    scale.value = cfg.yScale === "log" ? "log" : "linear";
    scale.addEventListener("change", () => { cfg.yScale = scale.value; scheduleRatePlot(); });
    scaleField.append(scaleCaption, scale);
    axes.append(scaleField);
    [
      ["Y label", "yLabel", "text", true],
      ["Y min", "yMin", "number", false],
      ["Y max", "yMax", "number", false],
      ["Y ticks", "yTicks", "text", true],
    ].forEach(([caption, key, type, wide]) => {
      const field = document.createElement("label");
      field.className = `field mini${wide ? " wide" : ""}`;
      const text = document.createElement("span");
      text.textContent = caption;
      const control = input(type, cfg[key]);
      if (type === "number") control.step = "any";
      control.addEventListener("input", () => { cfg[key] = control.value; scheduleRatePlot(); });
      field.append(text, control);
      axes.append(field);
    });
    heading.append(enabledControl, invertControl);
    card.append(heading, axes);
    itemHost.append(card);
  });
}

function renderGroupColorControls() {
  const section = $("#groupColorSection");
  const host = $("#groupColors");
  const grouped = state.rateConfig.xAxisMode === "group";
  const usesGroupColor = state.rateConfig.colorMode === "sample";
  section.classList.toggle("hidden", !grouped);
  host.replaceChildren();
  if (!grouped) return;
  const groups = selectedRateGroups();
  groups.forEach((group) => {
    const row = document.createElement("div");
    row.className = "group-color-row";
    const label = document.createElement("span");
    label.className = "row-label";
    label.textContent = group;
    const color = input("color", state.rateConfig.groups[group].color);
    color.dataset.colorProfile = "group";
    color.dataset.colorKey = group;
    const paletteIndex = paletteIndexSelect(color.value, (selectedColor) => {
      setSharedGroupColor(group, selectedColor, true);
      color.value = selectedColor;
      refreshColorSwatches("group", group, selectedColor);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    color.disabled = !usesGroupColor;
    paletteIndex.disabled = !usesGroupColor;
    if (!usesGroupColor) {
      color.title = "Group colors are inactive while bars are colored by rate item.";
      paletteIndex.title = color.title;
    }
    color.addEventListener("input", () => {
      setSharedGroupColor(group, color.value, true);
      paletteIndex.value = "custom";
      refreshColorSwatches("group", group, color.value);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    const marker = groupMarkerField(group, state.rateConfig.groups[group].marker, (selectedMarker) => {
      setSharedGroupMarker(group, selectedMarker, true);
      refreshGroupMarkerControls(group, selectedMarker);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    const line = groupLineField(group, state.rateConfig.groups[group].lineStyle, (selectedLine) => {
      setSharedGroupLine(group, selectedLine);
      scheduleRatePlot();
      renderComparisonPlot();
    });
    line.title = "Line style of the bar outline";
    row.append(label, color, paletteIndex, marker, line);
    host.append(row);
  });
}

function input(type, value) {
  const element = document.createElement("input");
  element.type = type;
  if (type === "checkbox") element.checked = value !== false;
  else element.value = value;
  return element;
}

function paletteIndexSelect(
  currentColor,
  onSelect,
  preset = state.rateConfig.palettePreset,
  segments = state.rateConfig.paletteSegments,
) {
  const select = document.createElement("select");
  select.className = "palette-index-select";
  const custom = document.createElement("option");
  custom.value = "custom";
  custom.textContent = "Custom";
  select.append(custom);
  const colors = RateModel.paletteColors(preset, segments);
  colors.forEach((color, index) => {
    const option = document.createElement("option");
    option.value = String(index + 1);
    option.textContent = `${index + 1}: ${color}`;
    option.selected = color.toLowerCase() === String(currentColor).toLowerCase();
    select.append(option);
  });
  if (![...colors].some((color) => color.toLowerCase() === String(currentColor).toLowerCase())) {
    select.value = "custom";
  }
  select.addEventListener("change", () => {
    if (select.value !== "custom") {
      onSelect(RateModel.paletteColor(preset, select.value, segments));
    }
  });
  return select;
}

function groupMarkerField(group, currentMarker, onSelect) {
  const field = document.createElement("label");
  field.className = "group-marker-field";
  const caption = document.createElement("span");
  caption.textContent = "Marker";
  const select = document.createElement("select");
  select.className = "group-marker-select";
  select.dataset.markerGroup = group;
  RateModel.groupMarkers.forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `${label} (${value})`;
    select.append(option);
  });
  select.value = RateModel.normalizeMarker(currentMarker);
  select.addEventListener("change", () => onSelect(select.value));
  field.append(caption, select);
  return field;
}

function groupLineField(group, currentLine, onSelect) {
  const field = document.createElement("label");
  field.className = "group-line-field";
  const caption = document.createElement("span");
  caption.textContent = "Line";
  const select = document.createElement("select");
  select.className = "group-line-select";
  select.dataset.lineGroup = group;
  ComparisonModel.lineStyles.forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `${label} (${value})`;
    select.append(option);
  });
  select.value = ComparisonModel.normalizeLineStyle(currentLine);
  select.addEventListener("change", () => onSelect(select.value));
  field.append(caption, select);
  return field;
}

function syncAnalysisConfigForm() {
  const config = state.analysisConfig;
  $("#analysisWidthMm").value = config.widthMm;
  $("#analysisHeightMm").value = config.heightMm;
  $("#analysisFontSize").value = config.fontSize;
  $("#analysisLineWidth").value = config.lineWidth;
  $("#analysisMarkerSize").value = config.markerSize;
  $("#analysisFillCalculatedArea").checked = config.fillCalculatedArea;
  $("#analysisEnlargeFilledArea").checked = config.enlargeFilledArea;
  $("#analysisFillColor").value = config.fillColor;
  $("#analysisFillAlpha").value = config.fillAlpha;
}

function bindAnalysisConfig(selector, key, property = "value") {
  $(selector).addEventListener(property === "checked" ? "change" : "input", () => {
    state.analysisConfig[key] = $(selector)[property];
    scheduleAnalysisPlot();
  });
}

function syncRateConfigForm() {
  const config = state.rateConfig;
  $("#plotMode").value = config.plotMode;
  $("#xAxisMode").value = config.xAxisMode;
  $("#separator").value = config.separator;
  $("#palettePreset").value = config.palettePreset;
  config.paletteSegments = RateModel.normalizePaletteSegments(config.paletteSegments);
  $("#paletteSegments").value = config.paletteSegments;
  $("#paletteSegmentsField").classList.toggle(
    "hidden",
    !RateModel.isContinuousPalette(config.palettePreset),
  );
  $("#colorMode").value = config.colorMode;
  $("#showError").checked = config.showError;
  $("#errorType").value = config.errorType;
  $("#showSwarm").checked = config.showSwarm;
  $("#swarmJitter").value = config.swarmJitter;
  $("#swarmMarkerSize").value = config.swarmMarkerSize;
  $("#rateMarkerEdgeColor").value = config.markerEdgeColor;
  $("#rateMarkerEdgeWidth").value = config.markerEdgeWidth;
  $("#rateLineWidth").value = config.lineWidth;
  $("#showValues").checked = config.showValues;
  $("#showTitle").checked = config.showTitle;
  $("#showXLabel").checked = config.showXLabel;
  $("#showYLabel").checked = config.showYLabel;
  $("#showXTickLabels").checked = config.showXTickLabels;
  $("#showYTickLabels").checked = config.showYTickLabels;
  $("#rateShowLegend").checked = config.showLegend;
  $("#rateXTickLabelAngle").value = config.xTickLabelAngle;
  $("#xLabel").value = config.xLabel;
  $("#yLabel").value = config.yLabel;
  $("#rateYScale").value = config.yScale;
  $("#rateYMin").value = config.yMin;
  $("#rateYMax").value = config.yMax;
  $("#rateYTicks").value = config.yTicks;
  $("#rateTitle").value = config.title;
  $("#rateSizePreset").value = config.sizePreset;
  $("#plotWidthMm").value = config.plotWidthMm;
  $("#plotHeightMm").value = config.plotHeightMm;
  $("#rateFontSize").value = config.fontSize;
  $("#showGrid").checked = config.showGrid;
  $("#rateExportLayout").value = config.exportLayout;
  $("#rateExportRows").value = config.exportRows;
  $("#rateExportColumns").value = config.exportColumns;
  $("#rateExportFormat").value = config.exportFormat;
  $("#rateExportDpi").value = config.exportDpi;
  $("#rateTransparentBackground").checked = config.transparentBackground;
  syncRateExportLayoutControls();
  syncRateStyleCycleForm();
}

function syncRateExportLayoutControls() {
  const disabled = $("#rateExportLayout").value === "individual"
    || state.rateConfig.plotMode === "Combined";
  $("#rateExportRows").disabled = disabled;
  $("#rateExportColumns").disabled = disabled;
}

function comparisonSheetSettings(sheet) {
  const config = state.comparisonConfig;
  const settings = {
    title: config.title || "",
    xLabel: config.xLabel || "Time",
    yLabel: config.yLabel || "",
    yScale: config.yScale === "log" ? "log" : "linear",
    xMin: config.xMin ?? "",
    xMax: config.xMax ?? "",
    yMin: config.yMin ?? "",
    yMax: config.yMax ?? "",
    xTicks: config.xTicks ?? "",
    yTicks: config.yTicks ?? "",
    xTickInterval: config.xTickInterval ?? "",
    yTickInterval: config.yTickInterval ?? "",
    ...(config.sheetConfigs?.[sheet] || {}),
  };
  settings.yScale = settings.yScale === "log" ? "log" : "linear";
  return settings;
}

function comparisonPlotConfig(sheet) {
  const settings = comparisonSheetSettings(sheet);
  return {
    ...state.comparisonConfig,
    ...settings,
    title: settings.title || sheet,
    yLabel: settings.yLabel || sheet,
  };
}

function comparisonItemField(sheet, overrides, inherited, caption, key, type = "text", wide = false) {
  const field = document.createElement("label");
  field.className = `field mini${wide ? " wide" : ""}`;
  const text = document.createElement("span");
  text.textContent = caption;
  let control;
  if (type === "select") {
    control = document.createElement("select");
    const commonOption = document.createElement("option");
    commonOption.textContent = `Common (${inherited[key] === "log" ? "Log" : "Linear"})`;
    commonOption.value = "";
    control.append(commonOption);
    [["Linear", "linear"], ["Log", "log"]].forEach(([label, value]) => {
      const option = document.createElement("option");
      option.textContent = label;
      option.value = value;
      control.append(option);
    });
  } else {
    control = input(type, overrides[key] ?? "");
    if (type === "number") control.step = "any";
    const inheritedValue = inherited[key] ?? "";
    control.placeholder = key === "title"
      ? `Default: ${sheet}`
      : `Common: ${inheritedValue === "" ? "auto" : inheritedValue}`;
  }
  control.dataset.key = key;
  control.value = overrides[key] ?? "";
  control.addEventListener(type === "select" ? "change" : "input", () => {
    state.comparisonConfig.sheetConfigs ||= {};
    const next = { ...(state.comparisonConfig.sheetConfigs[sheet] || {}) };
    if (control.value === "") delete next[key];
    else next[key] = control.value;
    if (Object.keys(next).length) state.comparisonConfig.sheetConfigs[sheet] = next;
    else delete state.comparisonConfig.sheetConfigs[sheet];
    scheduleComparisonPlot();
  });
  field.append(text, control);
  return field;
}

function renderComparisonItemControls() {
  const host = $("#comparisonItems");
  host.replaceChildren();
  selectedComparisonSheets().forEach((sheet) => {
    const overrides = state.comparisonConfig.sheetConfigs?.[sheet] || {};
    const inherited = {
      title: state.comparisonConfig.title || sheet,
      xLabel: state.comparisonConfig.xLabel || "Time",
      yLabel: state.comparisonConfig.yLabel || sheet,
      yScale: state.comparisonConfig.yScale === "log" ? "log" : "linear",
      xMin: state.comparisonConfig.xMin ?? "",
      xMax: state.comparisonConfig.xMax ?? "",
      yMin: state.comparisonConfig.yMin ?? "",
      yMax: state.comparisonConfig.yMax ?? "",
      xTicks: state.comparisonConfig.xTicks ?? "",
      yTicks: state.comparisonConfig.yTicks ?? "",
      xTickInterval: state.comparisonConfig.xTickInterval ?? "",
      yTickInterval: state.comparisonConfig.yTickInterval ?? "",
    };
    const card = document.createElement("div");
    card.className = "rate-item-card comparison-item-card";
    card.dataset.sheet = sheet;
    const heading = document.createElement("div");
    heading.className = "comparison-item-heading";
    heading.textContent = sheet;
    heading.title = sheet;
    const axes = document.createElement("div");
    axes.className = "item-axis-grid comparison-item-axis-grid";
    [
      ["Title", "title", "text", true],
      ["X label", "xLabel", "text"],
      ["Y label", "yLabel", "text"],
      ["Y scale", "yScale", "select", true],
      ["X min", "xMin", "number"],
      ["X max", "xMax", "number"],
      ["Y min", "yMin", "number"],
      ["Y max", "yMax", "number"],
      ["X ticks", "xTicks", "text"],
      ["Y ticks", "yTicks", "text"],
      ["X tick interval", "xTickInterval", "number"],
      ["Y tick interval", "yTickInterval", "number"],
    ].forEach(([caption, key, type, wide]) => {
      axes.append(comparisonItemField(sheet, overrides, inherited, caption, key, type, wide));
    });
    card.append(heading, axes);
    host.append(card);
  });
}

function syncStyleCycleForm(prefix, config) {
  ComparisonModel.normalizeCycles(config);
  Object.entries(ComparisonModel.cycles).forEach(([style, { name, key, repeatKey }]) => {
    const control = $(`#${prefix}${name}CycleInterval`);
    control.max = config[repeatKey] ? Number.MAX_SAFE_INTEGER : ComparisonModel.cycleOptions(config, style).length;
    control.value = config[key];
    $(`#${prefix}${name}RepeatEach`).checked = config[repeatKey];
  });
}

function syncComparisonStyleCycleForm() {
  syncStyleCycleForm("comparison", state.comparisonConfig);
}

function syncRateStyleCycleForm() {
  syncStyleCycleForm("rate", state.rateConfig);
  $("#rateColorCycleInterval").disabled = state.rateConfig.colorMode !== "sample";
  $("#rateColorRepeatEach").disabled = state.rateConfig.colorMode !== "sample";
}

function syncComparisonConfigForm() {
  const config = state.comparisonConfig;
  $("#comparisonMode").value = config.mode;
  $("#comparisonSeparator").value = config.separator;
  $("#comparisonPalette").value = config.palettePreset;
  config.paletteSegments = RateModel.normalizePaletteSegments(config.paletteSegments);
  $("#comparisonPaletteSegments").value = config.paletteSegments;
  $("#comparisonPaletteSegmentsField").classList.toggle(
    "hidden",
    !RateModel.isContinuousPalette(config.palettePreset),
  );
  $("#comparisonShowError").checked = config.showError;
  $("#comparisonErrorType").value = config.errorType;
  $("#comparisonShowTitle").checked = config.showTitle;
  $("#comparisonShowXLabel").checked = config.showXLabel;
  $("#comparisonShowYLabel").checked = config.showYLabel;
  $("#comparisonShowXTickLabels").checked = config.showXTickLabels;
  $("#comparisonShowYTickLabels").checked = config.showYTickLabels;
  $("#comparisonShowLegend").checked = config.showLegend;
  config.legendRows = ComparisonModel.normalizeLegendDimension(config.legendRows);
  config.legendColumns = ComparisonModel.normalizeLegendDimension(config.legendColumns);
  $("#comparisonLegendRows").value = config.legendRows;
  $("#comparisonLegendColumns").value = config.legendColumns;
  config.legendVertical = config.legendVertical === true;
  $("#comparisonLegendVertical").checked = config.legendVertical;
  $("#comparisonShowGrid").checked = config.showGrid;
  $("#comparisonXLabel").value = config.xLabel;
  $("#comparisonYLabel").value = config.yLabel;
  $("#comparisonYScale").value = config.yScale;
  $("#comparisonXMin").value = config.xMin;
  $("#comparisonXMax").value = config.xMax;
  $("#comparisonYMin").value = config.yMin;
  $("#comparisonYMax").value = config.yMax;
  $("#comparisonXTicks").value = config.xTicks;
  $("#comparisonYTicks").value = config.yTicks;
  $("#comparisonXTickInterval").value = config.xTickInterval;
  $("#comparisonYTickInterval").value = config.yTickInterval;
  $("#comparisonSizePreset").value = config.sizePreset;
  $("#comparisonWidthMm").value = config.widthMm;
  $("#comparisonHeightMm").value = config.heightMm;
  $("#comparisonFontSize").value = config.fontSize;
  $("#comparisonLineWidth").value = config.lineWidth;
  $("#comparisonMarkerSize").value = config.markerSize;
  $("#comparisonMarkerEdgeColor").value = config.markerEdgeColor;
  $("#comparisonMarkerEdgeWidth").value = config.markerEdgeWidth;
  syncComparisonStyleCycleForm();
  $("#comparisonExportFormat").value = config.exportFormat;
  $("#comparisonExportDpi").value = config.exportDpi;
  $("#comparisonTransparentBackground").checked = config.transparentBackground;
  renderComparisonItemControls();
}

function applyLoadedComparisonConfig(loaded) {
  state.comparisonConfig = { ...defaultComparisonConfig(), ...loaded };
  state.rateConfig.palettePreset = state.comparisonConfig.palettePreset;
  state.rateConfig.paletteSegments = state.comparisonConfig.paletteSegments;
  importSampleLabels(loaded?.samples);
  Object.entries(loaded?.groups || {}).forEach(([group, config]) => {
    if (config.color != null) setSharedGroupColor(group, config.color);
    if (config.marker != null) setSharedGroupMarker(group, config.marker);
  });
  state.comparisonConfig.sheetConfigs = { ...(loaded?.sheetConfigs || {}) };
  state.comparisonConfig.sheets = AnalysisModel.hydrateItems(
    state.workbook,
    Array.isArray(loaded?.sheets) ? loaded.sheets : null,
  );
  renderComparisonSheetControls();
  populateComparisonSamples();
  syncComparisonConfigForm();
  renderAnalysisControls();
  renderRateControls();
  syncRateConfigForm();
  scheduleAnalysisPlot();
  scheduleRatePlot();
  renderComparisonPlot();
}

function syncQualityConfigForm() {
  $("#r2WarningThreshold").value = state.qualityConfig.r2Threshold;
}

function withoutPlotSelection(raw) {
  return ConfigModel.withoutPlotSelection(raw);
}

function configurationPayload({ rememberPlotSelection = true } = {}) {
  const payload = {
    version: 1,
    analysis: analysisSettings(),
    analysis_plot: state.analysisConfig,
    timecourse: state.analysisSelection,
    comparison: state.comparisonConfig,
    rate_tab: state.rateConfig,
    custom_data: state.customData,
    tukey: state.tukeyConfig,
    quality: state.qualityConfig,
  };
  return rememberPlotSelection ? payload : withoutPlotSelection(payload);
}

function applyConfiguration(raw, { startup = false } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Configuration JSON must contain one object.");
  }
  const loaded = startup ? withoutPlotSelection(raw) : raw;
  if (Object.hasOwn(loaded, "custom_data")) {
    const custom = CustomDataModel.normalize(loaded.custom_data);
    const merged = state.calculatedRate ? CustomDataModel.merge(state.calculatedRate, custom) : null;
    state.customData = custom;
    if (merged) state.rate = merged;
    clearTukeyResults();
  }
  if (loaded.analysis) {
    state.calculationConfig = { ...defaultCalculationConfig(), ...loaded.analysis };
    state.calculationConfig.custom_time_ranges = normalizedCustomTimeRanges(
      loaded.analysis.custom_time_ranges,
    );
  }
  if (loaded.analysis_plot) {
    state.analysisConfig = { ...defaultAnalysisConfig(), ...loaded.analysis_plot };
  }
  if (loaded.timecourse) {
    state.analysisSelection = {
      items: [...(loaded.timecourse.items || [])],
      samples: [...(loaded.timecourse.samples || [])],
    };
  }
  if (loaded.comparison) {
    state.comparisonConfig = { ...defaultComparisonConfig(), ...loaded.comparison };
    state.comparisonConfig.sheetConfigs = { ...(loaded.comparison.sheetConfigs || {}) };
    state.comparisonConfig.samples = { ...(loaded.comparison.samples || {}) };
    state.comparisonConfig.groups = { ...(loaded.comparison.groups || {}) };
    state.comparisonConfig.sheets = [...(loaded.comparison.sheets || [])];
  }
  const rateConfig = loaded.rate_tab || (loaded.plotMode ? loaded : null);
  if (rateConfig) state.rateConfig = RateModel.hydrateConfig(state.rate, rateConfig);
  importSampleLabels(rateConfig?.samples || loaded.comparison?.samples);
  if (loaded.tukey) state.tukeyConfig = { ...defaultTukeyConfig(), ...loaded.tukey };
  if (loaded.quality) {
    const threshold = Number(loaded.quality.r2Threshold);
    state.qualityConfig = {
      r2Threshold: Number.isFinite(threshold)
        ? Math.min(1, Math.max(0, threshold))
        : defaultQualityConfig().r2Threshold,
    };
  }
  if (startup) startupDefaults = cloneJson(loaded);

  syncCalculationConfigForm();
  syncAnalysisConfigForm();
  syncRateConfigForm();
  syncComparisonConfigForm();
  syncTukeyConfigForm();
  syncQualityConfigForm();

  if (!state.workbook) return;
  state.analysisSelection = AnalysisModel.hydrateSelection(
    state.workbook,
    state.analysisSelection,
  );
  state.analysisSelection.samples = AnalysisModel.availableSamples(state.workbook);
  state.comparisonConfig.sheets = AnalysisModel.hydrateItems(
    state.workbook,
    state.comparisonConfig.sheets,
  );
  state.rateConfig = RateModel.hydrateConfig(state.rate, state.rateConfig);
  populateWorkbookControls();
  renderAll();
}

function renderLegacyRatePlot() {
  if (!state.rate) return;
  const charts = RateModel.buildCharts(state.rate, state.rateConfig);
  const host = $("#ratePlot");
  host.replaceChildren();
  charts.forEach((chart) => {
    const card = document.createElement("article");
    card.className = "chart-card";
    const title = document.createElement("h3");
    title.textContent = state.rateConfig.title || chart.title;
    card.append(title, horizontalRateSvg(chart, state.rateConfig));
    host.append(card);
  });
  const selectedSamples = state.rate.samples.filter((sample) => state.rateConfig.samples[sample].enabled).length;
  $("#rateSummary").textContent = `${selectedSamples} samples · ${charts.length} plot${charts.length === 1 ? "" : "s"}`;
}

function horizontalRateSvg(chart, config) {
  const width = 860;
  const rowHeight = Math.max(22, Number(config.barHeight) || 24);
  const seriesCount = Math.max(chart.series.length, 1);
  const categoryHeight = rowHeight * seriesCount + 14;
  const margin = { left: 190, right: 42, top: 24, bottom: 62 };
  const height = Math.max(180, margin.top + margin.bottom + chart.categories.length * categoryHeight + (seriesCount > 1 ? 26 : 0));
  const all = chart.series.flatMap((series) => series.points).filter((point) => Number.isFinite(point.value));
  let min = Math.min(0, ...all.map((point) => point.value - (config.showError && point.error ? point.error : 0)));
  let max = Math.max(0, ...all.map((point) => point.value + (config.showError && point.error ? point.error : 0)));
  if (min === max) max = min + 1;
  const padding = (max - min) * 0.08;
  min -= padding;
  max += padding;
  const scale = (value) => margin.left + ((value - min) / (max - min)) * (width - margin.left - margin.right);
  const svg = document.createElementNS(svgNs, "svg");
  svg.classList.add("rate-chart-svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  appendSvg(svg, "rect", { width: "100%", height: "100%", fill: "white" });

  for (let index = 0; index <= 5; index += 1) {
    const value = min + (index / 5) * (max - min);
    const x = scale(value);
    appendSvg(svg, "line", { x1: x, x2: x, y1: margin.top, y2: height - margin.bottom, stroke: "#e3e8e4" });
    appendText(svg, formatNumber(value), x, height - margin.bottom + 19, { anchor: "middle", fill: "#66716c", size: 11 });
  }
  appendSvg(svg, "line", { x1: scale(0), x2: scale(0), y1: margin.top, y2: height - margin.bottom, stroke: "#7c8881", "stroke-width": 1.2 });

  chart.categories.forEach((category, categoryIndex) => {
    const groupTop = margin.top + categoryIndex * categoryHeight;
    const center = groupTop + (seriesCount * rowHeight) / 2;
    appendText(svg, category, margin.left - 12, center + 4, { anchor: "end", fill: "#26332d", size: 12 });
    chart.series.forEach((series, seriesIndex) => {
      const point = series.points[categoryIndex];
      if (!Number.isFinite(point.value)) return;
      const y = groupTop + seriesIndex * rowHeight + 3;
      const zero = scale(0);
      const valueX = scale(point.value);
      appendSvg(svg, "rect", {
        x: Math.min(zero, valueX), y, width: Math.max(Math.abs(valueX - zero), 1),
        height: rowHeight - 6, rx: 2, fill: point.color,
      });
      if (config.showError && Number.isFinite(point.error)) {
        const low = scale(point.value - point.error);
        const high = scale(point.value + point.error);
        const midY = y + (rowHeight - 6) / 2;
        appendSvg(svg, "line", { x1: low, x2: high, y1: midY, y2: midY, stroke: "#1d2823", "stroke-width": 1.2 });
        appendSvg(svg, "line", { x1: low, x2: low, y1: midY - 4, y2: midY + 4, stroke: "#1d2823" });
        appendSvg(svg, "line", { x1: high, x2: high, y1: midY - 4, y2: midY + 4, stroke: "#1d2823" });
      }
      if (config.showValues) {
        appendText(svg, formatNumber(point.value), valueX + (point.value >= 0 ? 6 : -6), y + rowHeight / 2 + 3, {
          anchor: point.value >= 0 ? "start" : "end", fill: "#26332d", size: 10,
        });
      }
    });
  });
  appendText(svg, config.xLabel || "Rate", (margin.left + width - margin.right) / 2, height - 15, { anchor: "middle", fill: "#26332d", size: 12 });
  const yTitle = appendText(svg, config.yLabel || "Sample name", 18, height / 2, { anchor: "middle", fill: "#26332d", size: 12 });
  yTitle.setAttribute("transform", `rotate(-90 18 ${height / 2})`);
  if (seriesCount > 1) {
    chart.series.forEach((series, index) => {
      const x = margin.left + index * 170;
      appendSvg(svg, "rect", { x, y: height - 40, width: 12, height: 12, rx: 2, fill: series.color });
      appendText(svg, series.label, x + 18, height - 30, { anchor: "start", fill: "#34413b", size: 10 });
    });
  }
  return svg;
}

function appendSvg(parent, tag, attrs) {
  const element = document.createElementNS(svgNs, tag);
  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, String(value)));
  parent.append(element);
  return element;
}

function appendText(parent, text, x, y, options = {}) {
  const element = appendSvg(parent, "text", {
    x, y, "text-anchor": options.anchor || "start", fill: options.fill || "currentColor",
    "font-size": options.size || 12, "font-family": "Noto Sans JP, sans-serif",
  });
  element.textContent = text;
  return element;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "";
  const magnitude = Math.abs(value);
  if ((magnitude > 0 && magnitude < 0.001) || magnitude >= 10000) return value.toExponential(2);
  return Number(value.toPrecision(4)).toString();
}

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, (character) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", "\"": "&quot;", "'": "&apos;",
  }[character]));
}

function combinedSvg() {
  const svgs = $$(".rate-chart-svg");
  if (!svgs.length) return null;
  const width = Math.max(...svgs.map((svg) => Number(svg.getAttribute("width"))));
  const heights = svgs.map((svg) => Number(svg.getAttribute("height")));
  const gap = 18;
  const totalHeight = heights.reduce((sum, value) => sum + value, 0) + gap * (svgs.length - 1);
  let offset = 0;
  const groups = svgs.map((svg, index) => {
    const inner = svg.innerHTML;
    const group = `<g transform="translate(0 ${offset})">${inner}</g>`;
    offset += heights[index] + gap;
    return group;
  }).join("");
  return `<svg xmlns="${svgNs}" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}"><rect width="100%" height="100%" fill="white"/>${groups}</svg>`;
}

async function exportLegacyFigure(format) {
  const svg = combinedSvg();
  if (!svg) return;
  try {
    let data = svg;
    if (format === "png") data = await svgToPng(svg);
    const path = await window.growthAnalyzer.saveFigure({ format, data });
    if (path) toast(`Saved ${path}`);
  } catch (error) {
    toast(error.message || String(error), true);
  }
}

function svgToPng(svg) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.width * 2;
      canvas.height = image.height * 2;
      const context = canvas.getContext("2d");
      context.scale(2, 2);
      context.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = reject;
    image.src = url;
  });
}

function renderRateTable() {
  const rate = state.calculatedRate;
  if (!rate) return;
  const table = $("#rateTable");
  table.replaceChildren();
  const head = document.createElement("thead");
  const groupRow = document.createElement("tr");
  const detailRow = document.createElement("tr");
  const sampleHeading = document.createElement("th");
  sampleHeading.textContent = "Sample";
  sampleHeading.rowSpan = 2;
  groupRow.append(sampleHeading);
  const fitColumns = [
    ["Rate", "Per-hour rate used in plots and statistics"],
    ["Fit slope", "Raw fitted slope in the selected input time unit"],
    ["Intercept", "Intercept of the fitted linear model"],
    ["R²", "Coefficient of determination"],
    ["Slope SE", "Standard error of the per-hour rate estimate"],
    ["n", "Number of points used for fitting"],
    ["Fit time", "Minimum–maximum Time values used for fitting"],
  ];
  rate.items.forEach((item) => {
    const th = document.createElement("th");
    th.textContent = item;
    th.colSpan = fitColumns.length;
    th.className = "metric-heading";
    groupRow.append(th);
    fitColumns.forEach(([label, description], index) => {
      const detailHeading = document.createElement("th");
      detailHeading.textContent = label;
      detailHeading.title = description;
      if (index === 0) detailHeading.className = "metric-start";
      detailRow.append(detailHeading);
    });
  });
  head.append(groupRow, detailRow);
  const body = document.createElement("tbody");
  const r2Threshold = Number(state.qualityConfig.r2Threshold);
  rate.samples.forEach((sample) => {
    const row = document.createElement("tr");
    const lowR2Items = rate.items.filter((item) => {
      const r2 = rate.details?.[sample]?.[item]?.r2;
      return Number.isFinite(r2) && r2 <= r2Threshold;
    });
    if (lowR2Items.length) {
      row.classList.add("low-r2-row");
      row.title = `R² ≤ ${formatNumber(r2Threshold)}: ${lowR2Items.join(", ")}`;
    }
    const sampleCell = document.createElement("td");
    sampleCell.textContent = sample;
    row.append(sampleCell);
    rate.items.forEach((item) => {
      const detail = rate.details?.[sample]?.[item];
      const value = rate.values?.[sample]?.[item];
      const lowR2 = Number.isFinite(detail?.r2) && detail.r2 <= r2Threshold;
      const issue = detail?.status === "insufficient_points"
        ? "Insufficient points"
        : (detail?.status === "fit_failed" ? "Fit failed" : "");
      const displayNumber = (number) => (Number.isFinite(number) ? formatNumber(number) : "—");
      const timeRange = Number.isFinite(detail?.time_min) || Number.isFinite(detail?.time_max)
        ? `${displayNumber(detail?.time_min)}–${displayNumber(detail?.time_max)}`
        : "—";
      const values = [
        Number.isFinite(value) ? formatNumber(value) : (issue || "Not fitted"),
        displayNumber(detail?.slope),
        displayNumber(detail?.intercept),
        displayNumber(detail?.r2),
        displayNumber(detail?.se),
        Number.isFinite(detail?.points) ? String(detail.points) : "—",
        timeRange,
      ];
      values.forEach((text, index) => {
        const cell = document.createElement("td");
        cell.textContent = text;
        if (index === 0) cell.classList.add("metric-start");
        if (index === 3 && lowR2) cell.classList.add("low-r2-cell");
        if (issue) {
          cell.classList.add("fit-unavailable");
          cell.title = issue === "Insufficient points"
            ? "At least two valid points with distinct X values are required."
            : "The linear fit could not be calculated for the selected range.";
        }
        row.append(cell);
      });
    });
    body.append(row);
  });
  table.append(head, body);
}

let ratePlotTimer = null;
let ratePlotRequest = 0;

function scheduleRatePlot() {
  clearTimeout(ratePlotTimer);
  ratePlotRequest += 1;
  state.rateFigure = null;
  ratePlotTimer = setTimeout(renderRatePlot, 100);
}

function currentRatePlotConfig() {
  hydrateRateGroupStyles();
  const host = $("#ratePlot");
  return {
    ...state.rateConfig,
    containerWidthPx: Math.max(host.clientWidth, 360),
  };
}

function rateExportGridCount(value, label) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label} must be a positive integer or left blank for Auto.`);
  }
  return parsed;
}

function rateFigureExportPlotConfig() {
  const rows = rateExportGridCount(state.rateConfig.exportRows, "Grid rows");
  const columns = rateExportGridCount(state.rateConfig.exportColumns, "Grid columns");
  const selectedItems = state.rate.items.filter(
    (item) => state.rateConfig.items[item].enabled,
  );
  if (
    state.rateConfig.plotMode === "Separate"
    && rows !== null
    && columns !== null
    && rows * columns < selectedItems.length
  ) {
    throw new Error("Grid rows × columns must fit every selected Rate plot.");
  }
  return {
    ...currentRatePlotConfig(),
    layoutRows: rows,
    layoutColumns: columns,
  };
}

function singleRateItemPlotConfig(item) {
  const plot = currentRatePlotConfig();
  return {
    ...plot,
    plotMode: "Separate",
    layoutRows: 1,
    layoutColumns: 1,
    items: Object.fromEntries(
      Object.entries(plot.items).map(([key, config]) => [
        key,
        { ...config, enabled: key === item },
      ]),
    ),
  };
}

async function renderRatePlot() {
  if (!state.rate) return;
  const requestId = ++ratePlotRequest;
  const host = $("#ratePlot");
  host.textContent = "Rendering with matplotlib...";
  host.classList.add("muted");
  try {
    const result = await window.growthAnalyzer.runAnalysis({
      command: "render_rate",
      rate: state.rate,
      plot: currentRatePlotConfig(),
    });
    if (requestId !== ratePlotRequest) return;
    state.rateFigure = result.figure;
    const image = createFigureImage(
      result.figure,
      "Rate and custom data plot rendered by matplotlib",
    );
    host.replaceChildren(image);
    host.classList.remove("muted");
    const selectedSamples = state.rate.samples.filter(
      (sample) => state.rateConfig.samples[sample].enabled
    ).length;
    const selectedItems = state.rate.items.filter(
      (item) => state.rateConfig.items[item].enabled
    ).length;
    $("#rateSummary").textContent = `${selectedSamples} samples | ${selectedItems} items | matplotlib`;
  } catch (error) {
    if (requestId !== ratePlotRequest) return;
    host.textContent = plotFailureText(error);
    toast(error.message || String(error), true);
  }
}

function bindRateConfig(selector, key, property = "value") {
  $(selector).addEventListener(property === "checked" ? "change" : "input", () => {
    state.rateConfig[key] = $(selector)[property];
    if (key === "xAxisMode" || key === "separator" || key === "colorMode") renderRateControls();
    if (key === "plotMode") syncRateExportLayoutControls();
    scheduleRatePlot();
  });
}

function bindComparisonConfig(selector, key, property = "value") {
  $(selector).addEventListener(property === "checked" ? "change" : "input", () => {
    state.comparisonConfig[key] = $(selector)[property];
    if (key === "mode" || key === "separator") populateComparisonSamples();
    if ([
      "xLabel", "yLabel", "yScale", "xMin", "xMax", "yMin", "yMax",
      "xTicks", "yTicks", "xTickInterval", "yTickInterval",
    ].includes(key)) renderComparisonItemControls();
    scheduleComparisonPlot();
  });
}

function bindRateStyleCycle(style) {
  const { name, key, repeatKey } = ComparisonModel.cycles[style];
  const control = $(`#rate${name}CycleInterval`);
  const repeat = $(`#rate${name}RepeatEach`);
  const apply = () => {
    if (!control.value || !control.checkValidity()) {
      control.reportValidity();
      control.value = state.rateConfig[key];
      return;
    }
    hydrateRateGroupStyles();
    ComparisonModel.applyStyleCycle(state.rateConfig, selectedRateGroups(), style, control.value);
    renderRateControls();
    scheduleRatePlot();
  };
  control.addEventListener("change", apply);
  repeat.addEventListener("change", () => {
    state.rateConfig[repeatKey] = repeat.checked;
    const count = ComparisonModel.cycleOptions(state.rateConfig, style).length;
    const interval = Number(control.value);
    if (Number.isSafeInteger(interval) && interval >= 1) {
      state.rateConfig[key] = repeat.checked ? interval : Math.min(interval, count);
    }
    syncRateStyleCycleForm();
    apply();
  });
}

function bindComparisonStyleCycle(style) {
  const { name, key, repeatKey } = ComparisonModel.cycles[style];
  const control = $(`#comparison${name}CycleInterval`);
  const repeat = $(`#comparison${name}RepeatEach`);
  const apply = () => {
    if (!control.value || !control.checkValidity()) {
      control.reportValidity();
      control.value = state.comparisonConfig[key];
      return;
    }
    const samples = comparisonAvailableSamples();
    hydrateComparisonConfig(samples);
    const groups = selectedComparisonGroups();
    ComparisonModel.applyStyleCycle(state.comparisonConfig, groups, style, control.value);
    control.value = state.comparisonConfig[key];
    if (style === "color") {
      groups.forEach((group) => setSharedGroupColor(group, state.comparisonConfig.groups[group].color));
      renderRateControls();
      populateComparisonSamples();
      scheduleRatePlot();
    } else if (style === "marker") {
      groups.forEach((group) => {
        const marker = state.comparisonConfig.groups[group].marker;
        setSharedGroupMarker(group, marker);
        refreshGroupMarkerControls(group, marker);
      });
      scheduleRatePlot();
    }
    renderComparisonGroupColors();
    scheduleComparisonPlot();
  };
  control.addEventListener("change", apply);
  repeat.addEventListener("change", () => {
    state.comparisonConfig[repeatKey] = repeat.checked;
    const count = ComparisonModel.cycleOptions(state.comparisonConfig, style).length;
    const interval = Number(control.value);
    if (Number.isSafeInteger(interval) && interval >= 1) {
      state.comparisonConfig[key] = repeat.checked ? interval : Math.min(interval, count);
    }
    syncComparisonStyleCycleForm();
    apply();
  });
}

function bindComparisonLegendDimension(selector, key) {
  const control = $(selector);
  control.max = Number.MAX_SAFE_INTEGER;
  control.addEventListener("change", () => {
    if (!control.checkValidity()) {
      control.reportValidity();
      control.value = state.comparisonConfig[key];
      return;
    }
    state.comparisonConfig[key] = ComparisonModel.normalizeLegendDimension(control.value);
    control.value = state.comparisonConfig[key];
    scheduleComparisonPlot();
  });
}

function publicationOutput(config, target) {
  const format = String(config.exportFormat || "svg").toLowerCase();
  const dpi = Number(config.exportDpi);
  if (!Number.isFinite(dpi) || dpi < 72 || dpi > 2400) {
    throw new Error("Raster DPI must be between 72 and 2400.");
  }
  return {
    target,
    format,
    dpi,
    transparent: Boolean(config.transparentBackground),
  };
}

async function savePublicationOutput(request, defaultName, title) {
  setBusy(true);
  try {
    const result = await window.growthAnalyzer.runAnalysis(request);
    if (!result.export) {
      toast("There are no enabled legend entries to export.", true);
      return;
    }
    const path = await window.growthAnalyzer.saveOutput({
      format: result.export.format,
      data: result.export.data,
      defaultName,
      title,
      filepath: request.output.target === "figure" ? state.filepath : null,
    });
    if (path) {
      const suffix = request.output.transparent && !result.export.transparent
        ? " (this format uses an opaque background)"
        : "";
      toast(`Saved ${path}${suffix}`);
    }
  } catch (error) {
    toast(error.message || String(error), true);
  } finally {
    setBusy(false);
  }
}

async function exportRateOutput(target) {
  if (!state.rate) return;
  let output;
  try {
    output = publicationOutput(state.rateConfig, target);
  } catch (error) {
    toast(error.message, true);
    return;
  }

  if (target === "figure" && state.rateConfig.exportLayout === "individual") {
    const items = state.rate.items.filter(
      (item) => state.rateConfig.items[item].enabled,
    );
    if (!items.length) {
      toast("Select at least one Rate item before exporting.", true);
      return;
    }
    if (items.length === 1) {
      const item = items[0];
      const label = state.rateConfig.items[item].label || item;
      await savePublicationOutput(
        {
          command: "export_rate",
          rate: state.rate,
          plot: singleRateItemPlotConfig(item),
          output,
        },
        `rate-${label}`,
        "Export individual Rate figure",
      );
      return;
    }

    setBusy(true);
    try {
      const files = [];
      for (const item of items) {
        const label = state.rateConfig.items[item].label || item;
        const result = await window.growthAnalyzer.runAnalysis({
          command: "export_rate",
          rate: state.rate,
          plot: singleRateItemPlotConfig(item),
          output,
        });
        files.push({
          format: result.export.format,
          data: result.export.data,
          defaultName: `rate-${label}`,
        });
      }
      const paths = await window.growthAnalyzer.saveOutputs({
        files,
        title: "Export individual Rate figures",
        filepath: state.filepath,
      });
      if (paths.length) toast(`Saved ${paths.length} Rate figures`);
    } catch (error) {
      toast(error.message || String(error), true);
    } finally {
      setBusy(false);
    }
    return;
  }

  let plot;
  try {
    plot = target === "figure"
      ? rateFigureExportPlotConfig()
      : currentRatePlotConfig();
  } catch (error) {
    toast(error.message || String(error), true);
    return;
  }
  await savePublicationOutput(
    { command: "export_rate", rate: state.rate, plot, output },
    target === "legend" ? "rate-legend" : "rate-figure",
    target === "legend" ? "Export Rate legend" : "Export Rate figure",
  );
}

async function exportComparisonOutput(target) {
  if (!state.workbook) return;
  const sheets = selectedComparisonSheets();
  if (!sheets.length) {
    toast("Select a comparison sheet before exporting.", true);
    return;
  }
  let output;
  try {
    output = publicationOutput(state.comparisonConfig, target);
  } catch (error) {
    toast(error.message, true);
    return;
  }
  if (target === "legend") {
    const sheet = sheets[0];
    const config = comparisonPlotConfig(sheet);
    await savePublicationOutput(
      {
        command: "export_timecourse",
        series: selectedComparisonLegendSeries(sheets),
        x_label: config.xLabel,
        y_label: config.yLabel,
        config,
        output,
      },
      "comparison-legend",
      "Export Comparison legend",
    );
    return;
  }

  if (sheets.length === 1) {
    const sheet = sheets[0];
    const config = comparisonPlotConfig(sheet);
    await savePublicationOutput(
      {
        command: "export_timecourse",
        series: selectedComparisonSeries(sheet).series,
        x_label: config.xLabel,
        y_label: config.yLabel,
        config,
        output,
      },
      `comparison-${sheet}`,
      "Export Comparison figure",
    );
    return;
  }

  setBusy(true);
  try {
    const files = [];
    for (const sheet of sheets) {
      const config = comparisonPlotConfig(sheet);
      const result = await window.growthAnalyzer.runAnalysis({
        command: "export_timecourse",
        series: selectedComparisonSeries(sheet).series,
        x_label: config.xLabel,
        y_label: config.yLabel,
        config,
        output,
      });
      files.push({
        format: result.export.format,
        data: result.export.data,
        defaultName: `comparison-${sheet}`,
      });
    }
    const paths = await window.growthAnalyzer.saveOutputs({
      files,
      title: "Export Comparison figures",
      filepath: state.filepath,
    });
    if (paths.length) toast(`Saved ${paths.length} comparison figures`);
  } catch (error) {
    toast(error.message || String(error), true);
  } finally {
    setBusy(false);
  }
}

$("#openButton").addEventListener("click", async () => {
  await defaultsReady;
  loadWorkbook(await window.growthAnalyzer.openWorkbook());
});
$("#reloadButton").addEventListener("click", async () => {
  await defaultsReady;
  loadWorkbook(state.filepath);
});
$("#recalculateButton").addEventListener("click", () => recalculate());
$("#runTukeyButton").addEventListener("click", runTukeyKramer);
$("#tukeyMetric").addEventListener("change", () => {
  state.tukeyConfig.metric = $("#tukeyMetric").value;
  clearTukeyResults();
});
$("#tukeyGroupMode").addEventListener("change", () => {
  state.tukeyConfig.groupMode = $("#tukeyGroupMode").value;
  clearTukeyResults();
});
$("#tukeySeparator").addEventListener("input", () => {
  state.tukeyConfig.separator = $("#tukeySeparator").value;
  clearTukeyResults();
});
$("#tukeyAlpha").addEventListener("input", () => {
  state.tukeyConfig.alpha = $("#tukeyAlpha").value;
  clearTukeyResults();
});
$$(".tab-button").forEach((button) => button.addEventListener("click", () => showTab(button.dataset.tab)));
$("#toggleComparisonConfig").addEventListener("click", () => {
  toggleRightSidebar(
    "#comparisonTab",
    "#comparisonConfigPanel",
    "#toggleComparisonConfig",
    "Comparison config",
  );
});
$("#toggleRateConfig").addEventListener("click", () => {
  toggleRightSidebar("#rateTab", "#rateConfigPanel", "#toggleRateConfig", "Rate config");
});
$("#toggleAnalysisItems").addEventListener("click", toggleAnalysisItems);
$("#toggleComparisonSheets").addEventListener("click", toggleComparisonSheets);
$("#selectAllComparisonSamples").addEventListener("click", () => {
  setComparisonSampleSelection(true);
});
$("#unselectAllComparisonSamples").addEventListener("click", () => {
  setComparisonSampleSelection(false);
});

$("#r2WarningThreshold").addEventListener("input", () => {
  const value = Number($("#r2WarningThreshold").value);
  if (!Number.isFinite(value)) return;
  state.qualityConfig.r2Threshold = Math.min(1, Math.max(0, value));
  renderRateTable();
});
$("#r2WarningThreshold").addEventListener("change", syncQualityConfigForm);

bindAnalysisConfig("#analysisWidthMm", "widthMm");
bindAnalysisConfig("#analysisHeightMm", "heightMm");
bindAnalysisConfig("#analysisFontSize", "fontSize");
bindAnalysisConfig("#analysisLineWidth", "lineWidth");
bindAnalysisConfig("#analysisMarkerSize", "markerSize");
bindAnalysisConfig("#analysisFillCalculatedArea", "fillCalculatedArea", "checked");
bindAnalysisConfig("#analysisEnlargeFilledArea", "enlargeFilledArea", "checked");
bindAnalysisConfig("#analysisFillColor", "fillColor");
bindAnalysisConfig("#analysisFillAlpha", "fillAlpha");

$("#useCustomTimeRanges").addEventListener("change", () => {
  state.calculationConfig.use_custom_time_ranges = $("#useCustomTimeRanges").checked;
  renderCustomTimeRanges();
  scheduleAnalysisPlot();
});

bindRateConfig("#plotMode", "plotMode");
bindRateConfig("#xAxisMode", "xAxisMode");
bindRateConfig("#separator", "separator");
bindRateConfig("#colorMode", "colorMode");
bindRateConfig("#showError", "showError", "checked");
bindRateConfig("#errorType", "errorType");
bindRateConfig("#showSwarm", "showSwarm", "checked");
bindRateConfig("#swarmJitter", "swarmJitter");
bindRateConfig("#swarmMarkerSize", "swarmMarkerSize");
bindRateConfig("#rateMarkerEdgeColor", "markerEdgeColor");
bindRateConfig("#rateMarkerEdgeWidth", "markerEdgeWidth");
bindRateConfig("#rateLineWidth", "lineWidth");
bindRateConfig("#showValues", "showValues", "checked");
bindRateConfig("#showTitle", "showTitle", "checked");
bindRateConfig("#showXLabel", "showXLabel", "checked");
bindRateConfig("#showYLabel", "showYLabel", "checked");
bindRateConfig("#showXTickLabels", "showXTickLabels", "checked");
bindRateConfig("#showYTickLabels", "showYTickLabels", "checked");
bindRateConfig("#rateShowLegend", "showLegend", "checked");
bindRateConfig("#rateXTickLabelAngle", "xTickLabelAngle");
$("#rateXTickLabelAngle").addEventListener("change", () => {
  const angle = RateModel.normalizeXTickLabelAngle($("#rateXTickLabelAngle").value);
  state.rateConfig.xTickLabelAngle = angle;
  $("#rateXTickLabelAngle").value = angle;
  scheduleRatePlot();
});
bindRateConfig("#xLabel", "xLabel");
bindRateConfig("#yLabel", "yLabel");
bindRateConfig("#rateYScale", "yScale");
bindRateConfig("#rateYMin", "yMin");
bindRateConfig("#rateYMax", "yMax");
bindRateConfig("#rateYTicks", "yTicks");
bindRateConfig("#rateTitle", "title");
bindRateConfig("#plotWidthMm", "plotWidthMm");
bindRateConfig("#plotHeightMm", "plotHeightMm");
bindRateConfig("#rateFontSize", "fontSize");
bindRateConfig("#showGrid", "showGrid", "checked");
bindRateConfig("#rateExportRows", "exportRows");
bindRateConfig("#rateExportColumns", "exportColumns");

$("#rateExportLayout").addEventListener("change", () => {
  state.rateConfig.exportLayout = $("#rateExportLayout").value;
  syncRateExportLayoutControls();
});

$("#rateExportFormat").addEventListener("change", () => {
  state.rateConfig.exportFormat = $("#rateExportFormat").value;
});
$("#rateExportDpi").addEventListener("input", () => {
  state.rateConfig.exportDpi = $("#rateExportDpi").value;
});
$("#rateTransparentBackground").addEventListener("change", () => {
  state.rateConfig.transparentBackground = $("#rateTransparentBackground").checked;
});

function applySharedPalette(preset, rawSegments = state.rateConfig.paletteSegments) {
  const segments = RateModel.normalizePaletteSegments(rawSegments);
  const colors = RateModel.paletteColors(preset, segments);
  RateModel.applyPalette(state.rate, state.rateConfig, preset, segments);
  state.comparisonConfig.palettePreset = preset;
  state.comparisonConfig.paletteSegments = segments;
  $("#palettePreset").value = preset;
  $("#comparisonPalette").value = preset;
  $("#paletteSegments").value = segments;
  $("#comparisonPaletteSegments").value = segments;
  const segmented = RateModel.isContinuousPalette(preset);
  $("#paletteSegmentsField").classList.toggle("hidden", !segmented);
  $("#comparisonPaletteSegmentsField").classList.toggle("hidden", !segmented);
  hydrateComparisonConfig(AnalysisModel.availableSamples(state.workbook));
  (state.rate?.samples || []).forEach((sample, index) => {
    setSharedSampleColor(sample, colors[index % colors.length]);
  });
  Object.keys(state.rateConfig.groups || {}).forEach((group, index) => {
    setSharedGroupColor(group, colors[index % colors.length]);
  });
  const groups = selectedComparisonGroups();
  ComparisonModel.applyStyleCycle(
    state.comparisonConfig, groups, "color", state.comparisonConfig.colorCycleInterval,
  );
  groups.forEach((group) => {
    setSharedGroupColor(group, state.comparisonConfig.groups[group].color);
  });
  syncComparisonStyleCycleForm();
  hydrateRateGroupStyles();
  ComparisonModel.applyStyleCycle(
    state.rateConfig, selectedRateGroups(), "color", state.rateConfig.colorCycleInterval,
  );
  syncRateStyleCycleForm();
}

$("#palettePreset").addEventListener("change", () => {
  applySharedPalette($("#palettePreset").value);
  renderRateControls();
  populateComparisonSamples();
  scheduleRatePlot();
  renderComparisonPlot();
});

function applySharedPaletteSegments(value, preset) {
  applySharedPalette(preset, value);
  renderRateControls();
  populateComparisonSamples();
  scheduleRatePlot();
  renderComparisonPlot();
}

$("#paletteSegments").addEventListener("change", () => {
  applySharedPaletteSegments(
    $("#paletteSegments").value,
    state.rateConfig.palettePreset,
  );
});
$("#comparisonPaletteSegments").addEventListener("change", () => {
  applySharedPaletteSegments(
    $("#comparisonPaletteSegments").value,
    state.comparisonConfig.palettePreset,
  );
});

bindComparisonConfig("#comparisonMode", "mode");
Object.keys(ComparisonModel.cycles).forEach(bindComparisonStyleCycle);
Object.keys(ComparisonModel.cycles).forEach(bindRateStyleCycle);
bindComparisonConfig("#comparisonSeparator", "separator");
bindComparisonConfig("#comparisonShowError", "showError", "checked");
bindComparisonConfig("#comparisonErrorType", "errorType");
bindComparisonConfig("#comparisonShowTitle", "showTitle", "checked");
bindComparisonConfig("#comparisonShowXLabel", "showXLabel", "checked");
bindComparisonConfig("#comparisonShowYLabel", "showYLabel", "checked");
bindComparisonConfig("#comparisonShowXTickLabels", "showXTickLabels", "checked");
bindComparisonConfig("#comparisonShowYTickLabels", "showYTickLabels", "checked");
bindComparisonConfig("#comparisonShowLegend", "showLegend", "checked");
bindComparisonLegendDimension("#comparisonLegendRows", "legendRows");
bindComparisonLegendDimension("#comparisonLegendColumns", "legendColumns");
bindComparisonConfig("#comparisonLegendVertical", "legendVertical", "checked");
bindComparisonConfig("#comparisonShowGrid", "showGrid", "checked");
bindComparisonConfig("#comparisonXLabel", "xLabel");
bindComparisonConfig("#comparisonYLabel", "yLabel");
bindComparisonConfig("#comparisonYScale", "yScale");
bindComparisonConfig("#comparisonXMin", "xMin");
bindComparisonConfig("#comparisonXMax", "xMax");
bindComparisonConfig("#comparisonYMin", "yMin");
bindComparisonConfig("#comparisonYMax", "yMax");
bindComparisonConfig("#comparisonXTicks", "xTicks");
bindComparisonConfig("#comparisonYTicks", "yTicks");
bindComparisonConfig("#comparisonXTickInterval", "xTickInterval");
bindComparisonConfig("#comparisonYTickInterval", "yTickInterval");
bindComparisonConfig("#comparisonWidthMm", "widthMm");
bindComparisonConfig("#comparisonHeightMm", "heightMm");
bindComparisonConfig("#comparisonFontSize", "fontSize");
bindComparisonConfig("#comparisonLineWidth", "lineWidth");
bindComparisonConfig("#comparisonMarkerSize", "markerSize");
bindComparisonConfig("#comparisonMarkerEdgeColor", "markerEdgeColor");
bindComparisonConfig("#comparisonMarkerEdgeWidth", "markerEdgeWidth");

$("#comparisonExportFormat").addEventListener("change", () => {
  state.comparisonConfig.exportFormat = $("#comparisonExportFormat").value;
});
$("#comparisonExportDpi").addEventListener("input", () => {
  state.comparisonConfig.exportDpi = $("#comparisonExportDpi").value;
});
$("#comparisonTransparentBackground").addEventListener("change", () => {
  state.comparisonConfig.transparentBackground = $("#comparisonTransparentBackground").checked;
});

$("#comparisonPalette").addEventListener("change", () => {
  const preset = $("#comparisonPalette").value;
  applySharedPalette(preset, state.comparisonConfig.paletteSegments);
  populateComparisonSamples();
  renderRateControls();
  renderComparisonPlot();
  scheduleRatePlot();
});

$("#comparisonSizePreset").addEventListener("change", () => {
  const preset = $("#comparisonSizePreset").value;
  state.comparisonConfig.sizePreset = preset;
  const size = RateModel.figureSizePresets[preset];
  if (size) {
    state.comparisonConfig.widthMm = size.width;
    state.comparisonConfig.heightMm = size.height;
  }
  syncComparisonConfigForm();
  renderComparisonPlot();
});
["#comparisonWidthMm", "#comparisonHeightMm"].forEach((selector) => {
  $(selector).addEventListener("input", () => {
    state.comparisonConfig.sizePreset = "Custom";
    $("#comparisonSizePreset").value = "Custom";
  });
});
$("#comparisonExportFigure").addEventListener("click", () => exportComparisonOutput("figure"));
$("#comparisonExportLegend").addEventListener("click", () => exportComparisonOutput("legend"));

$("#rateSizePreset").addEventListener("change", () => {
  RateModel.applyFigureSize(state.rateConfig, $("#rateSizePreset").value);
  syncRateConfigForm();
  scheduleRatePlot();
});
["#plotWidthMm", "#plotHeightMm"].forEach((selector) => {
  $(selector).addEventListener("input", () => {
    state.rateConfig.sizePreset = "Custom";
    $("#rateSizePreset").value = "Custom";
  });
});

$("#toggleSamples").addEventListener("click", () => {
  const anyEnabled = state.rate.samples.some((sample) => state.rateConfig.samples[sample].enabled);
  state.rate.samples.forEach((sample) => { state.rateConfig.samples[sample].enabled = !anyEnabled; });
  $("#toggleSamples").textContent = anyEnabled ? "Select all" : "Clear";
  renderRateControls();
  scheduleRatePlot();
});

$("#saveConfig").addEventListener("click", async () => {
  const payload = JSON.stringify(configurationPayload(), null, 2);
  const path = await window.growthAnalyzer.saveConfig(payload);
  if (path) toast(`Saved ${path}`);
});

$("#loadConfig").addEventListener("click", async () => {
  try {
    const result = await window.growthAnalyzer.openConfig();
    if (!result) return;
    const raw = JSON.parse(result.contents);
    applyConfiguration(raw);
    if (state.workbook) {
      populateTukeyMetrics();
      clearTukeyResults();
    }
    toast(`Loaded ${result.path}`);
  } catch (error) {
    toast(`Could not load config: ${error.message}`, true);
  }
});

$("#exportFigureButton").addEventListener("click", () => exportRateOutput("figure"));
$("#exportLegend").addEventListener("click", () => exportRateOutput("legend"));
$("#comparisonSaveConfig").addEventListener("click", async () => {
  const path = await window.growthAnalyzer.saveConfig(JSON.stringify({ comparison: state.comparisonConfig }, null, 2));
  if (path) toast(`Saved ${path}`);
});
$("#comparisonLoadConfig").addEventListener("click", async () => {
  try {
    const result = await window.growthAnalyzer.openConfig();
    if (!result) return;
    const raw = JSON.parse(result.contents);
    const loaded = raw.comparison || raw;
    applyLoadedComparisonConfig(loaded);
    toast(`Loaded ${result.path}`);
  } catch (error) {
    toast(`Could not load config: ${error.message}`, true);
  }
});

$("#saveDefaultsButton").addEventListener("click", async () => {
  try {
    const payload = configurationPayload({ rememberPlotSelection: false });
    const path = await window.growthAnalyzer.saveDefaults(JSON.stringify(payload, null, 2));
    startupDefaults = cloneJson(payload);
    toast(`Startup defaults saved to ${path}`);
  } catch (error) {
    toast(`Could not save defaults: ${error.message}`, true);
  }
});

$("#saveGrowthDataButton").addEventListener("click", async () => {
  if (!state.filepath) return;
  setBusy(true);
  try {
    const configuration = configurationPayload();
    const result = await window.growthAnalyzer.saveGrowthData({
      filepath: state.filepath,
      analysis: configuration.analysis,
      tukey: configuration.tukey,
      quality: configuration.quality,
      configuration,
    });
    if (result) {
      state.filepath = result.path;
      const filename = result.path.split(/[\\/]/).pop();
      state.workbook.filepath = result.path;
      state.workbook.filename = filename;
      $("#fileName").textContent = filename;
      $("#fileName").title = result.path;
      toast(`Saved ${result.path}`);
    }
  } catch (error) {
    toast(`Could not save Growth Analyzer data: ${error.message}`, true);
  } finally {
    setBusy(false);
  }
});

$("#exportResultsButton").addEventListener("click", async () => {
  if (!state.filepath) return;
  setBusy(true);
  try {
    const configuration = configurationPayload();
    const result = await window.growthAnalyzer.exportResults({
      filepath: state.filepath,
      analysis: configuration.analysis,
      tukey: configuration.tukey,
      quality: configuration.quality,
      configuration,
    });
    if (result) {
      toast(`Saved ${result.sheets.length} result sheets and ${result.growthdata_path}`);
    }
  } catch (error) {
    toast(`Could not export results: ${error.message}`, true);
  } finally {
    setBusy(false);
  }
});

async function loadStartupDefaults() {
  try {
    const result = await window.growthAnalyzer.loadDefaults();
    if (!result) return null;
    applyConfiguration(JSON.parse(result.contents), { startup: true });
    return result;
  } catch (error) {
    toast(`Could not load startup defaults: ${error.message}`, true);
    return null;
  }
}

const defaultsReady = loadStartupDefaults();

let fileDragDepth = 0;

function draggedFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files")
    || Boolean(event.dataTransfer?.files?.length);
}

function hideDropOverlay() {
  fileDragDepth = 0;
  $("#dropOverlay").classList.add("hidden");
}

document.addEventListener("dragenter", (event) => {
  if (!draggedFiles(event)) return;
  event.preventDefault();
  fileDragDepth += 1;
  $("#dropOverlay").classList.remove("hidden");
});

document.addEventListener("dragover", (event) => {
  if (!draggedFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

document.addEventListener("dragleave", (event) => {
  if (fileDragDepth === 0) return;
  event.preventDefault();
  fileDragDepth = Math.max(0, fileDragDepth - 1);
  if (fileDragDepth === 0) $("#dropOverlay").classList.add("hidden");
});

document.addEventListener("drop", async (event) => {
  if (!draggedFiles(event)) return;
  event.preventDefault();
  const selection = FileDropModel.select(event.dataTransfer?.files);
  hideDropOverlay();
  if (selection.error) {
    toast(selection.error, true);
    return;
  }
  try {
    const filepath = window.growthAnalyzer.pathForFile(selection.file);
    if (!filepath) throw new Error("The dropped file path could not be read.");
    await defaultsReady;
    await loadWorkbook(filepath);
  } catch (error) {
    toast(`Could not open dropped file: ${error.message || String(error)}`, true);
  }
});

window.addEventListener("blur", hideDropOverlay);
document.addEventListener("dragend", hideDropOverlay);
window.growthAnalyzer.onOpenGrowthData?.(async (filepath) => {
  await defaultsReady;
  await loadWorkbook(filepath);
});
window.addEventListener("resize", () => {
  if (state.rate) scheduleRatePlot();
});
