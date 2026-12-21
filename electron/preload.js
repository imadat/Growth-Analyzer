const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("growthAnalyzer", {
  openWorkbook: () => ipcRenderer.invoke("workbook:open"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onOpenGrowthData: (callback) => {
    const listener = (_event, filepath) => callback(filepath);
    ipcRenderer.on("growthdata:open", listener);
    return () => ipcRenderer.removeListener("growthdata:open", listener);
  },
  runAnalysis: (request) => ipcRenderer.invoke("analysis:run", request),
  saveConfig: (contents) => ipcRenderer.invoke("config:save", contents),
  openConfig: () => ipcRenderer.invoke("config:open"),
  loadDefaults: () => ipcRenderer.invoke("defaults:load"),
  saveDefaults: (contents) => ipcRenderer.invoke("defaults:save", contents),
  exportResults: (payload) => ipcRenderer.invoke("results:export", payload),
  saveGrowthData: (payload) => ipcRenderer.invoke("growthdata:save", payload),
  saveFigure: (payload) => ipcRenderer.invoke("figure:save", payload),
  saveLegend: (payload) => ipcRenderer.invoke("legend:save", payload),
  saveOutput: (payload) => ipcRenderer.invoke("output:save", payload),
  saveOutputs: (payload) => ipcRenderer.invoke("outputs:save", payload),
});
