import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BUILD = join(ROOT, "scripts", "build-directory.mjs");
const IMPORT = join(ROOT, "scripts", "import-source.mjs");

const OSM_FIXTURE = {
  state: "OR",
  osmTimestamp: "2026-12-04T00:00:00Z",
  elements: [
    {
      type: "node",
      id: 101,
      lat: 45.52,
      lon: -122.68,
      tags: {
        shop: "books",
        name: "Cedar Books",
        "addr:city": "Portland",
        "addr:state": "OR",
        website: "https://cedar.example",
      },
    },
  ],
};

const CEDAR_SOURCE = {
  id: "caliba-row-cedar",
  name: "Cedar Books",
  lat: 45.5201,
  lon: -122.68,
  city: "Portland",
  state: "OR",
  website: "https://cedar.example",
  email: "hi@cedar.example",
  isIndie: 1,
};

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), "bookloop-build-"));
  mkdirSync(join(dir, "data", "osm-us"), { recursive: true });
  mkdirSync(join(dir, "data", "extra-sources"), { recursive: true });
  writeFileSync(join(dir, "data", "osm-us", "US-ALL.json"), JSON.stringify(OSM_FIXTURE));
  return dir;
}

function writeSource(dir, records) {
  writeFileSync(
    join(dir, "data", "extra-sources", "caliba.json"),
    JSON.stringify({
      source: "caliba",
      label: "CALIBA test list",
      sourceUrl: "https://www.caliba.org/members",
      license: "Permission for this test only",
      checkedAt: "2026-12-04",
      records,
    }),
  );
}

function runBuild(dir) {
  return spawnSync(process.execPath, [BUILD, "--allow-shrink"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
}

test("imports a supplemental CSV and builds it through the real pipeline", () => {
  const dir = makeFixture();
  try {
    const csvPath = join(dir, "caliba.csv");
    writeFileSync(
      csvPath,
      [
        "name,address,city,state,zip,lat,lon,website,email,is_indie,id",
        "Cedar Books,1 Main St,Portland,OR,97201,45.5201,-122.68,https://cedar.example,hi@cedar.example,1,cedar-1",
        "Elm Books,2 Oak St,Portland,OR,97202,45.62,-122.70,,hi@elm.example,1,elm-1",
      ].join("\n"),
    );
    const imported = spawnSync(
      process.execPath,
      [
        IMPORT,
        `--file=${csvPath}`,
        "--name=caliba",
        "--label=CALIBA test list",
        "--source-url=https://www.caliba.org/members",
        "--license=Permission for this test only",
        "--checked-at=2026-12-04",
      ],
      { cwd: dir, encoding: "utf8", timeout: 30_000 },
    );
    assert.equal(imported.status, 0, `${imported.stderr}\n${imported.stdout}`);
    assert.match(imported.stdout, /Imported 2 of 2 rows/);

    const result = runBuild(dir);
    assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);

    const records = JSON.parse(readFileSync(join(dir, "data", "us-bookstores.json"), "utf8"));
    const cedar = records.find((record) => record.name === "Cedar Books");
    assert.ok(cedar, "the merged Cedar Books record is missing");
    assert.equal(cedar.email, "hi@cedar.example");
    assert.equal(cedar.emailSource, "source:caliba");
    assert.equal(cedar.mergedCount, 2);
    assert.deepEqual(cedar.source.split("+").sort(), ["caliba", "osm"]);

    const elm = records.find((record) => record.name === "Elm Books");
    assert.ok(elm, "the supplemental-only Elm Books record is missing");
    assert.equal(elm.source, "caliba");
    assert.equal(elm.emailSource, "source:caliba");

    const report = readFileSync(join(dir, "data", "us-bookstores-report.md"), "utf8");
    assert.match(report, /Sourced from a supplemental directory: 2/);
    assert.match(report, /Supplemental-only records \(not matched to OSM or Overture\): 1/);
    assert.match(
      report,
      /\| caliba \| CALIBA test list \| 2 \| 2026-12-04 \| Permission for this test only \|/,
    );
    assert.match(result.stdout, /supplemental 2 \(1 only\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails the build when a supplemental record bypasses field validation", () => {
  const dir = makeFixture();
  try {
    writeSource(dir, [{ ...CEDAR_SOURCE, website: "javascript:alert(1)" }]);
    const result = runBuild(dir);
    assert.equal(result.status, 1, `${result.stderr}\n${result.stdout}`);
    assert.match(result.stderr, /record caliba-row-cedar has an invalid website URL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
