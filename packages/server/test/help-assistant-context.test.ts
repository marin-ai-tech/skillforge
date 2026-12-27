// fix-assistant-long-topics: the assistant knows only what its context holds. An answer that stands in the second half
// of a long help topic must reach the model, and a question that names a code must bring the topic of that very code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCorpus, type CorpusTopic } from "../src/llm/corpus.ts";
import { buildMessages } from "../src/llm/prompt.ts";
import { topTopics } from "../src/llm/retrieval.ts";
import type { AppConfig } from "../src/config.ts";

// No built web app: the corpus comes from the help topic sources.
const config = { webDir: "/nonexistent-web-dir" } as AppConfig;
const RU = loadCorpus(config, "ru");
/** The second language lives only in the full tree. */
const LANGS = ["en", ...(RU.length > 100 ? ["ru"] : [])];

function system(corpus: CorpusTopic[], question: string, lang = "en", contextTopics = 6): string {
  return buildMessages({
    mode: "consult",
    lang,
    role: "viewer",
    pageTopic: null,
    messages: [{ role: "user", content: question }],
    corpus,
    contextTopics,
  })[0]!.content;
}

/** The text of one topic in the system message, without its heading and summary lines. */
function block(sys: string, id: string): string {
  const start = sys.indexOf(`(/help/${id})\n`);
  assert.ok(start >= 0, `${id} is not in the context`);
  const next = sys.indexOf("\n\n### ", start);
  const from = sys.indexOf("\n\n", start) + 2;
  // Sub-headings of the topic are "###" too, but only topic headings carry a /help/ path.
  let end = next;
  while (end >= 0 && !/^\n\n### .*\(\/help\/[^)]+\)\n/.test(sys.slice(end, end + 400)))
    end = sys.indexOf("\n\n### ", end + 5);
  return sys.slice(from, end < 0 ? undefined : end);
}

test("a question that names a code finds the topic of that code first", () => {
  for (const lang of LANGS) {
    const corpus = loadCorpus(config, lang);
    const codes = corpus.filter((t) => t.id.startsWith("codes/"));
    assert.ok(codes.length > 40, `code topics: ${codes.length}`);
    for (const t of codes) {
      const code = t.id.slice("codes/".length);
      const ask = lang === "en" ? `What does ${code} mean and how do I fix it?` : code;
      const got = topTopics(corpus, ask, 1)[0]?.id;
      assert.equal(got, t.id, `${lang}: ${code}`);
    }
  }
});

test("a question answered at the end of a long topic brings that section", () => {
  const corpus = loadCorpus(config, "en");
  for (const [question, id, heading] of [
    [
      "What do the exit codes of the CLI mean, and how do I get JSON?",
      "getting-started/cli",
      "## Exit codes and JSON",
    ],
    [
      "How do I install a plugin directory for Claude Code with the CLI?",
      "getting-started/cli",
      "## Plugin directory for Claude Code",
    ],
    [
      "How do I see source releases and version drift of an MCP server?",
      "getting-started/mcp",
      "## Source releases and version drift",
    ],
    [
      "What are the limits of session metrics and how do I delete the data?",
      "getting-started/session-metrics",
      "## Limits and deletion",
    ],
    [
      "How do I check signed releases when I install?",
      "getting-started/install",
      "## Signed releases",
    ],
  ] as const) {
    const topic = corpus.find((t) => t.id === id)!;
    assert.ok(
      topic.body.indexOf(heading) > 6000,
      `${heading} is no longer late in ${id}: choose another case`,
    );
    assert.ok(
      block(system(corpus, question), id).includes(heading),
      `${question} -> no "${heading}"`,
    );
  }
});

test("a long topic keeps its introduction, its order and whole code blocks, and names what was left out", () => {
  for (const lang of LANGS) {
    const corpus = loadCorpus(config, lang);
    const long = corpus.filter((t) => t.body.length > 6000);
    assert.ok(long.length >= 5);
    for (const t of long) {
      const text = block(system([t], `${t.title} ${t.summary}`, lang, 1), t.id);
      const [shown, omitted] = text.split("\n\n(Not shown here: ");
      assert.ok(omitted, `${lang} ${t.id}: the omitted sections are not named`);
      assert.ok(shown!.length <= 6100, `${lang} ${t.id}: ${shown!.length} characters`);
      assert.ok(shown!.startsWith(t.body.slice(0, 100)), `${lang} ${t.id}: no introduction`);
      assert.equal(
        (shown!.match(/^```/gm) ?? []).length % 2,
        0,
        `${lang} ${t.id}: a cut code block`,
      );
      for (const name of omitted.split(". The full topic")[0]!.split("; ")) {
        const heading = /^a part of "(.*)"$/.exec(name)?.[1];
        if (heading === undefined)
          assert.ok(
            !shown!.includes(`## ${name}\n`),
            `${lang} ${t.id}: "${name}" is shown and named as left out`,
          );
      }
      const at = [...shown!.matchAll(/^## .*$/gm)].map((m) => t.body.indexOf(m[0]));
      assert.deepEqual(
        at,
        [...at].sort((a, b) => a - b),
        `${lang} ${t.id}: sections out of order`,
      );
    }
  }
});

test("questions about the rating, shadow skills, A2A agents and the server find their topics", () => {
  const corpus = loadCorpus(config, "en");
  for (const [question, id] of [
    ["How is the rating of an artifact calculated?", "getting-started/rating-and-likes"],
    ["Who can like a skill?", "getting-started/rating-and-likes"],
    ["What is a shadow skill?", "getting-started/shadow-skills"],
    ["How do I register an A2A agent?", "getting-started/a2a-agents"],
    ["How do I update the server to a new version?", "getting-started/server-update-and-stops"],
    ["Why did the server stop?", "getting-started/server-update-and-stops"],
  ] as const) {
    const ids = topTopics(corpus, question, 3).map((t) => t.id);
    assert.ok(ids.includes(id), `${question} -> ${ids.join(", ")}`);
  }
});

// chore-help-error-codes: an error code of the API is explained in the topic of the page or action where it appears.
test("a question that names an error code finds the topic that explains it and shows the explanation", () => {
  for (const lang of LANGS) {
    const corpus = loadCorpus(config, lang);
    for (const [code, id] of [
      ["owner_changed", "getting-started/ownership"],
      ["not_team_member", "getting-started/teams"],
      ["invalid_transition", "getting-started/lifecycle"],
      ["self_clearance_forbidden", "getting-started/quality"],
      ["confirm_mismatch", "getting-started/purge"],
      ["release_notes_invalid", "getting-started/versions-and-digests"],
      ["assistant_daily_limit", "getting-started/assistant"],
      ["item_not_org", "pages/packs"],
      ["import_expired", "pages/import"],
      ["misdirected_host", "getting-started/error-codes"],
      ["internal_error", "getting-started/error-codes"],
    ] as const) {
      const ask = lang === "en" ? `What does the error ${code} mean and how do I fix it?` : code;
      const ids = topTopics(corpus, ask, 3).map((t) => t.id);
      assert.ok(ids.includes(id), `${lang}: ${code} -> ${ids.join(", ")}`);
      assert.match(block(system(corpus, ask, lang), id), new RegExp(`\\| \`${code}\` \\|`));
    }
  }
});

test("a short topic goes to the model in full", () => {
  const corpus = loadCorpus(config, "en");
  const t = corpus.find((x) => x.id === "getting-started/a2a-agents")!;
  const sys = system(corpus, "How do I register an A2A agent?");
  assert.ok(sys.includes(t.body), "the topic about A2A agents is not in the context");
});

test("the rules name every kind of artifact", () => {
  const sys = system(loadCorpus(config, "en"), "What can I publish?");
  const first = sys.slice(0, 600);
  for (const kind of [
    "skills",
    "commands",
    "agents",
    "hooks",
    "plugins",
    "settings profiles",
    "MCP servers",
    "rules",
    "A2A agents",
  ])
    assert.ok(first.includes(kind), `the assistant is not told about ${kind}`);
});
