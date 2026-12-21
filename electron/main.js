const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { runPython } = require("./python_runner");
const fs = require("node:fs/promises");
const path = require("node:path");
const FileOpenModel = require("./file_open_model");

const projectRoot = path.resolve(__dirname, "..");
const outputFormats = new Set(["svg", "png", "pdf", "tiff", "eps"]);
const defaultsFilename = "growth-analyzer-defaults.json";
let mainWindow = null;
let rendererReady = false;
let pendingGrowthDataPath = FileOpenModel.growthDataPathFromArgs(process.argv);

function defaultsPath() {
  return path.join(app.getPath("userData"), defaultsFilename);
}

function flushGrowthDataOpen() {
  if (!pendingGrowthDataPath || !mainWindow || mainWindow.isDestroyed() || !rendererReady) {
    return;
  }
  const filepath = pendingGrowthDataPath;
  pendingGrowthDataPath = null;
  mainWindow.webContents.send("growthdata:open", filepath);
}

function queueGrowthDataOpen(filepath, cwd = process.cwd()) {
  const normalized = FileOpenModel.growthDataPath(filepath, cwd);
  if (!normalized) return false;
  pendingGrowthDataPath = normalized;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  flushGrowthDataOpen();
  return true;
}

function validatedConfigContents(contents) {
  const text = typeof contents === "string" ? contents : JSON.stringify(contents);
  if (Buffer.byteLength(text, "utf8") > 2 * 1024 * 1024) {
    throw new Error("The defaults JSON is too large.");
  }
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The defaults JSON must contain one object.");
  }
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

function normalizedOutput(payload) {
  const format = String(payload.format || "svg").toLowerCase();
  if (!outputFormats.has(format)) throw new Error(`Unsupported output format: ${format}`);
  const defaultName = String(payload.defaultName || "figure")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 120) || "figure";
  return { format, defaultName, data: Buffer.from(payload.data, "base64") };
}

async function availableOutputPath(directory, defaultName, format) {
  let suffix = 1;
  while (true) {
    const filename = suffix === 1
      ? `${defaultName}.${format}`
      : `${defaultName}-${suffix}.${format}`;
    const candidate = path.join(directory, filename);
    try {
      await fs.access(candidate);
      suffix += 1;
    } catch {
      return candidate;
    }
  }
}

function pythonCommand() {
  if (app.isPackaged) {
    const executable = path.join(
      process.resourcesPath,
      "backend",
      "growth-analyzer-backend.exe",
    );
    return { executable, args: [], cwd: path.dirname(executable) };
  }

  if (process.env.GROWTH_ANALYZER_PYTHON) {
    return {
      executable: process.env.GROWTH_ANALYZER_PYTHON,
      args: [path.join(projectRoot, "electron_bridge.py")],
      cwd: projectRoot,
    };
  }
  const local = process.platform === "win32"
    ? path.join(projectRoot, ".venv", "Scripts", "python.exe")
    : path.join(projectRoot, ".venv", "bin", "python");
  try {
    require("node:fs").accessSync(local);
    return {
      executable: local,
      args: [path.join(projectRoot, "electron_bridge.py")],
      cwd: projectRoot,
    };
  } catch {
    return {
      executable: process.platform === "win32" ? "python" : "python3",
      args: [path.join(projectRoot, "electron_bridge.py")],
      cwd: projectRoot,
    };
  }
}

function callPython(request) {
  return runPython(pythonCommand(), request);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: "Growth Analyzer",
    backgroundColor: "#f4f6f2",
    icon: path.join(projectRoot, "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: process.env.GROWTH_ANALYZER_SMOKE_TEST !== "1",
    },
  });
  mainWindow = win;
  rendererReady = false;
  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      rendererReady = false;
    }
  });
  if (process.env.GROWTH_ANALYZER_SMOKE_TEST === "1") {
    const smokeTimeout = setTimeout(() => {
      process.stderr.write("Smoke test failed: window load timed out\n");
      app.exit(1);
    }, 30000);
    win.webContents.on("did-fail-load", (_event, code, description) => {
      clearTimeout(smokeTimeout);
      process.stderr.write(`Smoke test load failed (${code}): ${description}\n`);
      app.exit(1);
    });
    win.webContents.on("render-process-gone", (_event, details) => {
      clearTimeout(smokeTimeout);
      process.stderr.write(`Smoke test renderer exited: ${JSON.stringify(details)}\n`);
      app.exit(1);
    });
    win.webContents.once("did-finish-load", async () => {
      clearTimeout(smokeTimeout);
      try {
        const result = await win.webContents.executeJavaScript(`(async () => {
        const waitFor = (promise, label, timeout = 20000) => Promise.race([
          promise,
          new Promise((_, reject) => setTimeout(
            () => reject(new Error('Timed out while ' + label)),
            timeout
          ))
        ]);
        await waitFor(defaultsReady, 'loading defaults');
        const builtInR2Threshold = document.querySelector('#r2WarningThreshold')?.value;
        state.rate = {
          samples: ['A.1', 'B.1'],
          items: ['growth'],
          values: { 'A.1': { growth: 0.42 }, 'B.1': { growth: null } },
          details: {
            'A.1': { growth: { slope: 0.42, intercept: -1.2, r2: 0.98765, se: 0.01, points: 4, time_min: 0, time_max: 3, status: 'ok' } },
            'B.1': { growth: { slope: null, intercept: null, r2: null, se: null, points: 1, time_min: 0, time_max: 0, status: 'insufficient_points' } }
          }
        };
        state.calculatedRate = state.rate;
        state.rateConfig = RateModel.hydrateConfig(state.rate, state.rateConfig);
        state.rateConfig.items.growth.yScale = 'log';
        renderRateControls();
        state.qualityConfig.r2Threshold = 0.99;
        syncQualityConfigForm();
        renderRateTable();
        state.workbook = {
          sheetNames: ['OD', 'Glucose'],
          sheets: {
            OD: {
              numericColumns: ['A.1', 'A.2'],
              rows: [
                { Time: 0, 'A.1': 0.1, 'A.2': 0.2 },
                { Time: 1, 'A.1': 0.3, 'A.2': 0.4 }
              ]
            },
            Glucose: {
              numericColumns: ['A.1', 'A.2'],
              rows: [
                { Time: 0, 'A.1': 10, 'A.2': 9 },
                { Time: 1, 'A.1': 8, 'A.2': 7 }
              ]
            }
          }
        };
        state.analysisSelection = AnalysisModel.hydrateSelection(state.workbook, {
          items: ['OD', 'Glucose'],
          samples: ['A.1', 'A.2']
        });
        renderAnalysisControls();
        state.comparisonConfig.sheets = AnalysisModel.hydrateItems(
          state.workbook,
          ['OD', 'Glucose']
        );
        state.comparisonConfig.xTickInterval = '0.5';
        state.comparisonConfig.yTickInterval = '0.25';
        state.comparisonConfig.sheetConfigs = {
          OD: { xLabel: 'OD time', yScale: 'log', xMin: '0', xMax: '1', yMin: '0.05', yMax: '1', xTickInterval: '0.25' },
          Glucose: { xLabel: 'Glucose time', yLabel: 'Glucose concentration' }
        };
        syncComparisonConfigForm();
        renderComparisonSheetControls();
        populateComparisonSamples();
        state.calculationConfig.use_custom_time_ranges = true;
        syncCalculationConfigForm();
        renderCustomTimeRanges();
        const firstCustomTimeRow = document.querySelector('#customTimeRanges .custom-time-row');
        const firstCustomTimeEnabled = firstCustomTimeRow?.querySelector('[data-custom-time-enabled]');
        const firstCustomTimeMin = firstCustomTimeRow?.querySelector('[data-custom-time-min]');
        const firstCustomTimeMax = firstCustomTimeRow?.querySelector('[data-custom-time-max]');
        firstCustomTimeEnabled.checked = true;
        firstCustomTimeEnabled.dispatchEvent(new Event('change', { bubbles: true }));
        firstCustomTimeMin.value = '0.25';
        firstCustomTimeMin.dispatchEvent(new Event('input', { bubbles: true }));
        firstCustomTimeMax.value = '0.75';
        firstCustomTimeMax.dispatchEvent(new Event('input', { bubbles: true }));
        const customTimePayload = analysisSettings().custom_time_ranges['A.1'];
        clearTimeout(analysisPlotTimer);
        const startupPayload = configurationPayload({ rememberPlotSelection: false });
        const comparisonItemCards = [...document.querySelectorAll('#comparisonItems .comparison-item-card')];
        const comparisonODItem = comparisonItemCards.find((card) => card.dataset.sheet === 'OD');
        const comparisonGlucoseItem = comparisonItemCards.find((card) => card.dataset.sheet === 'Glucose');
        const comparisonGlucoseYMax = comparisonGlucoseItem?.querySelector('[data-key="yMax"]');
        if (comparisonGlucoseYMax) {
          comparisonGlucoseYMax.value = '12';
          comparisonGlucoseYMax.dispatchEvent(new Event('input', { bubbles: true }));
          clearTimeout(comparisonPlotTimer);
        }
        await waitFor(renderAnalysisPlot(), 'rendering Analysis');
        await waitFor(renderComparisonPlot(), 'rendering Comparison');
        await waitFor(renderRatePlot(), 'rendering Rate');
        await waitFor(Promise.all(
          [...document.querySelectorAll('#analysisPlot img, #comparisonPlot img, #ratePlot img')]
            .map((image) => image.decode())
        ), 'decoding figure images');
        const analysisImages = [...document.querySelectorAll('#analysisPlot img')];
        const comparisonImages = [...document.querySelectorAll('#comparisonPlot img')];
        const rateImages = [...document.querySelectorAll('#ratePlot img')];
        showTab('analysis');
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const analysisItemHeight = document.querySelector('#analysisItems .selection-choice')?.getBoundingClientRect().height;
        showTab('comparison');
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const comparisonSheetHeight = document.querySelector('#comparisonSheets .selection-choice')?.getBoundingClientRect().height;
        showTab('data');
        return ({
        title: document.title,
        plotMode: document.querySelector('#plotMode')?.value,
        separator: document.querySelector('#separator')?.value,
        xAxisMode: document.querySelector('#xAxisMode')?.value,
        rateSizePreset: document.querySelector('#rateSizePreset')?.value,
        comparisonMode: document.querySelector('#comparisonMode')?.value,
        comparisonSizePreset: document.querySelector('#comparisonSizePreset')?.value,
        tukeyGroupMode: document.querySelector('#tukeyGroupMode')?.value,
        tukeySeparator: document.querySelector('#tukeySeparator')?.value,
        tukeyAlpha: document.querySelector('#tukeyAlpha')?.value,
        rateLegendButton: Boolean(document.querySelector('#exportLegend')),
        comparisonLegendButton: Boolean(document.querySelector('#comparisonExportLegend')),
        rateExportFormat: document.querySelector('#rateExportFormat')?.value,
        comparisonExportFormat: document.querySelector('#comparisonExportFormat')?.value,
        rateExportDpi: document.querySelector('#rateExportDpi')?.value,
        rateXTickLabelAngle: document.querySelector('#rateXTickLabelAngle')?.value,
        rateExportLayout: document.querySelector('#rateExportLayout')?.value,
        rateExportRows: document.querySelector('#rateExportRows')?.value,
        rateExportColumns: document.querySelector('#rateExportColumns')?.value,
        comparisonExportDpi: document.querySelector('#comparisonExportDpi')?.value,
        comparisonMarkerEdgeColor: document.querySelector('#comparisonMarkerEdgeColor')?.value,
        comparisonMarkerEdgeWidth: document.querySelector('#comparisonMarkerEdgeWidth')?.value,
        comparisonItemCount: comparisonItemCards.length,
        comparisonCommonXTickInterval: document.querySelector('#comparisonXTickInterval')?.value,
        comparisonODItemYScale: comparisonODItem?.querySelector('[data-key="yScale"]')?.value,
        comparisonODItemXLabel: comparisonODItem?.querySelector('[data-key="xLabel"]')?.value,
        comparisonODItemXTickInterval: comparisonODItem?.querySelector('[data-key="xTickInterval"]')?.value,
        comparisonGlucoseItemXTickInterval: comparisonGlucoseItem?.querySelector('[data-key="xTickInterval"]')?.value,
        comparisonGlucoseItemYLabel: comparisonGlucoseItem?.querySelector('[data-key="yLabel"]')?.value,
        comparisonGlucoseItemYMax: comparisonGlucoseItem?.querySelector('[data-key="yMax"]')?.value,
        rateItemsUseComparisonCards: Boolean(document.querySelector('#rateItems .comparison-item-card .comparison-item-axis-grid')),
        comparisonLegacySelectorRemoved: !document.querySelector('#comparisonConfigSheet'),
        rateCombinedYScale: document.querySelector('#rateYScale')?.value,
        rateItemYScale: document.querySelector('#rateItems .rate-item-y-scale')?.value,
        rateExportButton: Boolean(document.querySelector('#exportFigureButton')),
        comparisonExportButton: Boolean(document.querySelector('#comparisonExportFigure')),
        comparisonBatchOutputApi: typeof window.growthAnalyzer.saveOutputs === 'function',
        defaultsLoadApi: typeof window.growthAnalyzer.loadDefaults === 'function',
        defaultsSaveApi: typeof window.growthAnalyzer.saveDefaults === 'function',
        resultsExportApi: typeof window.growthAnalyzer.exportResults === 'function',
        growthDataSaveApi: typeof window.growthAnalyzer.saveGrowthData === 'function',
        saveDefaultsButton: Boolean(document.querySelector('#saveDefaultsButton')),
        saveGrowthDataButton: Boolean(document.querySelector('#saveGrowthDataButton')),
        exportResultsButton: Boolean(document.querySelector('#exportResultsButton')),
        configSections: Object.keys(configurationPayload()).sort(),
        startupHasTimecourseSelection: Object.hasOwn(startupPayload, 'timecourse'),
        startupHasComparisonSheetSelection: Object.hasOwn(startupPayload.comparison, 'sheets'),
        startupHasEnabledSampleSelection: Object.values(startupPayload.rate_tab.samples || {}).some((sample) => Object.hasOwn(sample, 'enabled')),
        startupHasEnabledItemSelection: Object.values(startupPayload.rate_tab.items || {}).some((item) => Object.hasOwn(item, 'enabled')),
        customTimeRangeRowCount: document.querySelectorAll('#customTimeRanges .custom-time-row').length,
        customTimeRangeEnabled: customTimePayload?.enabled,
        customTimeRangeMin: customTimePayload?.time_min,
        customTimeRangeMax: customTimePayload?.time_max,
        sharedA1Color: state.rateConfig.samples['A.1']?.color === state.comparisonConfig.samples['A.1']?.color,
        rateSampleColorEnabled: !document.querySelector('#rateSamples input[type="color"]')?.disabled,
        inactiveRateItemColorHidden: !document.querySelector('#rateItems input[type="color"]'),
        builtInR2Threshold,
        currentR2Threshold: document.querySelector('#r2WarningThreshold')?.value,
        lowR2RowCount: document.querySelectorAll('#rateTable tr.low-r2-row').length,
        lowR2CellCount: document.querySelectorAll('#rateTable td.low-r2-cell').length,
        comparisonFigureDisabled: document.querySelector('#comparisonExportFigure')?.disabled,
        rateTransparent: document.querySelector('#rateTransparentBackground')?.checked,
        comparisonTransparent: document.querySelector('#comparisonTransparentBackground')?.checked,
        analysisItemCount: document.querySelectorAll('#analysisItems input:checked').length,
        analysisItemHeight,
        analysisSampleCount: state.analysisSelection.samples.length,
        analysisChartCount: AnalysisModel.buildCharts(state.workbook, state.analysisSelection).length,
        analysisRenderedPlotCount: analysisImages.length,
        analysisUsesSvg: analysisImages.every((image) => image.src.startsWith('data:image/svg+xml')),
        analysisUsesNaturalSize: analysisImages.every((image) => getComputedStyle(image).maxWidth === 'none' && image.style.width === ''),
        analysisGridColumns: document.querySelector('#analysisPlot').style.gridTemplateColumns,
        analysisCellOrder: [...document.querySelectorAll('#analysisPlot .chart-card')].map((card) => [card.dataset.sample, card.dataset.item]),
        analysisFillRegions: AnalysisModel.calculationRegions(state.workbook, 'A.2', analysisSettings()),
        comparisonSheetCount: document.querySelectorAll('#comparisonSheets input:checked').length,
        comparisonSheetHeight,
        comparisonSampleCount: document.querySelectorAll('#comparisonSamples input[type="checkbox"]:checked').length,
        comparisonRenderedPlotCount: comparisonImages.length,
        comparisonUsesSvg: comparisonImages.every((image) => image.src.startsWith('data:image/svg+xml')),
        comparisonUsesNaturalSize: comparisonImages.every((image) => getComputedStyle(image).maxWidth === 'none' && image.style.width === ''),
        rateUsesSvg: rateImages.every((image) => image.src.startsWith('data:image/svg+xml')),
        rateUsesNaturalSize: rateImages.every((image) => getComputedStyle(image).maxWidth === 'none' && image.style.width === ''),
        comparisonODXLabel: comparisonPlotConfig('OD').xLabel,
        comparisonODXMax: comparisonPlotConfig('OD').xMax,
        comparisonODYScale: comparisonPlotConfig('OD').yScale,
        comparisonODYMin: comparisonPlotConfig('OD').yMin,
        comparisonGlucoseYScale: comparisonPlotConfig('Glucose').yScale,
        comparisonGlucoseYLabel: comparisonPlotConfig('Glucose').yLabel,
        comparisonGlucoseYMax: comparisonPlotConfig('Glucose').yMax,
        comparisonODXTickInterval: comparisonPlotConfig('OD').xTickInterval,
        comparisonGlucoseXTickInterval: comparisonPlotConfig('Glucose').xTickInterval,
        fitHeaders: [...document.querySelectorAll('#rateTable th')].map((cell) => cell.textContent),
        fitCells: [...document.querySelectorAll('#rateTable td')].map((cell) => cell.textContent)
        });
      })()`);
        process.stdout.write(`${JSON.stringify(result)}\n`);
        const defaultsAreValid = result.title === "Growth Analyzer"
        && result.plotMode === "Separate"
        && result.separator === "."
        && result.xAxisMode === "sample"
        && result.rateSizePreset === "Single column"
        && result.comparisonMode === "sample"
        && result.comparisonSizePreset === "Single column"
        && result.tukeyGroupMode === "prefix"
        && result.tukeySeparator === "."
        && result.tukeyAlpha === "0.05"
        && result.rateLegendButton
        && result.comparisonLegendButton
        && result.rateExportFormat === "svg"
        && result.comparisonExportFormat === "svg"
        && result.rateExportDpi === "300"
        && result.rateXTickLabelAngle === "0"
        && result.rateExportLayout === "grid"
        && result.rateExportRows === ""
        && result.rateExportColumns === ""
        && result.comparisonExportDpi === "300"
        && result.comparisonMarkerEdgeColor === "#ffffff"
        && result.comparisonMarkerEdgeWidth === "0.8"
        && result.comparisonItemCount === 2
        && result.comparisonCommonXTickInterval === "0.5"
        && result.comparisonODItemYScale === "log"
        && result.comparisonODItemXLabel === "OD time"
        && result.comparisonODItemXTickInterval === "0.25"
        && result.comparisonGlucoseItemXTickInterval === ""
        && result.comparisonGlucoseItemYLabel === "Glucose concentration"
        && result.comparisonGlucoseItemYMax === "12"
        && result.rateItemsUseComparisonCards
        && result.comparisonLegacySelectorRemoved
        && result.rateCombinedYScale === "linear"
        && result.rateItemYScale === "log"
        && result.rateExportButton
        && result.comparisonExportButton
        && result.comparisonBatchOutputApi
        && result.defaultsLoadApi
        && result.defaultsSaveApi
        && result.resultsExportApi
        && result.growthDataSaveApi
        && result.saveDefaultsButton
        && result.saveGrowthDataButton
        && result.exportResultsButton
        && JSON.stringify(result.configSections) === JSON.stringify(['analysis', 'analysis_plot', 'comparison', 'custom_data', 'quality', 'rate_tab', 'timecourse', 'tukey', 'version'])
        && result.startupHasTimecourseSelection === false
        && result.startupHasComparisonSheetSelection === false
        && result.startupHasEnabledSampleSelection === false
        && result.startupHasEnabledItemSelection === false
        && result.customTimeRangeRowCount === 2
        && result.customTimeRangeEnabled === true
        && result.customTimeRangeMin === 0.25
        && result.customTimeRangeMax === 0.75
        && result.sharedA1Color
        && result.rateSampleColorEnabled
        && result.inactiveRateItemColorHidden
        && result.builtInR2Threshold === "0.9"
        && result.currentR2Threshold === "0.99"
        && result.lowR2RowCount === 1
        && result.lowR2CellCount === 1
        && result.comparisonFigureDisabled === false
        && result.rateTransparent === false
        && result.comparisonTransparent === false
        && result.analysisItemCount === 2
        && result.analysisItemHeight <= 20
        && result.analysisSampleCount === 2
        && result.analysisChartCount === 4
        && result.analysisRenderedPlotCount === 4
        && result.analysisUsesSvg
        && result.analysisUsesNaturalSize
        && result.analysisGridColumns === 'repeat(2, max-content)'
        && JSON.stringify(result.analysisCellOrder) === JSON.stringify([['A.1', 'OD'], ['A.1', 'Glucose'], ['A.2', 'OD'], ['A.2', 'Glucose']])
        && result.analysisFillRegions.length === 1
        && result.analysisFillRegions[0].xMin === 0
        && result.analysisFillRegions[0].xMax === 1
        && result.comparisonSheetCount === 2
        && result.comparisonSheetHeight <= 20
        && result.comparisonSampleCount === 2
        && result.comparisonRenderedPlotCount === 2
        && result.comparisonUsesSvg
        && result.comparisonUsesNaturalSize
        && result.rateUsesSvg
        && result.rateUsesNaturalSize
        && result.comparisonODXLabel === 'OD time'
        && result.comparisonODXMax === '1'
        && result.comparisonODYScale === 'log'
        && result.comparisonODYMin === '0.05'
        && result.comparisonGlucoseYScale === 'linear'
        && result.comparisonGlucoseYLabel === 'Glucose concentration'
        && result.comparisonGlucoseYMax === '12'
        && result.comparisonODXTickInterval === '0.25'
        && result.comparisonGlucoseXTickInterval === '0.5'
        && result.fitHeaders.includes("Fit slope")
        && result.fitHeaders.includes("Intercept")
        && result.fitHeaders.includes("R²")
        && result.fitHeaders.includes("Slope SE")
        && result.fitHeaders.includes("Fit time")
        && result.fitCells.includes("Insufficient points");
        clearTimeout(smokeTimeout);
        app.exit(defaultsAreValid ? 0 : 1);
      } catch (error) {
        clearTimeout(smokeTimeout);
        process.stderr.write(`Smoke test failed: ${error.stack || error.message}\n`);
        app.exit(1);
      }
    });
  }
  win.webContents.once("did-finish-load", () => {
    rendererReady = true;
    flushGrowthDataOpen();
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  return win;
}

ipcMain.handle("workbook:open", async () => {
  const result = await dialog.showOpenDialog({
    title: "Open growth-analysis data",
    properties: ["openFile"],
    filters: FileOpenModel.openDataFilters(),
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle("analysis:run", (_event, request) => callPython(request));

ipcMain.handle("config:save", async (_event, contents) => {
  const result = await dialog.showSaveDialog({
    title: "Save plot configuration",
    defaultPath: "plot-config.json",
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, contents, "utf8");
  return result.filePath;
});

ipcMain.handle("config:open", async () => {
  const result = await dialog.showOpenDialog({
    title: "Load plot configuration",
    properties: ["openFile"],
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return { path: result.filePaths[0], contents: await fs.readFile(result.filePaths[0], "utf8") };
});

ipcMain.handle("defaults:load", async () => {
  if (process.env.GROWTH_ANALYZER_SMOKE_TEST === "1") return null;
  const filepath = defaultsPath();
  try {
    const contents = await fs.readFile(filepath, "utf8");
    validatedConfigContents(contents);
    return { path: filepath, contents };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
});

ipcMain.handle("defaults:save", async (_event, contents) => {
  const filepath = defaultsPath();
  const normalized = validatedConfigContents(contents);
  await fs.mkdir(path.dirname(filepath), { recursive: true });
  await fs.writeFile(filepath, normalized, "utf8");
  return filepath;
});

ipcMain.handle("results:export", async (_event, payload) => {
  const filepath = String(payload?.filepath || "").trim();
  if (!filepath) throw new Error("Open a workbook before exporting results.");
  const result = await dialog.showSaveDialog({
    title: "Export analysis results (.xlsx + .growthdata)",
    defaultPath: FileOpenModel.resultsExportDefaultPath(filepath),
    filters: [{ name: "Excel workbook", extensions: ["xlsx"] }],
  });
  if (result.canceled || !result.filePath) return null;
  const exported = await callPython({
    command: "export_results",
    ...payload,
    filepath,
    output_path: result.filePath,
  });
  return exported.export;
});

ipcMain.handle("growthdata:save", async (_event, payload) => {
  const filepath = String(payload?.filepath || "").trim();
  if (!filepath) throw new Error("Open a workbook before saving Growth Analyzer data.");

  let outputPath = FileOpenModel.growthDataOverwritePath(filepath);
  if (!outputPath) {
    const result = await dialog.showSaveDialog({
      title: "Save Growth Analyzer data",
      defaultPath: FileOpenModel.growthDataSaveDefaultPath(filepath),
      filters: [{ name: "Growth Analyzer data", extensions: ["growthdata"] }],
    });
    if (result.canceled || !result.filePath) return null;
    outputPath = result.filePath;
    if (path.extname(outputPath).toLowerCase() !== ".growthdata") {
      outputPath += ".growthdata";
    }
  }

  const saved = await callPython({
    command: "save_growthdata",
    ...payload,
    filepath,
    output_path: outputPath,
  });
  return saved.save;
});

ipcMain.handle("figure:save", async (_event, payload) => {
  const extension = payload.format === "png" ? "png" : "svg";
  const defaultName = String(payload.defaultName || "rate-figure").replace(/[^a-zA-Z0-9_-]/g, "_");
  const result = await dialog.showSaveDialog({
    title: "Export figure",
    defaultPath: `${defaultName}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (result.canceled || !result.filePath) return null;
  const data = payload.format === "png"
    ? Buffer.from(payload.data.replace(/^data:image\/png;base64,/, ""), "base64")
    : payload.data;
  await fs.writeFile(result.filePath, data, payload.format === "png" ? undefined : "utf8");
  return result.filePath;
});

ipcMain.handle("legend:save", async (_event, payload) => {
  const defaultName = String(payload.defaultName || "legend").replace(/[^a-zA-Z0-9_-]/g, "_");
  const result = await dialog.showSaveDialog({
    title: "Export legend",
    defaultPath: `${defaultName}.svg`,
    filters: [
      { name: "SVG", extensions: ["svg"] },
      { name: "PNG", extensions: ["png"] },
    ],
  });
  if (result.canceled || !result.filePath) return null;
  const extension = path.extname(result.filePath).toLowerCase();
  const isPng = extension === ".png";
  const data = isPng
    ? Buffer.from(payload.png.replace(/^data:image\/png;base64,/, ""), "base64")
    : payload.svg;
  await fs.writeFile(result.filePath, data, isPng ? undefined : "utf8");
  return result.filePath;
});

ipcMain.handle("output:save", async (_event, payload) => {
  const { format, defaultName, data } = normalizedOutput(payload);
  const result = await dialog.showSaveDialog({
    title: payload.title || "Export matplotlib output",
    defaultPath: FileOpenModel.figureExportDefaultPath(
      payload.filepath,
      `${defaultName}.${format}`,
    ),
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, data);
  return result.filePath;
});

ipcMain.handle("outputs:save", async (_event, payload) => {
  const files = Array.isArray(payload.files) ? payload.files : [];
  if (!files.length) return [];
  const result = await dialog.showOpenDialog({
    title: payload.title || "Export matplotlib outputs",
    defaultPath: FileOpenModel.openDataDirectory(payload.filepath) || undefined,
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return [];
  const directory = result.filePaths[0];
  const savedPaths = [];
  for (const file of files) {
    const { format, defaultName, data } = normalizedOutput(file);
    const outputPath = await availableOutputPath(directory, defaultName, format);
    await fs.writeFile(outputPath, data);
    savedPaths.push(outputPath);
  }
  return savedPaths;
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv, workingDirectory) => {
    const filepath = FileOpenModel.growthDataPathFromArgs(argv, workingDirectory);
    if (filepath) queueGrowthDataOpen(filepath);
  });

  app.on("open-file", (event, filepath) => {
    if (queueGrowthDataOpen(filepath)) event.preventDefault();
  });

  app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
