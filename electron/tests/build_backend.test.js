const test = require("node:test");
const assert = require("node:assert/strict");
const { renameWithRetry, RENAME_TIMEOUT_MS } = require("../../scripts/build-backend");

function fakeClock() {
  let time = 0;
  const pauses = [];
  return {
    pauses,
    now: () => time,
    wait: async (ms) => {
      pauses.push(ms);
      time += ms;
    },
  };
}

function lockError(code = "EPERM") {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
}

test("a backend locked by Dropbox or antivirus is moved once the lock is released", async () => {
  const clock = fakeClock();
  const messages = [];
  const calls = [];
  await renameWithRetry("staged", "output", {
    rename: async (source, destination) => {
      calls.push([source, destination]);
      if (calls.length <= 3) throw lockError();
    },
    now: clock.now,
    wait: clock.wait,
    log: (message) => messages.push(message),
  });
  assert.deepEqual(calls, Array(4).fill(["staged", "output"]));
  assert.deepEqual(clock.pauses, [250, 500, 1000]);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /staged is in use by another process/);
});

test("the default retry window outlasts a lock held for almost two minutes", async () => {
  const clock = fakeClock();
  await renameWithRetry("staged", "output", {
    rename: async () => {
      if (clock.now() < 110000) throw lockError();
    },
    now: clock.now,
    wait: clock.wait,
    log: () => {},
  });
  assert.ok(clock.now() >= 110000);
  assert.ok(RENAME_TIMEOUT_MS >= 120000);
});

test("a lock that outlasts the retry window still stops the build", async () => {
  const clock = fakeClock();
  await assert.rejects(
    renameWithRetry("staged", "output", {
      rename: async () => { throw lockError("EBUSY"); },
      timeoutMs: 20000,
      now: clock.now,
      wait: clock.wait,
      log: () => {},
    }),
    { code: "EBUSY" },
  );
  assert.deepEqual(clock.pauses, [250, 500, 1000, 2000, 4000, 5000, 5000]);
  assert.ok(clock.now() <= 20000);
});

test("errors other than a lock are reported without waiting", async () => {
  const clock = fakeClock();
  let calls = 0;
  await assert.rejects(
    renameWithRetry("missing", "output", {
      rename: async () => {
        calls += 1;
        throw Object.assign(new Error("no such file or directory"), { code: "ENOENT" });
      },
      now: clock.now,
      wait: clock.wait,
      log: () => {},
    }),
    { code: "ENOENT" },
  );
  assert.equal(calls, 1);
  assert.deepEqual(clock.pauses, []);
});
