import { validateName } from "@skillforge/core";
import { ApiError, type RequestResult } from "../client.ts";
import type { AppContext } from "../context.ts";
import { requireClient, setExit } from "../context.ts";
import { EXIT } from "../exit.ts";

/**
 * a2a-agent-type: `skillforge a2a register <name> --card-url <url>`. The registry fetches the agent card itself; the
 * CLI never contacts the agent. Exit codes: 0 created, 1 the server refused, 2 bad arguments, 3 no registry,
 * 4 not signed in or not allowed.
 */

export type A2aRegisterFlags = {
  cardUrl?: string;
  description?: string;
  tag?: string[];
  version?: string;
  visibility?: string;
  team?: string;
};

const invalid = (message: string) => new ApiError(message, EXIT.INVALID_INPUT);

function registerBody(name: string, flags: A2aRegisterFlags): Record<string, unknown> {
  if (!validateName(name)) throw invalid(`name must be kebab-case: ${name}`);
  if (!flags.cardUrl) throw invalid("--card-url is required");
  if (flags.visibility !== undefined && flags.visibility !== "org" && flags.visibility !== "team") {
    throw invalid("--visibility must be org or team");
  }
  if (flags.visibility === "team" && !flags.team) throw invalid("--visibility team needs --team");
  return Object.fromEntries(
    Object.entries({
      name,
      card_url: flags.cardUrl,
      description: flags.description,
      tags: flags.tag && flags.tag.length > 0 ? flags.tag : undefined,
      version: flags.version,
      visibility: flags.visibility,
      owner_team: flags.team,
    }).filter(([, v]) => v !== undefined),
  );
}

/** The server's refusal with every problem it named; code 1, or 4 for a sign-in or role refusal. */
function refusal(res: RequestResult, fromResult: (r: RequestResult) => ApiError): ApiError {
  const base = fromResult(res);
  if (res.status === 401 || res.status === 403) return base;
  const problems = (
    res.data as { errors?: Array<{ code?: unknown; message?: unknown }> } | undefined
  )?.errors;
  const lines = Array.isArray(problems)
    ? problems.map((p) => `${String(p.code)}: ${String(p.message)}`)
    : [];
  const message = [base.message, ...lines].join("\n");
  return new ApiError(message, EXIT.VALIDATION, res.status, res.data);
}

export async function runA2aRegister(
  ctx: AppContext,
  name: string,
  flags: A2aRegisterFlags,
): Promise<void> {
  const body = registerBody(name, flags);
  const { client } = requireClient(ctx);
  const res = await client.request("POST", "/api/v1/a2a-agents", { body });
  if (!res.ok) throw refusal(res, (r) => client.errorFromResult(r));
  const data = res.data as {
    artifact: { type: string; name: string; status: string };
    version: { version: string };
  };
  if (ctx.out.json) ctx.out.printJson(data);
  else {
    ctx.out.write(
      `${data.artifact.type}/${data.artifact.name}@${data.version.version}: registered, status ${data.artifact.status}`,
    );
  }
  setExit(EXIT.OK);
}
