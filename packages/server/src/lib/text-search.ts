import type { DatabaseSync } from "node:sqlite";

/**
 * Substring search that ignores letter case (fix-search-cyrillic-case). SQLite's `LIKE … COLLATE NOCASE` folds only the
 * 26 ASCII letters, so a query with any other character goes through `sf_fold`. An ASCII query keeps the built-in
 * comparison: it gives the same answer and is many times faster than a call into JavaScript for every row.
 */

/** Independent of the server's locale: the same query gives the same answer everywhere. */
export function foldText(text: string): string {
  return text.toLowerCase();
}

/**
 * Registers `sf_fold(text)` on a connection. Use it in queries only, never in the schema (index, trigger, generated
 * column): a program that opens the file without this function could not read such a database.
 */
export function registerTextSearch(db: DatabaseSync): void {
  db.function("sf_fold", { deterministic: true }, (value) =>
    typeof value === "string" ? foldText(value) : null,
  );
}

const isAscii = (text: string): boolean => /^[\0-\x7f]*$/.test(text);

/** `%`, `_` and `\` are ordinary characters of a query. */
function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** SQL condition "one of the columns contains `q`". `columns` are names written in the code, never input. */
export function textMatch(columns: string[], q: string): { sql: string; params: string[] } {
  const ascii = isAscii(q);
  const test = (column: string) =>
    ascii ? `${column} LIKE ? ESCAPE '\\' COLLATE NOCASE` : `instr(sf_fold(${column}), ?) > 0`;
  const param = ascii ? `%${escapeLike(q)}%` : foldText(q);
  return { sql: `(${columns.map(test).join(" OR ")})`, params: columns.map(() => param) };
}
