import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { requireUser } from "../auth/guard.ts";
import { isArtifactType } from "@skillforge/core";
import { appendAudit, getArtifactByTypeName, type Database } from "../repo.ts";
import { likesCount, likedByMe, recomputeArtifactRating } from "../ratings/recompute.ts";

export type ArtifactLikesPluginOpts = { db: Database };

type LikeParams = { Params: { type: string; name: string } };

function likeReply(db: Database, artifactId: string, username: string) {
  return {
    likes_count: likesCount(db, artifactId),
    liked_by_me: likedByMe(db, artifactId, username),
  };
}

function putLike(db: Database, artifactId: string, username: string, at: string): void {
  const ins = db
    .prepare(
      "INSERT OR IGNORE INTO artifact_likes (artifact_id, username, created_at) VALUES (?, ?, ?)",
    )
    .run(artifactId, username, at);
  if (ins.changes === 0) return;
  appendAudit(db, {
    ts: at,
    actor: username,
    artifact_id: artifactId,
    version: null,
    action: "artifact_like",
  });
}

function deleteLike(db: Database, artifactId: string, username: string, at: string): void {
  const del = db
    .prepare("DELETE FROM artifact_likes WHERE artifact_id = ? AND username = ?")
    .run(artifactId, username);
  if (del.changes === 0) return;
  appendAudit(db, {
    ts: at,
    actor: username,
    artifact_id: artifactId,
    version: null,
    action: "artifact_unlike",
  });
}

function resolveLikeTarget(
  db: Database,
  request: FastifyRequest<LikeParams>,
  reply: FastifyReply,
): { artifactId: string; username: string } | null {
  if (!requireUser(request, reply)) return null;
  const { type, name } = request.params;
  if (!isArtifactType(type)) {
    void reply.code(404).send({ error: "not_found" });
    return null;
  }
  const row = getArtifactByTypeName(db, type, name);
  if (!row || row.purged_at) {
    void reply.code(404).send({ error: "not_found" });
    return null;
  }
  if (row.owner === request.user.username) {
    void reply.code(403).send({ error: "cannot_like_own" });
    return null;
  }
  return { artifactId: row.id, username: request.user.username };
}

function applyLikeChange(
  db: Database,
  target: { artifactId: string; username: string },
  action: "put" | "delete",
): { likes_count: number; liked_by_me: boolean } {
  const at = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (action === "put") putLike(db, target.artifactId, target.username, at);
    else deleteLike(db, target.artifactId, target.username, at);
    recomputeArtifactRating(db, target.artifactId, new Date(at));
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw e;
  }
  return likeReply(db, target.artifactId, target.username);
}

async function handleLike(
  db: Database,
  request: FastifyRequest<LikeParams>,
  reply: FastifyReply,
  action: "put" | "delete",
) {
  const target = resolveLikeTarget(db, request, reply);
  if (!target) return;
  return reply.code(200).send(applyLikeChange(db, target, action));
}

export const artifactLikesRoutes: FastifyPluginAsync<ArtifactLikesPluginOpts> = async (
  app,
  opts,
) => {
  const { db } = opts;

  app.put<LikeParams>("/api/v1/artifacts/:type/:name/like", async (request, reply) =>
    handleLike(db, request, reply, "put"),
  );

  app.delete<LikeParams>("/api/v1/artifacts/:type/:name/like", async (request, reply) =>
    handleLike(db, request, reply, "delete"),
  );
};
