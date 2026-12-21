const path = require("node:path");
const { runPython } = require("../electron/python_runner");

async function checkBackend(directory, runner = runPython) {
  const command = {
    executable: path.join(directory, "growth-analyzer-backend.exe"),
    args: [],
    cwd: directory,
  };
  const result = await runner(command, {
    command: "render_timecourse",
    series: [{ name: "Build check", points: [{ x: 0, y: 1 }, { x: 1, y: 2 }] }],
    config: { includePngPreview: false, includeLegendPreview: false },
  }, { timeoutMs: 60000 });
  if (result?.figure?.renderer !== "matplotlib" || !result.figure.svg?.includes("<svg")) {
    throw new Error("Packaged backend did not return a matplotlib figure.");
  }
  console.log(`Backend runtime check passed: ${directory}`);
}

// electron-builder runs this after copying extraResources, before creating NSIS.
async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  await checkBackend(path.join(context.appOutDir, "resources", "backend"));
}

module.exports = afterPack;
module.exports.checkBackend = checkBackend;

if (require.main === module) {
  const directory = path.resolve(process.argv[2] || "build/python/growth-analyzer-backend");
  checkBackend(directory).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
