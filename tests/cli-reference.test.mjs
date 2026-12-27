// docs/en/23-cli-reference.md promises every command with its options. The oracle is the CLI itself: the test walks the
// tree of `--help` and requires a section for each command and a mention of each option. Requires `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const DOC = readFileSync(join(ROOT, "docs", "en", "23-cli-reference.md"), "utf8");
/** Described once at the top of the page. */
const SHARED = new Set(["--url", "--token", "--profile", "--json", "--no-color", "--help"]);

function help(path) {
  const r = spawnSync(process.execPath, [CLI, ...path, "--help"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, `skillforge ${path.join(" ")} --help: ${r.stderr}`);
  return r.stdout;
}

/** First words of the two-space-indented lines under a heading of the help text. */
function names(text, heading) {
  const at = text.indexOf(`\n${heading}:`);
  if (at === -1) return [];
  const block = text.slice(at + 1).split("\n\n")[0];
  return [...block.matchAll(/^ {2}((?:-\w, )?-{0,2}[a-z][a-z0-9-]*)/gm)].map((m) => m[1].replace(/^-\w, /, ""));
}

/** Commands that do something themselves: `[path, options]`. A bare group (`profile`, `pack`) only lists others. */
function commands(path = []) {
  const text = help(path);
  const subs = names(text, "Commands").filter((n) => n !== "help");
  const options = names(text, "Options").filter((o) => o !== "--help");
  const own = path.length && (options.length || !subs.length) ? [[path.join(" "), options]] : [];
  return [...own, ...subs.flatMap((n) => commands([...path, n]))];
}

let tree;
const allCommands = () => (tree ??= commands());

const section = (name) => DOC.split(`\n### \`${name}\`\n`)[1]?.split(/\n##/)[0];

test("the CLI reference has every command with every option", () => {
  assert.ok(existsSync(CLI), "build required: npm run build");
  const all = allCommands();
  assert.ok(all.length > 60, `too few commands found: ${all.length}`);
  const missing = [];
  for (const [name, options] of all) {
    const text = section(name);
    if (!text) missing.push(name);
    else
      for (const o of options)
        if (!SHARED.has(o) && !new RegExp(`\\| \`${o}(?![a-z0-9-])`).test(text)) missing.push(`${name} ${o}`);
  }
  assert.deepEqual(missing, []);
});

test("the CLI reference names no command that the CLI does not have", () => {
  const real = new Set(allCommands().map(([name]) => name));
  const written = [...DOC.matchAll(/^### `([^`]+)`$/gm)].map((m) => m[1]);
  assert.deepEqual(written.filter((n) => !real.has(n)), []);
});
