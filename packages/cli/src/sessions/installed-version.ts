import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { semverValid } from "@skillforge/core";

/**
 * session-fact-installed-version (#213): the version of a skill installed on this machine when a session used it.
 * Sources are our lock file of the agent folder in the project and for the user (`.skillforge-lock.json`,
 * `skill/<name>` with `installed_at`) and the sdlc record of the project (`openspec/.sdlc/team.json`, `skills.<name>`
 * from the registry with `at`). Each keeps only its latest install, so a source installed after the session does not
 * say what it held then: any such source makes the answer null (review of session-fact-installed-version). Otherwise
 * one version among the sources is the answer; none, or several, is null — guessing would be false precision. Files are
 * read here only: no path and no content leaves the machine.
 */

type Install = { version: string; at: string };

/** The agent folders whose lock files count, in the project and in the home folder. */
const AGENT_FOLDERS: Readonly<Record<string, { project: string[]; user: string[] }>> = {
  "claude-code": { project: [".claude"], user: [".claude"] },
  opencode: { project: [".opencode"], user: [path.join(".config", "opencode")] },
  qwen: { project: [".qwen"], user: [".qwen"] },
};

/** OpenCode keeps its user folder under XDG_CONFIG_HOME when that is set. */
function userFolders(harness: string, home: string, env: NodeJS.ProcessEnv): string[] {
  const xdg = env.XDG_CONFIG_HOME;
  if (harness === "opencode" && xdg && path.isAbsolute(xdg)) return [path.join(xdg, "opencode")];
  return (AGENT_FOLDERS[harness]?.user ?? []).map((d) => path.join(home, d));
}

/** An install time with a zone (`Z` or an offset): a local time would shift the comparison with the session by hours. */
const ZONED_TIME_RE = /(?:Z|[+-]\d{2}:?\d{2})$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function readJson(file: string, cache: Map<string, Obj | null>): Obj | null {
  if (cache.has(file)) return cache.get(file)!;
  let value: Obj | null = null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    value = isObj(parsed) ? parsed : null;
  } catch {
    value = null;
  }
  cache.set(file, value);
  return value;
}

function install(version: unknown, at: unknown): Install | null {
  if (typeof version !== "string" || !semverValid(version)) return null;
  if (typeof at !== "string" || !ZONED_TIME_RE.test(at) || !Number.isFinite(Date.parse(at)))
    return null;
  return { version, at };
}

function lockInstall(file: string, skill: string, cache: Map<string, Obj | null>): Install | null {
  const artifacts = readJson(file, cache)?.artifacts;
  const entry = isObj(artifacts) ? artifacts[`skill/${skill}`] : undefined;
  return isObj(entry) ? install(entry.version, entry.installed_at) : null;
}

function sdlcInstall(
  project: string,
  skill: string,
  cache: Map<string, Obj | null>,
): Install | null {
  const skills = readJson(path.join(project, "openspec", ".sdlc", "team.json"), cache)?.skills;
  const entry = isObj(skills) ? skills[skill] : undefined;
  if (!isObj(entry) || entry.source !== "registry") return null;
  return install(entry.version, entry.at);
}

export type VersionResolver = (
  project: string | undefined,
  skill: string,
  usedAt: string,
) => string | null;

export function createVersionResolver(
  harness: string,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): VersionResolver {
  const folders = AGENT_FOLDERS[harness] ?? { project: [], user: [] };
  const users = userFolders(harness, home, env);
  const cache = new Map<string, Obj | null>();
  return (project, skill, usedAt) => {
    if (!project) return null;
    const used = Date.parse(usedAt);
    const candidates = [
      ...folders.project.map((d) =>
        lockInstall(path.join(project, d, ".skillforge-lock.json"), skill, cache),
      ),
      ...users.map((d) => lockInstall(path.join(d, ".skillforge-lock.json"), skill, cache)),
      sdlcInstall(project, skill, cache),
    ].filter((c): c is Install => c !== null);
    if (candidates.some((c) => Date.parse(c.at) > used)) return null;
    const versions = new Set(candidates.map((c) => c.version));
    return versions.size === 1 ? [...versions][0]! : null;
  };
}

/** Agent folders in the session project, then for the user. Used to find a local SKILL.md. */
export function resolveAgentFolders(
  harness: string,
  project: string | undefined,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const folders = AGENT_FOLDERS[harness] ?? { project: [], user: [] };
  const projectFolders = project ? folders.project.map((d) => path.join(project, d)) : [];
  return [...projectFolders, ...userFolders(harness, home, env)];
}
