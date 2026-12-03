import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { checkAgentCard, type Issue } from "@skillforge/core";
import { actorFromRequest } from "../actor.ts";
import { requireRole } from "../auth/guard.ts";
import type { AppConfig } from "../config.ts";
import type { Database } from "../db.ts";
import { postPublishHooks, publishGate } from "../hooks/engine.ts";
import {
  commitPublish,
  prepareArtifactPublish,
  preparePublish,
  type PrepareOk,
  type PublishResult,
} from "../publish.ts";
import { fetchAgentCard } from "../a2a/fetch-card.ts";
import { checkRegistration, registrationBody, registrationVersion } from "../a2a/register.ts";
import { a2aSection } from "../a2a/section.ts";
import { getArtifactByTypeName, getVersion } from "../repo.ts";
import { sendPublishFailure } from "./artifacts.ts";
import { readBlob } from "../blobs.ts";
import { agentCardAutoText, changedTopLevelFields, type NotesOptions } from "../publish/notes.ts";

/**
 * a2a-agent-type: `POST /api/v1/a2a-agents` registers an A2A agent (the registry fetches its card) and
 * `GET /api/v1/artifacts/a2a-agent/:name/a2a` shows the card's snapshot with the current policy's verdict.
 * Visibility of the section comes from the global :type/:name gate in app.ts.
 */

const validationFailed = (reply: FastifyReply, errors: Issue[]) =>
  reply.code(422).send({ error: "validation_failed", errors, warnings: [] });

function previousCard(db: Database, dataDir: string, name: string): unknown | null {
  const row = getArtifactByTypeName(db, "a2a-agent", name);
  if (!row?.latest_version) return null;
  const ver = getVersion(db, row.id, row.latest_version);
  const file = ver?.files.find((f) => f.path.endsWith("agent-card.json"));
  if (!file) return null;
  try {
    return JSON.parse(Buffer.from(readBlob(dataDir, file.sha256)).toString("utf8"));
  } catch {
    return null;
  }
}

function cardJson(bytes: Uint8Array): unknown | null {
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

async function publishRegistered(
  ctx: Parameters<typeof prepareArtifactPublish>[0],
  body: Parameters<typeof prepareArtifactPublish>[1],
  config: AppConfig,
  notes?: NotesOptions,
): Promise<PublishResult | { kind: "publish_blocked"; results: unknown }> {
  // The same card again is not a new version: digest_exists wins over version_exists (the card's version is the same).
  const dry = preparePublish(
    ctx.db,
    body,
    {
      username: ctx.actor,
      role: ctx.role,
      a2aRegistration: true,
    },
    notes,
  );
  const conflicts = dry.kind === "prepared" ? dry.conflicts : [];
  if (conflicts.includes("digest_exists") && !conflicts.includes("not_owner")) {
    return { kind: "digest_exists" };
  }
  const stage = prepareArtifactPublish(ctx, body, notes);
  if (stage.kind !== "ready") return stage;
  const gate = await publishGate(
    ctx.db,
    ctx.dataDir,
    ctx.actor,
    { type: "a2a-agent", name: stage.prepared.artifact?.name ?? "" },
    config,
  );
  if (gate.decision === "block") return { kind: "publish_blocked", results: gate.results };
  const withProv: PrepareOk & { provenance: { source: string; ref: string | null } } = {
    ...stage.prepared,
    provenance: stage.provenance,
  };
  return commitPublish(ctx, withProv);
}

export const a2aAgentsRoutes: FastifyPluginAsync<{ db: Database; config: AppConfig }> = async (
  app,
  opts,
) => {
  const { db, config } = opts;

  app.post("/api/v1/a2a-agents", async (request, reply) => {
    if (!requireRole(request, reply, "contributor")) return;
    const checked = checkRegistration(db, request.body);
    if (!checked.ok) return reply.code(checked.status).send(checked.payload);
    const r = checked.registration;
    const fetched = await fetchAgentCard(r.cardUrl);
    if (!fetched.ok) {
      return reply.code(502).send({ error: "a2a_card_unreachable", message: fetched.reason });
    }
    const cardErrors: Issue[] = [];
    checkAgentCard(Buffer.from(fetched.bytes).toString("utf8"), cardErrors);
    if (cardErrors.length > 0) return validationFailed(reply, cardErrors);
    const version = registrationVersion(r, fetched.bytes);
    if (version === null) return reply.code(400).send({ error: "version_invalid" });

    const actor = actorFromRequest(request);
    const ctx = {
      db,
      dataDir: config.dataDir,
      actor,
      role: request.user!.role,
      a2aRegistration: true,
    };
    const card = cardJson(fetched.bytes);
    const prev = previousCard(db, config.dataDir, r.name);
    const result = await publishRegistered(
      ctx,
      registrationBody(r, fetched.bytes, version),
      config,
      {
        notes: "auto",
        autoText: agentCardAutoText(changedTopLevelFields(prev, card)),
      },
    );
    if (result.kind === "publish_blocked") {
      return reply.code(409).send({ error: "publish_blocked", results: result.results });
    }
    if (result.kind !== "created") return sendPublishFailure(reply, result);
    void postPublishHooks(
      db,
      config.dataDir,
      actor,
      { type: "a2a-agent", name: result.artifact.name, version: result.version.version },
      config,
    );
    return reply.code(201).send({
      artifact: result.artifact,
      version: result.version,
      warnings: result.warnings,
      quality: result.quality,
      rubric: result.rubric ?? null,
      duplicates: result.duplicates,
    });
  });

  app.get<{ Params: { type: string; name: string }; Querystring: { version?: string } }>(
    "/api/v1/artifacts/:type/:name/a2a",
    async (request, reply) => {
      const { type, name } = request.params;
      if (type !== "a2a-agent") return reply.code(404).send({ error: "not_found" });
      const row = getArtifactByTypeName(db, type, name);
      const version =
        typeof request.query.version === "string" ? request.query.version : row?.latest_version;
      if (!row || row.purged_at || !version) return reply.code(404).send({ error: "not_found" });
      const section = a2aSection(db, config.dataDir, row.id, version);
      if (!section) return reply.code(404).send({ error: "not_found" });
      return reply.send(section);
    },
  );
};
