import type { CorpusTopic } from "./corpus.ts";
import { topTopics } from "./retrieval.ts";

/**
 * What the assistant shows the model of one help topic. A short topic goes in full. A long one keeps its introduction
 * and the parts closest to the question, in their order, and names the sections that were left out, so that the
 * model can send the user to the topic instead of guessing.
 */
const TOPIC_LIMIT = 6000;
/** A section longer than this is ranked in parts, so that one long list does not take the whole limit. */
const PART_LIMIT = 3000;

type Part = { section: string; text: string };

/** Line groups that start at a line where `starts` is true; a fenced code block is never divided. */
function groups(lines: string[], starts: (line: string) => boolean): string[][] {
  const out: string[][] = [];
  let fenced = false;
  for (const line of lines) {
    if (!out.length || (!fenced && starts(line))) out.push([]);
    out.at(-1)!.push(line);
    if (line.trimStart().startsWith("```")) fenced = !fenced;
  }
  return out;
}

/** One section as one part or, when it is long, as several parts divided between list items and paragraphs. */
function sectionParts(lines: string[]): Part[] {
  const section = lines[0]!.startsWith("## ") ? lines[0]!.slice(3).trim() : "";
  const parts: Part[] = [];
  for (const g of groups(lines, (l) => l === "" || /^(- |\d+\. |### )/.test(l))) {
    const text = g.join("\n");
    const last = parts.at(-1);
    if (last && last.text.length + text.length < PART_LIMIT) last.text += `\n${text}`;
    else parts.push({ section, text });
  }
  return parts;
}

/** Indexes of the parts to show: the introduction, then the closest to `query`, then the others while they fit. */
function choose(parts: Part[], query: string): Set<number> {
  const asTopics = parts.map((p, i) => ({
    id: String(i),
    title: p.section,
    summary: "",
    body: p.text,
  }));
  const ranked = topTopics(asTopics, query, parts.length).map((t) => Number(t.id));
  const chosen = new Set<number>();
  let left = TOPIC_LIMIT;
  for (const i of [0, ...ranked, ...parts.keys()]) {
    // A later part of a section is shown under the heading of that section.
    const size = parts[i]!.text.length + parts[i]!.section.length + 6;
    if (chosen.has(i) || size > left) continue;
    chosen.add(i);
    left -= size;
  }
  return chosen;
}

export function topicExcerpt(topic: CorpusTopic, query: string): string {
  if (topic.body.length <= TOPIC_LIMIT) return topic.body;
  const parts = groups(topic.body.split("\n"), (l) => l.startsWith("## ")).flatMap(sectionParts);
  const chosen = choose(parts, query);
  const shown: string[] = [];
  let section = "";
  for (const [i, p] of parts.entries()) {
    if (!chosen.has(i)) continue;
    const headed = p.section === section || p.text.startsWith("## ");
    shown.push(headed ? p.text : `## ${p.section}\n${p.text}`);
    section = p.section;
  }
  const partly = new Set(parts.filter((_, i) => chosen.has(i)).map((p) => p.section));
  const omitted = new Set(parts.filter((_, i) => !chosen.has(i)).map((p) => p.section));
  const names = [...omitted]
    .map((s) => (partly.has(s) ? `a part of "${s || topic.title}"` : s))
    .join("; ");
  return `${shown.join("\n").trimEnd()}\n\n(Not shown here: ${names}. The full topic is at its link.)`;
}
