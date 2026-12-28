import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { foldText, registerTextSearch, textMatch } from "../src/lib/text-search.ts";

function base(rows: Array<[string, string | null]>): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  registerTextSearch(db);
  db.exec("CREATE TABLE t (name TEXT, description TEXT)");
  for (const row of rows) db.prepare("INSERT INTO t VALUES (?, ?)").run(...row);
  return db;
}

const names = (db: DatabaseSync, where: { sql: string; params: string[] }) =>
  db
    .prepare(`SELECT name FROM t WHERE ${where.sql} ORDER BY name`)
    .all(...where.params)
    .map((r) => r.name);

const ROWS: Array<[string, string | null]> = [
  ["pdf-tools", "Reads PDF files"],
  ["pdf_notes", "100% of the notes"],
  ["win-paths", "C:\\Work\\Docs"],
  ["no-text", null],
];

test("an ASCII query: the built-in comparison and the folded one give the same rows", () => {
  const db = base(ROWS);
  const folded = (q: string) => ({
    sql: "(instr(sf_fold(name), ?) > 0 OR instr(sf_fold(description), ?) > 0)",
    params: [foldText(q), foldText(q)],
  });
  const expected: Record<string, string[]> = {
    pdf: ["pdf-tools", "pdf_notes"],
    PDF: ["pdf-tools", "pdf_notes"],
    "PDF files": ["pdf-tools"],
    "%": ["pdf_notes"],
    _: ["pdf_notes"],
    "\\": ["win-paths"],
    "\\work\\": ["win-paths"],
    "pdf%tools": [],
    absent: [],
  };
  for (const [q, rows] of Object.entries(expected)) {
    assert.deepEqual(names(db, textMatch(["name", "description"], q)), rows, `built-in ${q}`);
    assert.deepEqual(names(db, folded(q)), rows, `folded ${q}`);
  }
});

test("a query beyond ASCII ignores letter case and stays literal; an empty column is not an error", () => {
  const db = base([
    ...ROWS,
    ["umlaut", "\u00dcbung 100%"],
    ["greek", "\u0394\u03bf\u03ba\u03b9\u03bc\u03ae"],
  ]);
  const find = (q: string) => names(db, textMatch(["name", "description"], q));
  assert.deepEqual(find("\u00fcbung"), ["umlaut"]);
  assert.deepEqual(find("\u00dcBUNG 100%"), ["umlaut"]);
  assert.deepEqual(find("\u00fcb_ng"), []);
  assert.deepEqual(find("\u00fcbung%"), []);
  assert.deepEqual(find("\u0394\u039f\u039a\u0399\u039c\u0389"), ["greek"]);
});
