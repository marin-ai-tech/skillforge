import type { FastifyPluginAsync } from "fastify";
import { actorFromRequest } from "../actor.ts";
import { requireRole, requireUser } from "../auth/guard.ts";
import type { AppConfig } from "../config.ts";
import type { Database } from "../repo.ts";
import { MAX_SESSION_FACTS_BODY, deleteSessionFacts, parseAcceptBody } from "../sessions/facts.ts";
import {
  MAX_SESSION_RECORDS_BODY,
  acceptSessionRecords,
  deleteSessionRecords,
  parseRecordsBody,
  userSessionRecordsSummary,
} from "../sessions/records.ts";
import {
  acceptFactsAndShadow,
  deleteShadowFacts,
  listAdminShadowSkills,
  listMyShadowSkills,
} from "../sessions/shadow.ts";

export type SessionFactsPluginOpts = {
  db: Database;
  config: AppConfig;
};

export const sessionFactsRoutes: FastifyPluginAsync<SessionFactsPluginOpts> = async (app, opts) => {
  const { db, config } = opts;

  app.post(
    "/api/v1/me/session-facts",
    {
      bodyLimit: MAX_SESSION_FACTS_BODY,
    },
    async (request, reply) => {
      if (!requireUser(request, reply)) return;
      const parsed = parseAcceptBody(request.body);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      const result = acceptFactsAndShadow(db, {
        reporter: actorFromRequest(request),
        source: parsed.source,
        facts: parsed.facts,
        localFacts: parsed.localFacts,
        viewer: { username: request.user!.username, role: request.user!.role },
        retentionDays: config.sessionDataRetentionDays,
      });
      if (result.kind === "bad_request") {
        return reply.code(400).send({ error: result.error });
      }
      if (result.kind === "rate_limited") {
        return reply.code(429).send({ error: "rate_limited" });
      }
      // Without local_facts the answer is the one older clients know.
      const shadow = parsed.localFacts === undefined ? {} : { shadow: result.shadow };
      return reply.code(200).send({ ...result.counters, ...shadow });
    },
  );

  app.get("/api/v1/admin/shadow-skills", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return;
    return reply.code(200).send(listAdminShadowSkills(db));
  });

  app.get("/api/v1/me/shadow-skills", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return reply.code(200).send({
      items: listMyShadowSkills(db, actorFromRequest(request)),
    });
  });

  app.post(
    "/api/v1/me/session-records",
    {
      bodyLimit: MAX_SESSION_RECORDS_BODY,
    },
    async (request, reply) => {
      if (!requireUser(request, reply)) return;
      const parsed = parseRecordsBody(request.body);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      const result = acceptSessionRecords(db, {
        reporter: actorFromRequest(request),
        source: parsed.source,
        records: parsed.records,
        viewer: { username: request.user!.username, role: request.user!.role },
        retentionDays: config.sessionDataRetentionDays,
      });
      if (result.kind === "bad_request") {
        return reply.code(400).send({ error: result.error });
      }
      if (result.kind === "rate_limited") {
        return reply.code(429).send({ error: "rate_limited" });
      }
      return reply.code(200).send(result.counters);
    },
  );

  app.get("/api/v1/me/session-records/summary", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return reply.code(200).send(userSessionRecordsSummary(db, actorFromRequest(request)));
  });

  app.delete<{ Querystring: { source?: string } }>(
    "/api/v1/me/session-facts",
    async (request, reply) => {
      if (!requireUser(request, reply)) return;
      const source = typeof request.query.source === "string" ? request.query.source : undefined;
      const reporter = actorFromRequest(request);
      const deleted =
        deleteSessionFacts(db, reporter, source) +
        deleteShadowFacts(db, reporter, source) +
        deleteSessionRecords(db, reporter, source);
      return reply.code(200).send({ deleted });
    },
  );
};
