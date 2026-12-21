const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { checkBackend } = require("../../scripts/check-backend");

test("backend check exercises the frozen executable, not the development Python", async () => {
  const directory = path.resolve("build", "test-backend");
  await checkBackend(directory, async (command, request, options) => {
    assert.equal(command.executable, path.join(directory, "growth-analyzer-backend.exe"));
    assert.deepEqual(command.args, []);
    assert.equal(command.cwd, directory);
    assert.equal(request.command, "render_timecourse");
    assert.ok(request.series[0].points.length > 1);
    assert.equal(options.timeoutMs, 60000);
    return { figure: { renderer: "matplotlib", svg: "<svg></svg>" } };
  });
});

test("missing runtime libraries stop packaging", async () => {
  await assert.rejects(
    checkBackend("missing-backend", async () => { throw new Error("No module named 'numpy._core._multiarray_umath'"); }),
    /numpy\._core\._multiarray_umath/,
  );
});

test("an empty or invalid backend response stops packaging", async () => {
  for (const response of [null, {}, { figure: { svg: "<svg/>" } }, { figure: { renderer: "matplotlib", svg: "" } }]) {
    await assert.rejects(checkBackend("invalid-backend", async () => response), /did not return/);
  }
});
