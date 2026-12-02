/**
 * sdlc-stage-preload: the skills an sdlc stage command printed into itself (sdlc 0.34.1, B319). The command starts
 * with `## Skills of this stage (<stage>)`, the client replaces its `!` line with `## Skill <name>` blocks, and the
 * line `If the output above is missing, run `…`.` ends them. The stage's list is the "Load the skills `a`, `b` by name
 * only when their text is missing there." line after the blocks. A listed skill counts when its block holds its
 * text, not the Missing or past-the-cap notice. Any other shape gives no names: an unknown format sends nothing.
 */

/** Review of sdlc-stage-preload: `\r?\n`, so a CRLF text is recognised before `stagePreloads` normalises it. */
const HEAD_RE = /^\s*## Skills of this stage \([^)\r\n]+\)\r?\n/;
const END_RE = /^If the output above is missing, run `[^`\n]+`\.$/m;
const LIST_RE =
  /Load the skills ((?:`[^`\n]+`(?:, )?)+) by name only when their text is missing there\./;
const NAME_RE = /`([a-z0-9]+(?:-[a-z0-9]+)*)`/g;
const HEADING_RE = /^## Skill (\S+)$/;
const MISSING =
  "Missing: this skill is not installed in the project. Load it by name if your tool has it.";
const OVER_CAP_RE = /^Past the \d+ KiB limit of this output: load it by name\.$/;

/** True when the text starts with the stage heading: only then is it worth parsing. */
export function isStageText(text: string): boolean {
  return HEAD_RE.test(text);
}

function listedNames(rest: string): Set<string> {
  const list = LIST_RE.exec(rest);
  if (!list) return new Set();
  return new Set([...list[1]!.matchAll(NAME_RE)].map((m) => m[1]!));
}

/** Each listed skill's block body in the region, in order; a heading of an unlisted name stays body text. */
function blocks(region: string, listed: Set<string>): Array<{ name: string; body: string[] }> {
  const out: Array<{ name: string; body: string[] }> = [];
  for (const line of region.split("\n")) {
    const heading = HEADING_RE.exec(line);
    if (heading && listed.has(heading[1]!)) out.push({ name: heading[1]!, body: [] });
    else out[out.length - 1]?.body.push(line);
  }
  return out;
}

function injected(body: string[]): boolean {
  const text = body.join("\n").trim();
  return text !== "" && text !== MISSING && !OVER_CAP_RE.test(text);
}

/** The names of the stage skills whose text the command holds; [] for any text that is not a stage command. */
export function stagePreloads(raw: string): string[] {
  const text = raw.replace(/\r\n/g, "\n");
  const head = HEAD_RE.exec(text);
  if (!head) return [];
  const afterHead = text.slice(head[0].length);
  const end = END_RE.exec(afterHead);
  if (!end) return [];
  const listed = listedNames(afterHead.slice(end.index + end[0].length));
  const names = blocks(afterHead.slice(0, end.index), listed)
    .filter((b) => injected(b.body))
    .map((b) => b.name);
  return [...new Set(names)];
}
