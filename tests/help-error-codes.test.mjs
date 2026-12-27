// Every error code a person can get from the server is explained in the help, in every language of the help: the reader
// finds it by search, and the help assistant knows only what the help says. The codes come from the source of the
// server, not from a list kept by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./lib/client.mjs";
import { helpCodes, interfaceErrorCodes, serverErrorCodes } from "./lib/error-codes.mjs";

/** Codes nobody has to look up, with the reason. Everything else needs an explanation in the help. */
const NOT_FOR_READERS = {
  idle: "not an error: the reason why an artifact is on the lifecycle board",
  file_too_large: "internal: the scan of an agent folder returns it as too_many_files",
  expired: "internal: the store of import previews, returned as import_expired",
  llm_aborted: "the person stopped the answer, and the connection is closed: nobody gets it",
};

/** One known code per form of writing it in the source: a collector that stops seeing a form fails here, not silently. */
const CONTROL = {
  owner_invalid: "error: \"...\" in a route",
  llm_unauthorized: "a union type of codes",
  replacement_invalid: "new XxxError(status, code)",
  document_invalid: "error: \"a\" | \"b\" in the type of an answer",
  name_purged: "a map of publish failures",
  item_not_org: "code: \"...\" of a method pack problem",
  confirm_mismatch: "return \"...\" from a function that gives a code or null",
};

const server = serverErrorCodes();
const LANGS = ["en", ...(helpCodes("ru") ? ["ru"] : [])];
/** "What does the error X mean?" as a reader of each language asks it. */
const ASK = {
  en: (code) => `What does the error ${code} mean and how do I fix it?`,
  ru: (code) => `\u0427\u0442\u043e \u0437\u043d\u0430\u0447\u0438\u0442 \u043e\u0448\u0438\u0431\u043a\u0430 ${code}?`,
};

test("the collector sees every form in which the server writes an error code", () => {
  assert.ok(server.size > 150, `codes found: ${server.size}`);
  const lost = Object.entries(CONTROL).filter(([code]) => !server.has(code));
  assert.deepEqual(lost, []);
});

for (const lang of LANGS) {
  test(`every error code of the server is explained in the help (${lang})`, () => {
    const help = helpCodes(lang);
    const missing = [...server]
      .filter(([code]) => !help.has(code) && !(code in NOT_FOR_READERS))
      .map(([code, at]) => `${code} (${at[0]})`)
      .sort();
    assert.deepEqual(missing, [], `${missing.length} codes without an explanation:\n  ${missing.join("\n  ")}\n`);
  });

  test(`every error the interface shows is explained in the help (${lang})`, () => {
    const help = helpCodes(lang);
    const codes = interfaceErrorCodes();
    assert.ok(codes.length > 100, `codes of the interface: ${codes.length}`);
    assert.deepEqual(
      codes.filter((code) => !help.has(code) && !(code in NOT_FOR_READERS)),
      [],
    );
  });

  test(`a question that names an error code brings its explanation to the help assistant (${lang})`, async () => {
    const dist = (f) => pathToFileURL(join(ROOT, "packages", "server", "dist", "llm", f)).href;
    const { loadCorpus } = await import(dist("corpus.js"));
    const { buildMessages } = await import(dist("prompt.js"));
    const corpus = loadCorpus({ webDir: join(ROOT, "nonexistent-web-dir") }, lang);
    const lost = [];
    for (const code of server.keys()) {
      if (code in NOT_FOR_READERS) continue;
      const messages = [{ role: "user", content: ASK[lang](code) }];
      const system = buildMessages({ mode: "consult", lang, role: "viewer", pageTopic: null, messages, corpus, contextTopics: 6 })[0].content;
      if (!new RegExp(`\`(?:\\d{3} )?${code}\``).test(system)) lost.push(code);
    }
    assert.deepEqual(lost, []);
  });
}

test("an exception is a code of the server or of the interface that the help does not explain", () => {
  const known = new Set([...server.keys(), ...interfaceErrorCodes()]);
  const help = helpCodes("en");
  const bad = Object.entries(NOT_FOR_READERS).flatMap(([code, why]) => [
    ...(known.has(code) ? [] : [`${code}: no such code any more`]),
    ...(help.has(code) ? [`${code}: explained in the help, the exception is not needed`] : []),
    ...(why.length < 20 ? [`${code}: no reason`] : []),
  ]);
  assert.deepEqual(bad, []);
});
