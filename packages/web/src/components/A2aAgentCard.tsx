import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getA2aSection } from "../api/client.ts";
import type { A2aSection } from "../api/types.ts";
import { STR } from "../lib/strings.ts";
import { formatDateTime } from "../i18n/index.ts";

/** The A2A part of an a2a-agent Overview (a2a-agent-type): how to reach it, how it authorizes, what it can do. */

function Frame({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <section
      data-testid="a2a-card"
      aria-busy={busy || undefined}
      className="space-y-3 rounded-sf border border-line bg-surface p-4 text-sm"
    >
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
        {STR.art.a2a.title}
      </h2>
      {children}
    </section>
  );
}

function Interfaces({ card }: { card: A2aSection }) {
  const S = STR.art.a2a;
  return (
    <div className="space-y-1">
      <h3 className="text-xs uppercase tracking-wide text-muted">{S.interfaces}</h3>
      <ul className="space-y-0.5">
        {card.interfaces.map((i) => (
          <li
            key={i.url}
            data-testid="a2a-card-interface"
            className="break-all font-mono text-xs"
            translate="no"
          >
            {i.url}
            <span className="text-muted">
              {" "}
              · {i.protocol_binding} · A2A {i.protocol_version}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Auth({ card }: { card: A2aSection }) {
  const S = STR.art.a2a;
  return (
    <div data-testid="a2a-card-auth" className="space-y-1">
      <h3 className="text-xs uppercase tracking-wide text-muted">{S.auth}</h3>
      {card.security_schemes.length === 0 ? (
        <p className="text-xs text-ink-2">{S.authNone}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {card.security_schemes.map((s) => (
            <li
              key={s.id}
              data-kind={s.kind}
              className="rounded-sf bg-surface-2 px-1.5 text-xs text-ink-2"
            >
              {S.schemeKind[s.kind] ?? s.kind}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">{S.tokenNote}</p>
    </div>
  );
}

function Skills({ card }: { card: A2aSection }) {
  const S = STR.art.a2a;
  return (
    <div className="space-y-1">
      <h3 className="text-xs uppercase tracking-wide text-muted">{S.skills}</h3>
      {card.skills.length === 0 ? (
        <p data-testid="a2a-card-no-skills" className="text-xs text-ink-2">
          {S.noSkills}
        </p>
      ) : (
        <ul className="space-y-1">
          {card.skills.map((s) => (
            <li key={s.id} data-testid="a2a-card-skill" className="text-xs">
              <span className="font-medium">{s.name}</span>
              {s.description ? <span className="text-ink-2"> — {s.description}</span> : null}
              {s.tags.length > 0 ? (
                <span className="text-muted" translate="no">
                  {" "}
                  · {s.tags.join(", ")}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Policy({ card }: { card: A2aSection }) {
  const S = STR.art.a2a;
  return (
    <div
      data-testid="a2a-card-policy"
      data-allowed={card.policy.allowed ? "1" : "0"}
      className={card.policy.allowed ? "text-ink-2" : "text-danger"}
    >
      {card.policy.allowed ? S.policyOk : S.policyViolated}
      {card.policy.reasons.length > 0 ? (
        <ul className="list-disc pl-5 text-xs" translate="no">
          {card.policy.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {card.policy.allowed ? null : <p className="text-xs text-ink-2">{S.policyHint}</p>}
    </div>
  );
}

function Snapshot({ card }: { card: A2aSection }) {
  const S = STR.art.a2a;
  return (
    <dl className="grid gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[auto_1fr]">
      <dt className="text-muted">{S.agentVersion}</dt>
      <dd translate="no">{card.agent_version ?? "—"}</dd>
      <dt className="text-muted">{S.capabilities}</dt>
      <dd>
        {S.streaming(card.capabilities.streaming)} · {S.push(card.capabilities.push_notifications)}
      </dd>
      <dt className="text-muted">{S.cardUrl}</dt>
      <dd className="break-all font-mono" translate="no">
        {card.card_url ?? "—"}
      </dd>
      <dt className="text-muted">{S.fetched}</dt>
      <dd data-testid="a2a-card-fetched">{formatDateTime(card.fetched_at)}</dd>
    </dl>
  );
}

export function A2aAgentCard({
  type,
  name,
  version,
}: {
  type: string;
  name: string;
  version: string;
}) {
  const q = useQuery({
    queryKey: ["a2a-card", name, version],
    queryFn: () => getA2aSection(name, version),
    enabled: type === "a2a-agent",
    staleTime: 30_000,
    retry: false,
  });
  if (type !== "a2a-agent") return null;
  if (q.isLoading) {
    return (
      <Frame busy>
        <p className="text-xs text-muted">{STR.common.loading}</p>
      </Frame>
    );
  }
  if (q.isError || !q.data) {
    return (
      <Frame>
        <p data-testid="a2a-card-error" role="alert" className="text-xs text-danger">
          {STR.apiErrors.request_failed}
        </p>
        <button
          type="button"
          data-testid="a2a-card-retry"
          className="min-h-8 rounded-sf border border-line px-3 py-1 text-xs"
          onClick={() => void q.refetch()}
        >
          {STR.common.retry}
        </button>
      </Frame>
    );
  }
  const card = q.data;
  return (
    <Frame>
      <Policy card={card} />
      <Interfaces card={card} />
      <Auth card={card} />
      <Skills card={card} />
      <Snapshot card={card} />
    </Frame>
  );
}
