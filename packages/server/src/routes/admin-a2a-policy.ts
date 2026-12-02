import { appendSystemEvent } from "../audit/journal.ts";
import type { FastifyPluginAsync } from "fastify";
import { requireRole } from "../auth/guard.ts";
import type { Database } from "../db.ts";
import {
  A2aPolicyError,
  applyA2aPolicyPatch,
  loadA2aPolicy,
  saveA2aPolicy,
} from "../a2a/policy.ts";

/** Which addresses an A2A agent card may come from, for admins (a2a-agent-type). */
export const adminA2aPolicyRoutes: FastifyPluginAsync<{ db: Database }> = async (app, opts) => {
  const { db } = opts;

  app.get("/api/v1/admin/a2a-policy", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return;
    return reply.code(200).send({ policy: loadA2aPolicy(db) });
  });

  app.put("/api/v1/admin/a2a-policy", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return;
    let next;
    try {
      next = applyA2aPolicyPatch(loadA2aPolicy(db), request.body);
    } catch (e) {
      if (e instanceof A2aPolicyError) {
        return reply.code(400).send({ error: "invalid_policy", message: e.message });
      }
      throw e;
    }
    saveA2aPolicy(db, next, request.user.username);
    appendSystemEvent(db, {
      actor: request.user.username,
      action: "a2a_policy_change",
      meta: { policy: next },
    });
    request.log.info(
      { event: "a2a_policy_change", actor: request.user.username, policy: next },
      "A2A policy changed",
    );
    return reply.code(200).send({ policy: next });
  });
};
