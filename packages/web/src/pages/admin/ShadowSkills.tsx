import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAdminShadowSkills } from "../../api/client.ts";
import type { AdminShadowSkill } from "../../api/types.ts";
import { STR } from "../../lib/strings.ts";

function includeLocalCommand() {
  return (
    <code translate="no" className="rounded-sf bg-surface-2 px-1 py-0.5 text-xs">
      skillforge sessions import --include-local
    </code>
  );
}

function publishCommand() {
  return (
    <code translate="no" className="rounded-sf bg-surface-2 px-1 py-0.5 text-xs">
      {STR.adm.inventory.shadowPublishCmd}
    </code>
  );
}

function ShadowLead({ testId }: { testId?: string }) {
  const S = STR.adm.inventory;
  return (
    <p data-testid={testId} className="text-sm text-ink-2">
      {S.shadowLeadA} {includeLocalCommand()}
      {S.shadowLeadB} {publishCommand()}
      {S.shadowLeadC}
    </p>
  );
}

function ShadowRow({ item }: { item: AdminShadowSkill }) {
  const S = STR.adm.inventory;
  const fp = item.fingerprint;
  const pass =
    item.pass_rate == null ? (
      <>
        —<span className="sr-only">{S.shadowNoChecks}</span>
      </>
    ) : (
      `${Math.round(item.pass_rate * 100)}%`
    );
  return (
    <tr
      data-testid="inventory-shadow-skill"
      data-name={item.name}
      data-fingerprint={fp ?? ""}
      className="border-t border-line"
    >
      <td translate="no" className="py-1 pr-3 font-mono text-xs">
        {item.name}
      </td>
      <td className="py-1 pr-3">
        {fp ? (
          <code translate="no" title={fp}>
            {fp.slice(0, 12)}
          </code>
        ) : (
          S.shadowNoSkillMd
        )}
      </td>
      <td data-col="people" className="py-1 pr-3">
        {item.people}
      </td>
      <td data-col="agents" className="py-1 pr-3">
        {item.agents}
      </td>
      <td data-col="sessions" className="py-1 pr-3">
        {item.sessions}
      </td>
      <td data-col="pass-rate" className="py-1">
        {pass}
      </td>
    </tr>
  );
}

/** Inventory section: locally used skills that are not in the registry. */
export function ShadowSkills() {
  const S = STR.adm.inventory;
  const q = useQuery({
    queryKey: ["admin-shadow-skills"],
    queryFn: getAdminShadowSkills,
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
    body = <ShadowLead testId="inventory-shadow-empty" />;
  } else {
    body = (
      <div className="overflow-x-auto">
        <table aria-label={S.shadowTitle} className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="py-1 pr-3">
                {S.shadowColName}
              </th>
              <th scope="col" className="py-1 pr-3">
                {S.shadowColFingerprint}
              </th>
              <th scope="col" className="py-1 pr-3">
                {S.shadowColPeople}
              </th>
              <th scope="col" className="py-1 pr-3">
                {S.shadowColAgents}
              </th>
              <th scope="col" className="py-1 pr-3">
                {S.shadowColSessions}
              </th>
              <th scope="col" className="py-1">
                {S.shadowColPassRate}
              </th>
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((item) => (
              <ShadowRow key={`${item.name}:${item.fingerprint ?? ""}`} item={item} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const showLead = !q.isError && q.data && q.data.items.length > 0;
  const singleCount = q.data?.single_person_skills ?? 0;
  const singleLine =
    !q.isLoading && !q.isError && singleCount > 0 ? (
      <p data-testid="inventory-shadow-single" className="text-sm text-ink-2">
        {S.shadowSinglePerson(singleCount)}
      </p>
    ) : null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-ink">{S.shadowTitle}</h2>
      {showLead ? <ShadowLead /> : null}
      {body}
      {singleLine}
    </section>
  );
}
