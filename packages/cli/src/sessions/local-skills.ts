import fs from "node:fs";
import path from "node:path";
import { assessQuality, mainFileFingerprint, parseArtifact } from "@skillforge/core";
import type { SessionFact } from "./adapter.ts";
import { resolveAgentFolders } from "./installed-version.ts";

/** Names that may leave the machine as a local fact; others stay in skipped_unknown only. */
const LOCAL_SKILL_NAME_RE = /^[a-z0-9][a-z0-9:_-]{0,127}$/;

/** A SKILL.md larger than this is treated as unreadable (fingerprint null). */
const MAX_SKILL_MD_BYTES = 16 * 1024 * 1024;

export type LocalSkillFact = {
  name: string;
  fingerprint: string | null;
  session_key: string;
  used_at: string;
  verification: SessionFact["verification"];
  basis?: SessionFact["basis"];
  model?: string;
};

/** Fingerprint and context estimate of a found local SKILL.md (context is 0 when the file is missing). */
export type LocalSkillResolution = {
  fingerprint: string | null;
  contextTokens: number;
};

export function isLocalSkillName(name: string): boolean {
  return LOCAL_SKILL_NAME_RE.test(name);
}

type CacheEntry = { found: boolean; fingerprint: string | null; contextTokens: number };

/** Estimate every_turn + on_use of a SKILL.md with the core function behind quality.context. */
function contextTokensOf(text: string): number {
  const parsed = parseArtifact({ type: "skill", files: [{ path: "SKILL.md", content: text }] });
  if (!parsed.ok) return 0;
  const cost = assessQuality(parsed.artifact).context;
  return (cost?.every_turn ?? 0) + (cost?.on_use ?? 0);
}

function readLocalSkill(file: string): CacheEntry {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_SKILL_MD_BYTES) {
      return { found: true, fingerprint: null, contextTokens: 0 };
    }
    const text = fs.readFileSync(file, "utf8");
    return {
      found: true,
      fingerprint: mainFileFingerprint("skill", text),
      contextTokens: contextTokensOf(text),
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EINVAL" || code === "ENAMETOOLONG") {
      return { found: false, fingerprint: null, contextTokens: 0 };
    }
    return { found: true, fingerprint: null, contextTokens: 0 };
  }
}

/**
 * Resolves the body fingerprint and context estimate of a local SKILL.md.
 * Cache is per (agent folder, name) within a run. Missing or unreadable file yields fingerprint null and 0 tokens.
 */
export function createLocalSkillResolver(
  harness: string,
  home?: string,
  env?: NodeJS.ProcessEnv,
): (project: string | undefined, name: string) => LocalSkillResolution {
  const cache = new Map<string, CacheEntry>();
  return (project, name) => {
    for (const folder of resolveAgentFolders(harness, project, home, env)) {
      const key = folder + "\u0000" + name;
      let entry = cache.get(key);
      if (!entry) {
        entry = readLocalSkill(path.join(folder, "skills", name, "SKILL.md"));
        cache.set(key, entry);
      }
      if (entry.found)
        return { fingerprint: entry.fingerprint, contextTokens: entry.contextTokens };
    }
    return { fingerprint: null, contextTokens: 0 };
  };
}

/** Fields that may leave the machine: never project, version, path, or text. */
export function toLocalSkillFact(
  fact: SessionFact,
  fingerprint: string | null,
  withModel: boolean,
): LocalSkillFact {
  return {
    name: fact.skill,
    fingerprint,
    session_key: fact.session_key,
    used_at: fact.used_at,
    verification: fact.verification,
    ...(fact.basis ? { basis: fact.basis } : {}),
    ...(withModel && fact.model ? { model: fact.model } : {}),
  };
}
