import { useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { getVersionDiff } from "../api/client.ts";
import type { VersionDetail } from "../api/types.ts";
import { STR } from "../lib/strings.ts";
import { errorText } from "../i18n/index.ts";
import { HelpTip } from "./HelpTip.tsx";
import { notesSourceLabel, visibleVersionNotes } from "./VersionNotes.tsx";

/** The version asked by `?compare=` and the newest older stable version (else the next older one). */
function compareTarget(
  versions: VersionDetail[],
  asked: string | null,
): { from: string; to: string } | null {
  const live = versions.filter((v) => !v.purged);
  const i = live.findIndex((v) => v.version === asked);
  if (i < 0) return null;
  const older = live.slice(i + 1);
  const prev = older.find((v) => v.channel === "stable") ?? older[0];
  return prev ? { from: prev.version, to: live[i]!.version } : null;
}

/** Notes of versions after from up to to inclusive, newest first. */
function notesBetween(versions: VersionDetail[], from: string, to: string): VersionDetail[] {
  const live = versions.filter((v) => !v.purged);
  const oldestFirst = [...live].reverse();
  const fromIdx = oldestFirst.findIndex((v) => v.version === from);
  const toIdx = oldestFirst.findIndex((v) => v.version === to);
  if (fromIdx < 0 || toIdx < 0) return [];
  const olderIdx = Math.min(fromIdx, toIdx);
  const newerIdx = Math.max(fromIdx, toIdx);
  return oldestFirst.slice(olderIdx + 1, newerIdx + 1).reverse();
}

/** What changed between two versions (version-diff): file statuses and a line diff of each changed file. */
export function VersionCompare({
  type,
  name,
  versions,
}: {
  type: string;
  name: string;
  versions: VersionDetail[];
}) {
  const live = versions.filter((v) => !v.purged).map((v) => v.version);
  // `?compare=<version>` (a news link): that version against the previous stable one, the block open.
  const [params] = useSearchParams();
  const asked = compareTarget(versions, params.get("compare"));
  const [from, setFrom] = useState(asked?.from ?? live[1] ?? "");
  const [to, setTo] = useState(asked?.to ?? live[0] ?? "");
  const q = useQuery({
    queryKey: ["version-diff", type, name, from, to],
    queryFn: () => getVersionDiff(type, name, from, to),
    enabled: from !== "" && to !== "" && from !== to,
  });
  if (live.length < 2) return null;
  const pick = (value: string, set: (v: string) => void, testId: string) => (
    <select
      data-testid={testId}
      className="rounded-sf border border-line bg-bg px-2 py-1 font-mono text-xs"
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      {live.map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
  const notesItems = notesBetween(versions, from, to);
  return (
    <details
      data-testid="version-compare"
      open={asked ? true : undefined}
      className="rounded-sf border border-line bg-surface p-3"
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">
        {STR.art.versions.compareTitle}
      </summary>
      <div className="mt-3 space-y-3 text-sm">
        <HelpTip action="version-compare">
          <div className="flex flex-wrap items-center gap-2">
            {pick(from, setFrom, "compare-from")}
            <span className="text-muted">→</span>
            {pick(to, setTo, "compare-to")}
          </div>
        </HelpTip>
        <h3 className="text-sm font-semibold text-ink">{STR.art.versions.compareNotesHeading}</h3>
        {notesItems.length > 0 ? (
          <ol data-testid="compare-notes" className="space-y-2">
            {notesItems.map((v) => {
              const text = visibleVersionNotes(v);
              const mark = notesSourceLabel(v.changelog_source, v.changelog_model);
              return (
                <li key={v.version} className="text-sm">
                  <span className="font-mono font-semibold">{v.version}</span>
                  {mark ? <span className="ml-2 text-xs text-muted">{mark}</span> : null}
                  <p className="mt-0.5 whitespace-pre-wrap text-ink-2" translate="no">
                    {text ?? STR.art.versions.sourceNone}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : null}
        {q.isError ? <p className="text-danger">{errorText(q.error)}</p> : null}
        {q.data ? (
          <>
            <p data-testid="compare-summary" className="text-ink-2">
              {STR.art.versions.compareSummary(
                q.data.summary.added,
                q.data.summary.removed,
                q.data.summary.modified,
                q.data.summary.unchanged,
              )}
            </p>
            <ul className="space-y-2">
              {q.data.files
                .filter((f) => f.status !== "unchanged")
                .map((f) => (
                  <li key={f.path} data-testid="diff-file" data-status={f.status}>
                    <div translate="no" className="font-mono text-xs text-ink">
                      {STR.art.versions.fileStatus[f.status]} · {f.path}
                    </div>
                    {f.diff ? (
                      <pre className="mt-1 overflow-x-auto rounded-sf bg-surface-2 p-2 font-mono text-xs">
                        {f.diff.split("\n").map((line, i) => (
                          <div
                            key={i}
                            className={
                              line.startsWith("+")
                                ? "text-st-active"
                                : line.startsWith("-")
                                  ? "text-danger"
                                  : "text-ink-2"
                            }
                          >
                            {line}
                          </div>
                        ))}
                      </pre>
                    ) : f.binary || f.too_large ? (
                      <div className="text-xs text-muted">{STR.art.versions.noDiff}</div>
                    ) : null}
                  </li>
                ))}
            </ul>
          </>
        ) : null}
      </div>
    </details>
  );
}
