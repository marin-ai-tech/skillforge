import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getMySessionRecordsSummary } from "../../api/client.ts";
import type { SessionRecordsSummaryRow } from "../../api/types.ts";
import { STR } from "../../lib/strings.ts";

const codeClass = "rounded-sf bg-surface-2 px-1 py-0.5 font-mono text-xs";

/** Keyboard-focusable scroll region: visible ring (WCAG 2.4.7). */
const TABLE_SCROLL =
  "overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function MissingDash() {
  return <span aria-label={STR.art.metrics.noValue}>{"\u2014"}</span>;
}

function formatShare(enough: boolean, rate: number | null, notEnough: string): string {
  if (!enough) return notEnough;
  if (rate === null) return "\u2014";
  return `${Math.round(rate * 100)}%`;
}

function ShareCell({
  enough,
  rate,
  notEnough,
  thresholdId,
}: {
  enough: boolean;
  rate: number | null;
  notEnough: string;
  thresholdId: string;
}) {
  const cell = "py-1 pr-3";
  const text = formatShare(enough, rate, notEnough);
  if (!enough) {
    return (
      <td className={`${cell} text-muted`} aria-describedby={thresholdId}>
        {text}
      </td>
    );
  }
  if (text === "\u2014") {
    return (
      <td className={`${cell} text-muted`}>
        <MissingDash />
      </td>
    );
  }
  return <td className={`${cell} font-mono`}>{text}</td>;
}

function RecordsRow({
  row,
  notEnough,
  thresholdId,
}: {
  row: SessionRecordsSummaryRow;
  notEnough: string;
  thresholdId: string;
}) {
  const t = STR.art.metrics;
  const cell = "py-1 pr-3";
  return (
    <tr data-testid="me-session-records-row" className="border-t border-line">
      <th scope="row" className={`${cell} font-normal`}>
        {row.label ?? t.otherSources}
      </th>
      <td className={row.model ? `${cell} font-mono` : `${cell} text-muted`} translate="no">
        {row.model ?? t.otherModel}
      </td>
      <td className={`${cell} font-mono`}>{row.with_skills.sessions}</td>
      <ShareCell
        enough={row.enough}
        rate={row.with_skills.green_rate}
        notEnough={notEnough}
        thresholdId={thresholdId}
      />
      <td className={`${cell} font-mono`}>{row.without_skills.sessions}</td>
      <ShareCell
        enough={row.enough}
        rate={row.without_skills.green_rate}
        notEnough={notEnough}
        thresholdId={thresholdId}
      />
    </tr>
  );
}

function RecordsTable({ rows }: { rows: SessionRecordsSummaryRow[] }) {
  const S = STR.ws.overview;
  const t = STR.art.metrics;
  const cell = "py-1 pr-3";
  const head = `${cell} font-medium`;
  const notEnough = t.notEnoughData;
  const thresholdId = "me-session-records-threshold";
  return (
    <>
      <div
        className={TABLE_SCROLL}
        role="region"
        aria-labelledby="me-session-records-title"
        tabIndex={0}
      >
        <table aria-labelledby="me-session-records-title" className="w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th scope="col" rowSpan={2} className={head}>
                {t.byRuntimeCols.agent}
              </th>
              <th scope="col" rowSpan={2} className={head}>
                {t.byModelCols.model}
              </th>
              <th scope="colgroup" colSpan={2} className={head}>
                {S.recordsCols.withSessions}
              </th>
              <th scope="colgroup" colSpan={2} className={head}>
                {S.recordsCols.withoutSessions}
              </th>
            </tr>
            <tr>
              <th scope="col" className={head}>
                {t.sessions}
              </th>
              <th scope="col" className={head}>
                {t.comparisonGreenShare}
              </th>
              <th scope="col" className={head}>
                {t.sessions}
              </th>
              <th scope="col" className={head}>
                {t.comparisonGreenShare}
              </th>
            </tr>
          </thead>
          <tbody className="text-ink">
            {rows.map((row) => (
              <RecordsRow
                key={`${row.runtime ?? ""}|${row.model ?? ""}`}
                row={row}
                notEnough={notEnough}
                thresholdId={thresholdId}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** My space section: the signed-in person's own session records. */
export function MeSessionRecords() {
  const S = STR.ws.overview;
  const q = useQuery({
    queryKey: ["me-session-records"],
    queryFn: getMySessionRecordsSummary,
    retry: false,
  });
  const thresholdId = "me-session-records-threshold";
  let body: ReactNode;
  if (q.isLoading) {
    body = (
      <p className="text-sm text-muted" role="status">
        {S.recordsLoading}
      </p>
    );
  } else if (q.isError) {
    body = (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-danger" role="alert">
          {S.recordsLoadFailed}
        </p>
        <button
          type="button"
          className="rounded-sf border border-line px-3 py-1.5 text-sm text-ink hover:bg-surface-2"
          onClick={() => void q.refetch()}
        >
          {STR.common.retry}
        </button>
      </div>
    );
  } else if (!q.data || q.data.records === 0) {
    body = (
      <div
        data-testid="me-session-records-empty"
        className="rounded-sf border border-dashed border-line bg-surface px-4 py-6 text-sm text-muted"
      >
        {S.recordsEmptyA}{" "}
        <code translate="no" className={codeClass}>
          skillforge sessions import --include-sessions
        </code>{" "}
        {S.recordsEmptyB}
      </div>
    );
  } else {
    body = (
      <>
        <p className="text-sm text-muted">{S.recordsCount(q.data.records)}</p>
        {q.data.rows.length > 0 ? <RecordsTable rows={q.data.rows} /> : null}
        {q.data.rows.length > 0 ? (
          <p id={thresholdId} className="text-sm text-ink-2">
            {S.recordsNotEnoughHint}
          </p>
        ) : null}
      </>
    );
  }
  return (
    <section data-testid="me-session-records" className="space-y-3">
      <h2 id="me-session-records-title" className="text-base font-semibold text-ink">
        {S.recordsTitle}
      </h2>
      {body}
    </section>
  );
}
