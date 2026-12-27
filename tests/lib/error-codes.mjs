// The error codes the server can answer with, read from its source by the TypeScript parser, and the codes the help
// explains. A code is written in the source in several forms; each form has a control code in help-error-codes.test.mjs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const HELP = join(ROOT, "packages", "web", "src", "help");
const CODE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
/** The first argument of these is the name of a wrong field, not a code. */
const FIELD_ERRORS = new Set(["Error", "PolicyError", "SettingsError", "SecurityPolicyError", "McpPolicyError"]);
/** Functions that take a code as an argument. */
const CODE_CALLS = /(^|\.)(loginError|evidenceFail|finishFailed|super)$/;
const CODE_TYPES = /(ErrorCode|Failure|ConflictKind|Refusal)$/;

function files(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => f.endsWith(ext))
    .map((f) => [f, readFileSync(join(dir, f), "utf8")]);
}

/** String literals an expression or a type can give: "a", x ? "a" : "b", x ?? "a", "a" | "b". */
function literals(n) {
  if (!n) return [];
  if (ts.isStringLiteral(n)) return [n.text];
  if (ts.isConditionalExpression(n)) return [...literals(n.whenTrue), ...literals(n.whenFalse)];
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return literals(n.expression);
  if (ts.isBinaryExpression(n) && ["??", "||"].includes(n.operatorToken.getText())) return [...literals(n.left), ...literals(n.right)];
  if (ts.isUnionTypeNode(n)) return n.types.flatMap(literals);
  if (ts.isLiteralTypeNode(n)) return literals(n.literal);
  return [];
}

/** return "code" anywhere inside a function that answers with a code or null. */
function returned(fn) {
  const out = [];
  (function walk(n) {
    if (ts.isReturnStatement(n)) out.push(...literals(n.expression).filter((c) => c.includes("_")));
    ts.forEachChild(n, walk);
  })(fn);
  return out;
}

function codesOf(n, file) {
  const name = n.name?.getText();
  if (ts.isPropertyAssignment(n)) {
    // method packs and imports list problems as `code: "..."`
    if (name === "error" || (name === "code" && /^(packs|imports)\//.test(file))) return literals(n.initializer);
  }
  if (ts.isPropertySignature(n) && name === "error") return literals(n.type);
  if (ts.isVariableDeclaration(n)) {
    if (/^(error|code)$/i.test(name)) return literals(n.initializer);
    // `{ error: kind }` with a status per kind
    if (name === "SIMPLE_PUBLISH_FAILURE_STATUS") return n.initializer.properties.map((p) => p.name.getText());
  }
  if (ts.isTypeAliasDeclaration(n) && CODE_TYPES.test(name)) return literals(n.type);
  if (ts.isNewExpression(n)) {
    const cls = n.expression.getText();
    if (/Error$/.test(cls) && !FIELD_ERRORS.has(cls)) return (n.arguments ?? []).flatMap(literals);
  }
  if (ts.isCallExpression(n) && CODE_CALLS.test(n.expression.getText())) return n.arguments.flatMap(literals);
  if (ts.isFunctionDeclaration(n) && n.type?.getText() === "string | null") return returned(n);
  return [];
}

/** code -> places in packages/server/src, "routes/x.ts:12". */
export function serverErrorCodes() {
  const found = new Map();
  for (const [file, text] of files(join(ROOT, "packages", "server", "src"), ".ts")) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    (function walk(n) {
      for (const code of codesOf(n, file)) {
        // `let code = "ok"` is the start value of a log field, not an answer.
        if (!CODE.test(code) || code === "ok") continue;
        const line = source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
        found.set(code, [...(found.get(code) ?? []), `${file}:${line}`]);
      }
      ts.forEachChild(n, walk);
    })(source);
  }
  return found;
}

/** The codes the web interface has a text for: what a person has seen on the screen. */
export function interfaceErrorCodes() {
  const text = readFileSync(join(ROOT, "packages", "web", "src", "i18n", "en", "codes.ts"), "utf8");
  const part = text.slice(text.indexOf("export const apiErrors"));
  return [...part.matchAll(/^ {2}([a-z][a-z0-9_]*):/gm)].map((m) => m[1]);
}

/**
 * The codes the help of a language names: inline code that holds the code alone, or with its HTTP status
 * (`owner_changed`, `409 owner_changed`). A mention inside a command, a path or a longer example does not explain it.
 * null when the tree has no help in this language.
 */
export function helpCodes(lang) {
  const topics = files(join(HELP, lang === "en" ? "topics" : `topics-${lang}`), ".md");
  if (!topics.length) return null;
  const out = new Map();
  for (const [file, text] of topics)
    for (const m of text.replace(/```[\s\S]*?```/g, "").matchAll(/`(?:\d{3} )?([a-z][a-z0-9_]*)`/g))
      out.set(m[1], new Set([...(out.get(m[1]) ?? []), file.replace(/\.md$/, "")]));
  return out;
}
