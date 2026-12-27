// usage-not-assessed: the migration adds to a database that already holds reports without reading them differently, and
// the low_transfer window takes its rate, uses and reporters from assessed reports only.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, openDatabase } from "../src/db.ts";
import { computeCappedTransfer } from "../src/lifecycle/policy.ts";
import { makeConfig } from "./helpers.ts";

const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");
const MINE = "0067_usage_not_assessed.sql";

/** A database as the previous release left it: every migration before this one, marked as applied. */
function previousRelease(dataDir: string) {
  const db = openDatabase(dataDir);
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  for (const file of fs.readdirSync(MIGRATIONS).sort()) {
    if (!/^\d{4}_.+\.sql$/u.test(file) || file >= MINE) continue;
    db.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf8"));
    db.prepare("INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)").run(
      Number(file.slice(0, 4)),
      file,
      "2026-12-01T00:00:00.000Z",
    );
  }
  return db;
}

test("migration: stored reports stay assessed, counters stay, a contradictory row is refused", () => {
  const { dataDir, cleanup } = makeConfig();
  const db = previousRelease(dataDir);
  try {
    db.exec("PRAGMA foreign_keys = OFF");
    const insert = db.prepare(
      `INSERT INTO artifact_usage_reports (artifact_id, version, reporter, uses, helped, source, report_id, reported_at, basis)
       VALUES ('a1', '1.0.0', 'alice', ?, ?, 'api', ?, '2026-12-01T00:00:00.000Z', ?)`,
    );
    insert.run(10, 7, "old-1", null);
    insert.run(1, 0, "old-0", "loaded");
    insert.run(3, 3, "old-a", "assigned");
    const columns = (table: string) =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (c) => c.name,
      );
    const reportsBefore = db
      .prepare("SELECT * FROM artifact_usage_reports ORDER BY id")
      .all() as Array<Record<string, unknown>>;
    const versionColumns = columns("artifact_versions");
    const reportColumns = columns("artifact_usage_reports");

    migrate(db);

    assert.deepEqual(columns("artifact_versions"), [...versionColumns, "unassessed_count"]);
    assert.deepEqual(columns("artifact_usage_reports"), [...reportColumns, "assessed"]);
    const after = db.prepare("SELECT * FROM artifact_usage_reports ORDER BY id").all();
    assert.deepEqual(
      after.map((r) => ({ ...r })),
      reportsBefore.map((r) => ({ ...r, assessed: 1 })),
      "every stored report is assessed, nothing else changed",
    );
    const add = (helped: number, assessed: number) =>
      db
        .prepare(
          `INSERT INTO artifact_usage_reports (artifact_id, version, reporter, uses, helped, source, reported_at, assessed)
           VALUES ('a1', '1.0.0', 'bob', 2, ?, 'api', '2026-12-02T00:00:00.000Z', ?)`,
        )
        .run(helped, assessed);
    add(0, 0);
    assert.throws(() => add(1, 0), /CHECK/, "not assessed together with helped > 0");
    assert.throws(() => add(0, 2), /CHECK/);
  } finally {
    db.close();
    cleanup();
  }
});

test("low_transfer: unassessed reports are uses and reporters, but not of the rule", () => {
  const t = computeCappedTransfer(
    [
      { reporter: "r1", uses: 20, helped: 0 },
      { reporter: "r2", uses: 20, helped: 0 },
      { reporter: "r3", uses: 50, helped: null },
    ],
    20,
    3,
  );
  assert.deepEqual(
    [t.uses, t.reporters, t.assessed_uses, t.assessed_reporters, t.rate, t.applies],
    [60, 3, 40, 2, 0, false],
  );
});

test("low_transfer: only unassessed reports give no rate", () => {
  const t = computeCappedTransfer(
    ["r1", "r2", "r3", "r4"].map((reporter) => ({ reporter, uses: 100, helped: null })),
    20,
    3,
  );
  assert.deepEqual([t.uses, t.reporters, t.rate, t.applies], [80, 4, null, false]);
});

test("low_transfer: one person's unassessed uses do not dilute their assessed ones", () => {
  const t = computeCappedTransfer(
    ["r1", "r2", "r3"].flatMap((reporter) => [
      { reporter, uses: 10, helped: 10 },
      { reporter, uses: 1000, helped: null },
    ]),
    20,
    3,
  );
  assert.deepEqual([t.uses, t.assessed_uses, t.rate, t.applies], [60, 30, 1, true]);
});
