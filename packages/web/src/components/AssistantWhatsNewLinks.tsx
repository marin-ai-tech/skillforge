import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { getAssistantStatus } from "../api/assistant.ts";
import { HelpTip } from "./HelpTip.tsx";
import { STR } from "../lib/strings.ts";

function useAssistantShown(): boolean {
  const status = useQuery({
    queryKey: ["assistant-status"],
    queryFn: getAssistantStatus,
    staleTime: 30_000,
  });
  return !!status.data && (status.data.available || status.data.reason === "sign_in");
}

/** Versions tab: open a consultation about this artifact when the assistant is available (or needs sign-in). */
export function ArtifactAskWhatsNewLink({ type, name }: { type: string; name: string }) {
  const shown = useAssistantShown();
  if (!shown) return null;
  const ref = `${type}/${name}`;
  return (
    <HelpTip action="artifact-ask-whats-new">
      <Link
        data-testid="artifact-ask-whats-new"
        to={`/help?assistant=consult&topic=pages/artifact&artifact=${encodeURIComponent(ref)}`}
        className="inline-flex min-h-6 items-center py-1 text-sm text-accent underline"
      >
        {STR.tips.help.assistant.askWhatsNewLink}
      </Link>
    </HelpTip>
  );
}

/** My agents: open onboarding when the assistant is available (or needs sign-in) and the user has at least one agent. */
export function MeAgentsWhatsNewLink({ hasAgents }: { hasAgents: boolean }) {
  const shown = useAssistantShown();
  if (!shown || !hasAgents) return null;
  return (
    <HelpTip action="me-agents-whats-new">
      <Link
        data-testid="me-agents-whats-new"
        to="/help?assistant=onboarding"
        className="inline-flex min-h-6 items-center py-1 text-sm text-accent underline"
      >
        {STR.tips.help.assistant.agentsWhatsNewLink}
      </Link>
    </HelpTip>
  );
}
