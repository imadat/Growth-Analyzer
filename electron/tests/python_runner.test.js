const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { runPython } = require("../python_runner");

const command = { executable: "python", args: [], cwd: "." };
function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.kill = () => { child.killed = true; };
  return child;
}

test("returns UTF-8 JSON from the backend", async () => {
  const child = fakeChild();
  const result = runPython(command, { command: "render_timecourse" }, {
    spawnProcess: (_exe, _args, options) => {
      assert.equal(options.env.MPLBACKEND, "Agg");
      return child;
    },
  });
  child.stdout.write(JSON.stringify({ ok: true, result: { label: "対照" } }));
  child.emit("close", 0);
  assert.deepEqual(await result, { label: "対照" });
});

test("a stalled backend rejects even when kill does not close its pipes", async () => {
  const child = fakeChild();
  const result = runPython(command, { command: "render_timecourse" }, {
    timeoutMs: 10, spawnProcess: () => child,
  });
  await assert.rejects(result, /render_timecourse timed out/);
  assert.equal(child.killed, true);
  child.emit("close", 1);
});

test("a backend that closes stdin early rejects instead of hanging", async () => {
  const child = fakeChild();
  const result = runPython(command, {}, { spawnProcess: () => child });
  child.stdin.emit("error", new Error("EPIPE"));
  await assert.rejects(result, /EPIPE/);
  assert.equal(child.killed, true);
});

test("reports backend tracebacks and bootloader failures", async () => {
  for (const traceback of [true, false]) {
    const child = fakeChild();
    const result = runPython(command, {}, { spawnProcess: () => child });
    if (traceback) child.stdout.write(JSON.stringify({ ok: false, error: "failed", details: "Traceback: missing font" }));
    else child.stderr.write("Failed to load Python DLL");
    child.emit("close", 1);
    await assert.rejects(result, traceback ? /Traceback: missing font/ : /Failed to load Python DLL/);
  }
});
