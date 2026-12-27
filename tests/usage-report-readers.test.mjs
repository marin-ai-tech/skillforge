// fix-lifecycle-assigned-reports, step 8 of the bug-fix protocol: the class of defect. A usage report assigned to sdlc
// roles (basis `assigned`) does not prove the skill was applied (decision of usage-report-basis), but a reader of
// `artifact_usage_reports` that forgets the basis counts it as use — #220 was three such readers in the lifecycle.
// Every SQL string of the server that SELECTs from the table must name `basis`, or be listed here with the reason why
// every basis counts. A new reader fails this test until someone decides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "./lib/client.mjs";

const SRC = join(ROOT, "packages", "server", "src");

/** `file` (relative to packages/server/src, forward slashes) + a fragment of the query → why the basis does not matter. */
const EVERY_BASIS = [
  ["evidence/usage.ts", "WHERE reporter = ? AND report_id = ?", "idempotency: a report key is unique per reporter whatever its basis"],
  ["evidence/usage.ts", "WHERE reporter = ? AND artifact_id = ? AND reported_at >= ?", "the daily limit counts every report a person sends"],
  ["evidence/my-usage.ts", "SELECT version FROM artifact_usage_reports", "the version a person last reported for, whatever the basis"],
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return name.endsWith(".ts") ? [full] : [];
  });
}

/** String literals (backtick, double or single quotes) of a source file. */
function literals(text) {
  return [...text.matchAll(/`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g)].map((m) => m[0]);
}

test("every SELECT from artifact_usage_reports names basis or is listed with a reason", () => {
  const unlisted = [];
  let readers = 0;
  for (const file of files(SRC)) {
    const rel = relative(SRC, file).split("\\").join("/");
    for (const lit of literals(readFileSync(file, "utf8"))) {
      if (!lit.includes("artifact_usage_reports") || !/\bSELECT\b/i.test(lit)) continue;
      readers++;
      if (/\bbasis\b/.test(lit)) continue;
      if (EVERY_BASIS.some(([f, fragment]) => f === rel && lit.includes(fragment))) continue;
      unlisted.push(`${rel}: ${lit.replace(/\s+/g, " ").slice(0, 120)}`);
    }
  }
  assert.ok(readers >= 6, `the scan found ${readers} readers; it must see the known ones`);
  assert.deepEqual(unlisted, [], "a reader that ignores the report basis");
});

// usage-not-assessed: a use may come without an assessment (`helped: null`, stored as helped 0 + assessed 0). A query that
// takes `help_count` or `helped` without the matching `unassessed_count` or `assessed` reads such a use as «did not help».
test("every query that reads help_count or helped also names the unassessed uses", () => {
  const forgetful = [];
  let readers = 0;
  for (const file of files(SRC)) {
    const rel = relative(SRC, file).split("\\").join("/");
    for (const lit of literals(readFileSync(file, "utf8"))) {
      if (!/\bSELECT\b/.test(lit)) continue;
      for (const [counter, pair] of [["help_count", "unassessed_count"], ["helped", "assessed"]]) {
        const reads = counter === "helped" ? lit.includes("artifact_usage_reports") && /\bhelped\b/.test(lit) : lit.includes(counter);
        if (!reads) continue;
        readers++;
        if (!new RegExp(`\\b${pair}\\b`).test(lit)) forgetful.push(`${rel}: ${lit.replace(/\s+/g, " ").slice(0, 120)}`);
      }
    }
  }
  assert.ok(readers >= 8, `the scan found ${readers} readers; it must see the known ones`);
  assert.deepEqual(forgetful, [], "a reader that takes an unassessed use for «did not help»");
});

test("every listed exception still exists (a stale entry hides nothing)", () => {
  for (const [f, fragment] of EVERY_BASIS) {
    const text = readFileSync(join(SRC, ...f.split("/")), "utf8");
    assert.ok(text.includes(fragment), `${f}: "${fragment}" is gone; remove the entry`);
  }
});
