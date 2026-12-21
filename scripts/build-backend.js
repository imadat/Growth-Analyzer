const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { checkBackend } = require("./check-backend");

const root = path.resolve(__dirname, "..");

async function pythonCommand() {
  if (process.env.GROWTH_ANALYZER_PYTHON) {
    return { executable: process.env.GROWTH_ANALYZER_PYTHON, args: [] };
  }
  const local = path.join(root, ".venv", "Scripts", "python.exe");
  try {
    await fs.access(local);
    return { executable: local, args: [] };
  } catch {
    return { executable: "poetry", args: ["run", "python"] };
  }
}

function run(executable, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: root, env, windowsHide: true, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Backend build failed (exit ${code}). Installer generation stopped.`));
    });
  });
}

async function buildBackend() {
  const buildRoot = path.join(root, "build");
  await fs.mkdir(buildRoot, { recursive: true });
  const staging = await fs.mkdtemp(path.join(buildRoot, "backend-stage-"));
  const python = await pythonCommand();
  // Build in a fresh directory so a failed COLLECT cannot damage the last good backend.
  await run(python.executable, [
    ...python.args, "-m", "PyInstaller", "--noconfirm", "--clean",
    "--distpath", path.join(staging, "dist"),
    "--workpath", path.join(staging, "work"),
    path.join(root, "growth-analyzer-backend.spec"),
  ], { ...process.env, PYINSTALLER_CONFIG_DIR: path.join(buildRoot, "pyinstaller-cache") });
  await promoteBackend(staging);
}

// Dropbox, antivirus scanners and the search indexer can keep a freshly built
// backend open for minutes, so a locked move is retried before the build fails.
const RENAME_TIMEOUT_MS = 3 * 60 * 1000;
const RENAME_MAX_PAUSE_MS = 5000;
const LOCKED_RENAME_ERRORS = new Set(["EPERM", "EACCES", "EBUSY"]);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithRetry(source, destination, {
  rename = fs.rename,
  timeoutMs = RENAME_TIMEOUT_MS,
  wait = delay,
  now = Date.now,
  log = console.log,
} = {}) {
  const deadline = now() + timeoutMs;
  let pause = 250;
  let announced = false;
  for (;;) {
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      if (!LOCKED_RENAME_ERRORS.has(error.code) || now() + pause > deadline) throw error;
      if (!announced) {
        log(`${source} is in use by another process (for example Dropbox or antivirus); `
          + `retrying the move for up to ${Math.round(timeoutMs / 1000)} s...`);
        announced = true;
      }
      await wait(pause);
      pause = Math.min(pause * 2, RENAME_MAX_PAUSE_MS);
    }
  }
}

async function promoteBackend(staging) {
  const stagedBackend = path.join(staging, "dist", "growth-analyzer-backend");
  await checkBackend(stagedBackend);

  const output = path.join(root, "build", "python", "growth-analyzer-backend");
  const backup = path.join(staging, "previous-backend");
  await fs.mkdir(path.dirname(output), { recursive: true });
  let backedUp = false;
  try {
    await renameWithRetry(output, backup);
    backedUp = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await renameWithRetry(stagedBackend, output);
  } catch (error) {
    if (backedUp) await renameWithRetry(backup, output);
    throw error;
  }
  console.log(`Verified backend ready: ${output}`);
  try {
    await fs.rm(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    console.warn(`Build succeeded; temporary files are still in ${staging}.`);
  }
}

module.exports = { buildBackend, promoteBackend, renameWithRetry, RENAME_TIMEOUT_MS };

if (require.main === module) {
  buildBackend().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
