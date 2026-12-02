import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getA2aPolicy, putA2aPolicy } from "../api/client.ts";
import { STR } from "../lib/strings.ts";
import { errorText } from "../i18n/index.ts";
import { HelpTip } from "./HelpTip.tsx";
import { Button } from "./Button.tsx";

/** Which addresses an A2A agent card may come from (a2a-agent-type); admin page only, the same form as MCP's. */
export function A2aPolicyPanel() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["a2a-policy"], queryFn: getA2aPolicy });
  const [origins, setOrigins] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    if (q.data) setOrigins(q.data.policy.card_origins.join("\n"));
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      putA2aPolicy({
        card_origins: origins
          .split(/\s+/)
          .map((o) => o.trim())
          .filter(Boolean),
      }),
    onSuccess: (next) => {
      setMessage({ text: STR.adm.lifecycle.a2aSaved, error: false });
      queryClient.setQueryData(["a2a-policy"], next);
    },
    onError: (e) => setMessage({ text: errorText(e), error: true }),
  });
  const S = STR.adm.lifecycle;
  if (q.isError) {
    return (
      <section
        id="policies-a2a"
        tabIndex={-1}
        data-testid="a2a-policy"
        className="space-y-2 rounded-sf border border-line bg-surface p-4 text-sm scroll-mt-[calc(var(--sf-header-h)+8px)]"
      >
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{S.a2aTitle}</h2>
        <p role="alert" className="text-danger">
          {S.a2aLoadFailed} {errorText(q.error)}
        </p>
        <button
          type="button"
          data-testid="a2a-policy-retry"
          className="min-h-8 rounded-sf border border-line px-3 py-1 text-xs"
          onClick={() => void q.refetch()}
        >
          {STR.common.retry}
        </button>
      </section>
    );
  }
  if (!q.data) {
    return (
      <section
        id="policies-a2a"
        tabIndex={-1}
        data-testid="a2a-policy"
        className="space-y-3 rounded-sf border border-line bg-surface p-4 text-sm scroll-mt-[calc(var(--sf-header-h)+8px)]"
      >
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{S.a2aTitle}</h2>
      </section>
    );
  }
  return (
    <section
      id="policies-a2a"
      tabIndex={-1}
      data-testid="a2a-policy"
      className="space-y-3 rounded-sf border border-line bg-surface p-4 text-sm scroll-mt-[calc(var(--sf-header-h)+8px)]"
    >
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{S.a2aTitle}</h2>
      {q.data.policy.card_origins.length === 0 ? (
        <p data-testid="a2a-policy-empty" className="text-ink-2">
          {S.a2aEmpty}
        </p>
      ) : null}
      <label className="block space-y-1">
        <span className="text-ink-2">{S.a2aOrigins}</span>
        <textarea
          data-testid="a2a-policy-origins"
          rows={4}
          className="w-full rounded-sf border border-line bg-bg px-2 py-1.5 font-mono text-xs"
          value={origins}
          aria-describedby="a2a-policy-hint"
          onChange={(e) => {
            setOrigins(e.target.value);
            setMessage(null);
          }}
        />
        <span id="a2a-policy-hint" className="text-xs text-muted">
          {S.a2aOriginsHint}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <HelpTip action="a2a-policy-save">
          <Button
            type="button"
            data-testid="a2a-policy-save"
            pending={save.isPending}
            onClick={() => save.mutate()}
            className="rounded-sf bg-accent px-3 py-1.5 text-on-accent disabled:opacity-50"
          >
            {S.a2aSave}
          </Button>
        </HelpTip>
        {message ? (
          <span
            data-testid="a2a-policy-message"
            role={message.error ? "alert" : "status"}
            className={message.error ? "text-danger" : "text-ink-2"}
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </section>
  );
}
