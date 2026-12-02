import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getMyShadowSkills } from "../../api/client.ts";
import type { MeShadowSkill } from "../../api/types.ts";
import { RelativeTime } from "../../components/RelativeTime.tsx";
import { STR } from "../../lib/strings.ts";

const codeClass = "rounded-sf bg-surface-2 px-1 py-0.5 font-mono text-xs";

function ShadowRow({ item }: { item: MeShadowSkill }) {
  const S = STR.ws.overview;
  return (
    <li
      data-testid="me-shadow-skill"
      data-name={item.name}
      className="flex flex-wrap items-baseline justify-between gap-2 rounded-sf border border-line bg-surface px-3 py-2 text-sm"
    >
      <span className="font-medium text-ink" translate="no">
        {item.name}
      </span>
      <span className="flex flex-wrap gap-x-3 text-xs text-muted">
        <span>
          {S.shadowSessions(item.sessions)}
          {" · "}
          {S.shadowLastUsed} <RelativeTime iso={item.last_used_at} />
        </span>
      </span>
    </li>
  );
}

/** My space section: the signed-in person's own shadow skills. */
export function MeShadowSkills() {
  const S = STR.ws.overview;
  const q = useQuery({
    queryKey: ["me-shadow-skills"],
    queryFn: getMyShadowSkills,
    retry: false,
  });
  let body: ReactNode;
  if (q.isLoading) {
    body = (
      <p className="text-sm text-muted" role="status">
        {S.shadowLoading}
      </p>
    );
  } else if (q.isError) {
    body = (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-danger" role="alert">
          {S.shadowLoadFailed}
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
  } else if (!q.data || q.data.items.length === 0) {
    body = (
      <div
        data-testid="me-shadow-empty"
        className="rounded-sf border border-dashed border-line bg-surface px-4 py-6 text-sm text-muted"
      >
        {S.shadowEmptyA}{" "}
        <code translate="no" className={codeClass}>
          skillforge sessions import --include-local
        </code>{" "}
        {S.shadowEmptyB}
      </div>
    );
  } else {
    body = (
      <>
        <ul className="space-y-2">
          {q.data.items.map((item) => (
            <ShadowRow key={`${item.name}:${item.fingerprint}`} item={item} />
          ))}
        </ul>
        <p data-testid="me-shadow-publish-hint" className="text-sm text-muted">
          {S.shadowPublishA}{" "}
          <code translate="no" className={codeClass}>
            {"skillforge publish <folder>"}
          </code>
          .
        </p>
      </>
    );
  }
  return (
    <section data-testid="me-shadow-skills" className="space-y-3">
      <h2 className="text-base font-semibold text-ink">{S.shadowTitle}</h2>
      {body}
    </section>
  );
}
