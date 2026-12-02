import { useQuery } from "@tanstack/react-query";
import { getArtifactMetrics } from "../api/client.ts";
import type {
  ArtifactMetrics,
  ArtifactRuntimeMetrics,
  SessionComparisonRow,
} from "../api/types.ts";
import { useHelp } from "../help/HelpProvider.tsx";
import { Skeleton } from "./Skeleton.tsx";
import { ErrorState } from "./ErrorState.tsx";
import { RelativeTime } from "./RelativeTime.tsx";
import { STR } from "../lib/strings.ts";

type Props = { type: string; name: string };

/** Keyboard-focusable scroll region: visible ring (WCAG 2.4.7). */
const TABLE_SCROLL =
  "overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatVpr(m: ArtifactMetrics): string {
  const { pass, fail, pass_rate } = m.verification;
  if (pass + fail === 0 || pass_rate == null) return "\u2014";
  return `${Math.round(pass_rate * 1000) / 10}%`;
}

function fmtMetric(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined) return "\u2014";
  if (!Number.isFinite(v)) return "\u2014";
  return String(Number(v.toFixed(digits)));
}

function rowPassRate(row: ArtifactRuntimeMetrics): string {
  if (row.verification === null) return STR.art.metrics.hiddenOneUser;
  const { pass, fail, pass_rate } = row.verification;
  if (pass + fail === 0 || pass_rate == null) return "—";
  return `${Math.round(pass_rate * 1000) / 10}%`;
}

type SplitRow = ArtifactRuntimeMetrics & { model?: string | null };

/**
 * metrics-by-runtime and session-fact-model: the session facts by the agent they came from ("other sources" last), and
 * by agent and model ("other or not reported" last in each agent). One table frame for both.
 */
function UsageSplit({
  id,
  title,
  rows,
  withModel,
}: {
  id: "metrics-by-runtime" | "metrics-by-model";
  title: string;
  rows: SplitRow[];
  withModel: boolean;
}) {
  if (rows.length === 0) return null;
  const t = STR.art.metrics;
  const cell = "py-1 pr-3";
  const head = `${cell} font-medium`;
  return (
    <div data-testid={id} className="mt-5">
      <h3
        id={`${id}-title`}
        className="mb-2 text-sm font-medium uppercase tracking-wide text-muted"
      >
        {title}
      </h3>
      {/* A narrow screen scrolls the table here; tabIndex lets the keyboard scroll it too (WCAG 2.1.1). */}
      <div className={TABLE_SCROLL} role="region" aria-labelledby={`${id}-title`} tabIndex={0}>
        <table aria-labelledby={`${id}-title`} className="w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th scope="col" className={head}>
                {t.byRuntimeCols.agent}
              </th>
              {withModel && (
                <th scope="col" className={head}>
                  {t.byModelCols.model}
                </th>
              )}
              <th scope="col" className={head}>
                {t.byRuntimeCols.sessions}
              </th>
              <th scope="col" className={head}>
                {t.byRuntimeCols.users}
              </th>
              <th scope="col" className={head}>
                {t.byRuntimeCols.passRate}
              </th>
              <th scope="col" className={head}>
                {t.byRuntimeCols.lastUsed}
              </th>
            </tr>
          </thead>
          <tbody className="text-ink">
            {rows.map((r) => (
              <tr
                key={`${r.runtime ?? ""}|${r.model ?? ""}`}
                data-runtime={r.runtime ?? ""}
                data-model={withModel ? (r.model ?? "") : undefined}
                className="border-t border-line"
              >
                <th scope="row" className={`${cell} font-normal`}>
                  {r.label ?? t.otherSources}
                </th>
                {withModel && (
                  <td
                    className={r.model ? `${cell} font-mono` : `${cell} text-muted`}
                    translate="no"
                  >
                    {r.model ?? t.otherModel}
                  </td>
                )}
                <td className={`${cell} font-mono`}>{r.sessions_count}</td>
                <td className={`${cell} font-mono`}>{r.users_count}</td>
                <td
                  className={r.verification === null ? `${cell} text-muted` : `${cell} font-mono`}
                >
                  {rowPassRate(r)}
                </td>
                <td className={cell}>
                  {r.last_used_at ? <RelativeTime iso={r.last_used_at} /> : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * session-fact-installed-version: sessions by the version the person's machine had installed; a version set by publish
 * time (an older client) is marked, and sessions whose version is unknown get their own line.
 */
function ByVersion({ m }: { m: ArtifactMetrics }) {
  // Newest version first, by numbers (0.10.0 after 0.9.0), not as strings.
  const rows = [...(m.versions ?? [])].sort((a, b) =>
    b.version.localeCompare(a.version, undefined, { numeric: true }),
  );
  const byTime = rows.some((r) => (r.time_sessions_count ?? 0) > 0);
  const unknown = m.version_unknown_sessions_count ?? 0;
  if (rows.length === 0 && unknown === 0) return null;
  const t = STR.art.metrics;
  const cell = "py-1 pr-3";
  const head = `${cell} font-medium`;
  return (
    <div data-testid="metrics-by-version" className="mt-5">
      <h3
        id="metrics-by-version-title"
        className="mb-2 text-sm font-medium uppercase tracking-wide text-muted"
      >
        {t.byVersion}
      </h3>
      {rows.length > 0 ? (
        <div
          className={TABLE_SCROLL}
          role="region"
          aria-labelledby="metrics-by-version-title"
          tabIndex={0}
        >
          <table aria-labelledby="metrics-by-version-title" className="w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th scope="col" className={head}>
                  {t.byVersionCols.version}
                </th>
                <th scope="col" className={head}>
                  {t.byVersionCols.sessions}
                </th>
                <th scope="col" className={head}>
                  {t.byVersionCols.note}
                </th>
              </tr>
            </thead>
            <tbody className="text-ink">
              {rows.map((r) => (
                <tr key={r.version} data-version={r.version} className="border-t border-line">
                  <th scope="row" className={`${cell} font-mono font-normal`} translate="no">
                    {r.version}
                  </th>
                  <td className={`${cell} font-mono`}>{r.sessions_count}</td>
                  <td className={`${cell} text-muted`}>
                    {(r.time_sessions_count ?? 0) > 0
                      ? t.setByTime(r.time_sessions_count ?? 0, r.sessions_count)
                      : t.installedOnly}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {byTime ? (
        <p data-testid="metrics-by-version-hint" className="mt-2 text-xs text-muted">
          {t.byTimeHintBefore}
          <code translate="no">skillforge sessions import</code>
          {t.byTimeHintAfter}
        </p>
      ) : null}
      {unknown > 0 ? (
        <p data-testid="metrics-version-unknown" className="mt-2 text-xs text-ink-2">
          {t.versionUnknown(unknown)}
        </p>
      ) : null}
    </div>
  );
}

function formatShare(enough: boolean, rate: number | null, notEnough: string): string {
  if (!enough) return notEnough;
  if (rate === null) return "\u2014";
  return `${Math.round(rate * 100)}%`;
}

function formatContext(enough: boolean, avg: number | null, notEnough: string): string {
  if (!enough) return notEnough;
  if (avg === null) return "\u2014";
  return String(Math.round(avg));
}

function MissingDash() {
  return <span aria-label={STR.art.metrics.noValue}>{"\u2014"}</span>;
}

function ComparisonValueCell({
  col,
  cell,
  text,
  enough,
  thresholdId,
}: {
  col: string;
  cell: string;
  text: string;
  enough: boolean;
  thresholdId: string;
}) {
  if (!enough) {
    return (
      <td className={`${cell} text-muted`} data-col={col} aria-describedby={thresholdId}>
        {text}
      </td>
    );
  }
  if (text === "\u2014") {
    return (
      <td className={`${cell} text-muted`} data-col={col}>
        <MissingDash />
      </td>
    );
  }
  return (
    <td className={`${cell} font-mono`} data-col={col}>
      {text}
    </td>
  );
}

function ComparisonRow({
  row,
  cell,
  thresholdId,
}: {
  row: SessionComparisonRow;
  cell: string;
  thresholdId: string;
}) {
  const t = STR.art.metrics;
  const withGreen = formatShare(row.enough, row.with.green_rate, t.notEnoughData);
  const withoutGreen = formatShare(row.enough, row.without.green_rate, t.notEnoughData);
  const context = formatContext(row.enough, row.with.context_tokens_avg, t.notEnoughData);
  return (
    <tr data-testid="metrics-comparison-row" className="border-t border-line">
      <th scope="row" className={`${cell} font-normal`} data-col="agent">
        {row.label ?? t.otherSources}
      </th>
      <td
        className={row.model ? `${cell} font-mono` : `${cell} text-muted`}
        data-col="model"
        translate="no"
      >
        {row.model ?? t.otherModel}
      </td>
      <td className={`${cell} font-mono`} data-col="with-sessions">
        {row.with.sessions}
      </td>
      <ComparisonValueCell
        col="with-green"
        cell={cell}
        text={withGreen}
        enough={row.enough}
        thresholdId={thresholdId}
      />
      <td className={`${cell} font-mono`} data-col="without-sessions">
        {row.without.sessions}
      </td>
      <ComparisonValueCell
        col="without-green"
        cell={cell}
        text={withoutGreen}
        enough={row.enough}
        thresholdId={thresholdId}
      />
      <ComparisonValueCell
        col="context"
        cell={cell}
        text={context}
        enough={row.enough}
        thresholdId={thresholdId}
      />
    </tr>
  );
}

/** session-records: sessions with this skill vs without it, per agent and model. */
function MetricsComparison({ rows }: { rows: SessionComparisonRow[] }) {
  const { openTopic } = useHelp();
  const t = STR.art.metrics;
  if (rows.length === 0) return null;
  const cell = "py-1 pr-3";
  const head = `${cell} font-medium`;
  const titleId = "metrics-comparison-title";
  const caveatId = "metrics-comparison-caveat";
  const thresholdId = "metrics-comparison-threshold";
  return (
    <div data-testid="metrics-comparison" className="mt-5">
      <h3 id={titleId} className="mb-2 text-sm font-medium uppercase tracking-wide text-muted">
        {t.comparisonCaption}
      </h3>
      <p id={caveatId} className="mb-2 text-sm text-ink-2">
        {t.comparisonCaveat}{" "}
        <button
          type="button"
          className="text-accent underline"
          onClick={() => openTopic("getting-started/ablation-report")}
        >
          {t.comparisonAblationLink}
        </button>
      </p>
      <p id={thresholdId} className="mb-2 text-sm text-ink-2">
        {t.comparisonNotEnoughHint}
      </p>
      {/* A narrow screen scrolls the table here; tabIndex lets the keyboard scroll it too (WCAG 2.1.1). */}
      <div className={TABLE_SCROLL} role="region" aria-labelledby={titleId} tabIndex={0}>
        <table
          aria-labelledby={titleId}
          aria-describedby={caveatId}
          className="w-full text-left text-xs"
        >
          <caption id="metrics-comparison-caption" className="sr-only">
            {t.comparisonCaption}
          </caption>
          <thead className="text-muted">
            <tr>
              <th scope="col" rowSpan={2} className={head}>
                {t.byRuntimeCols.agent}
              </th>
              <th scope="col" rowSpan={2} className={head}>
                {t.byModelCols.model}
              </th>
              <th scope="colgroup" colSpan={2} className={head}>
                {t.comparisonGroupWith}
              </th>
              <th scope="colgroup" colSpan={2} className={head}>
                {t.comparisonGroupWithout}
              </th>
              <th scope="col" rowSpan={2} className={head}>
                {t.comparisonCols.context}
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
              <ComparisonRow
                key={`${row.runtime ?? ""}|${row.model ?? ""}`}
                row={row}
                cell={cell}
                thresholdId={thresholdId}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MetricsPanel({ type, name }: Props) {
  const q = useQuery({
    queryKey: ["artifact-metrics", type, name],
    queryFn: () => getArtifactMetrics(type, name),
    staleTime: 15_000,
  });

  if (q.isLoading) {
    return (
      <section data-testid="metrics-panel" className="rounded-sf border border-line bg-surface p-4">
        <Skeleton className="h-20" />
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section data-testid="metrics-panel" className="rounded-sf border border-line bg-surface p-4">
        <ErrorState onRetry={() => void q.refetch()} />
      </section>
    );
  }
  const m = q.data;
  const t = STR.art.metrics;
  return (
    <section
      data-testid="metrics-panel"
      className="rounded-sf border border-line bg-surface p-4 text-sm"
    >
      <h3 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted">
        {t.sessionUsage}
      </h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-xs uppercase text-muted">{t.sessions}</dt>
          <dd data-testid="metrics-sessions" className="mt-1 font-mono text-ink">
            {m.sessions_count}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.invokedSessions}</dt>
          <dd data-testid="metrics-invoked" className="mt-1 font-mono text-ink">
            {m.invoked_sessions_count ?? m.sessions_count - (m.preloaded_sessions_count ?? 0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.preloadedSessions}</dt>
          <dd data-testid="metrics-preloaded" className="mt-1 font-mono text-ink">
            {m.preloaded_sessions_count ?? 0}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.assignedUses}</dt>
          <dd data-testid="metrics-assigned" className="mt-1 font-mono text-ink">
            {m.assigned_uses ?? 0}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.users}</dt>
          <dd data-testid="metrics-users" className="mt-1 font-mono text-ink">
            {m.users_count}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.lastUsed}</dt>
          <dd data-testid="metrics-last-used" className="mt-1 text-ink">
            {m.last_used_at ? <RelativeTime iso={m.last_used_at} /> : "\u2014"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.passRate}</dt>
          <dd data-testid="metrics-vpr" className="mt-1 font-mono text-ink">
            {formatVpr(m)}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.ageDays}</dt>
          <dd data-testid="metrics-age" className="mt-1 font-mono text-ink">
            {m.skill_age_days}
          </dd>
        </div>
      </dl>

      <p data-testid="metrics-sessions-note" className="mt-2 text-xs text-muted">
        {t.sessionsNote}
      </p>

      <UsageSplit
        id="metrics-by-runtime"
        title={t.byRuntime}
        rows={m.by_runtime ?? []}
        withModel={false}
      />
      <UsageSplit id="metrics-by-model" title={t.byModel} rows={m.by_model ?? []} withModel />
      {(m.by_model ?? []).length === 0 && m.sessions_count > 0 ? (
        <p data-testid="metrics-by-model-empty" className="mt-3 text-xs text-muted">
          {t.byModelEmpty}
        </p>
      ) : null}
      <MetricsComparison rows={m.comparison ?? []} />
      <ByVersion m={m} />

      <h3 className="mb-3 mt-5 text-sm font-medium uppercase tracking-wide text-muted">
        {t.qualitySignals}
      </h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-xs uppercase text-muted">{t.ablationScore}</dt>
          <dd data-testid="metric-ablation-score" className="mt-1 font-mono text-ink">
            {fmtMetric(m.ablation_score)}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.skillAge}</dt>
          <dd data-testid="metric-skill-age" className="mt-1 font-mono text-ink">
            {m.skill_age_days}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">{t.passRateSignal}</dt>
          <dd data-testid="metric-verification-pass-rate" className="mt-1 font-mono text-ink">
            {formatVpr(m)}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-muted">
            {t.tokenEfficiency} <span className="normal-case">{t.estimate}</span>
          </dt>
          <dd data-testid="metric-token-efficiency" className="mt-1 font-mono text-ink">
            {fmtMetric(m.token_efficiency)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
