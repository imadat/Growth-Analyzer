const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const packageConfig = require(path.resolve(__dirname, "..", "..", "package.json"));

test("Windows installer registers the growthdata file association", () => {
  const association = packageConfig.build.fileAssociations.find(
    (entry) => entry.ext === "growthdata",
  );

  assert.deepEqual(association, {
    ext: "growthdata",
    name: "Growth Analyzer Data",
    description: "Growth Analyzer data archive",
    icon: "icon.ico",
  });
  assert.equal(packageConfig.build.win.target, "nsis");
  assert.equal(packageConfig.build.nsis.perMachine, true);
});

test("packaged backend includes every matplotlib output backend", () => {
  const spec = fs.readFileSync(
    path.resolve(__dirname, "..", "..", "growth-analyzer-backend.spec"),
    "utf8",
  );
  for (const backend of ["backend_agg", "backend_svg", "backend_pdf", "backend_ps"]) {
    assert.match(spec, new RegExp(`matplotlib\\.backends\\.${backend}`));
  }
});
