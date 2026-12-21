const { spawn } = require("node:child_process");

function runPython(command, request, { timeoutMs = 180000, spawnProcess = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, MPLBACKEND: "Agg", PYTHONIOENCODING: "utf-8" },
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      // Settle immediately: descendants can keep the stdio pipes open after kill.
      finish(new Error(`Python ${request.command || "request"} timed out after ${timeoutMs / 1000}s.${stderr ? `\n${stderr}` : ""}`));
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-16000); });
    child.on("error", (error) => finish(new Error(`Python could not start: ${error.message}`)));
    child.stdin.on("error", (error) => {
      finish(new Error(`Python request could not be sent: ${error.message}`));
      child.kill();
    });
    child.on("close", (code) => {
      if (settled) return;
      try {
        const response = JSON.parse(stdout);
        if (!response.ok) finish(new Error(response.details || response.error || "Analysis failed"));
        else if (code !== 0) finish(new Error(stderr || `Python exited with code ${code}`));
        else finish(null, response.result);
      } catch (error) {
        finish(new Error(stderr || stdout || `Python exited with code ${code}: ${error.message}`));
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

module.exports = { runPython };
