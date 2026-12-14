// sdlc-registry-a2a-agents: A2A agents for sdlc (sdlc E30, item B361). sdlc compares `card_digest` with the digest of
// the Agent Card it fetches itself, so the digest is the sha256 the registry lists for the stored `agent-card.json`,
// checked against the bytes read as the caller. Visibility is confirmed by `get_artifact` as the calling token before
// ctx.registry gives the A2A section (fields of the card and the verdict of the current A2A policy). Authorization
// schemes are named by kind only; SkillForge holds no token of an A2A agent.

const TYPE = "a2a-agent";
const CARD = /(^|\/)agent-card\.json$/;

/** The same refusal for an invisible, unknown or inactive A2A agent: nothing says which of them it was. */
const notAvailable = (id) =>
  new Error(`${id}: no active A2A agent of this name is visible to this token`);

async function cardFile(call, checkFile, id, artifact) {
  const listed = artifact.files.find((f) => CARD.test(f.path));
  if (!listed) throw new Error(`${id}: version ${artifact.version} has no agent-card.json`);
  const read = await call.registry("read_artifact_file", {
    type: TYPE,
    name: id,
    path: listed.path,
    version: artifact.version,
  });
  if (read.encoding !== "utf-8") throw new Error(`${id}: agent-card.json is not text`);
  checkFile(id, listed, Buffer.from(read.text, "utf8"));
  return listed;
}

/** Registers `list_a2a_agents` and `get_a2a_agent` on the sdlc-registry plugin. */
export function registerA2aTools(ctx, { tool, visible, idOf, checkFile, NONE, BY_ID }) {
  async function agent(call, id) {
    let artifact;
    try {
      artifact = await call.registry("get_artifact", { type: TYPE, name: id });
    } catch {
      throw notAvailable(id);
    }
    if (ctx.registry.getArtifact(TYPE, id)?.status !== "active") throw notAvailable(id);
    const listed = await cardFile(call, checkFile, id, artifact);
    const section = ctx.registry.a2aSection(id, artifact.version);
    if (!section)
      throw new Error(`${id}: the A2A section of version ${artifact.version} cannot be read`);
    return {
      id,
      version: artifact.version,
      card_url: section.card_url,
      card_digest: `sha256:${listed.sha256}`,
      agent_version: section.agent_version,
      interfaces: section.interfaces,
      skills: section.skills,
      security_schemes: section.security_schemes,
      policy: section.policy,
      marker: { key: "skillforge-source", value: `${TYPE}/${id}@${artifact.version}` },
    };
  }

  async function list(call) {
    const agents = [];
    for (const a of await visible(call, TYPE)) {
      const section = ctx.registry.a2aSection(a.name, a.version);
      agents.push({
        id: a.name,
        version: a.version,
        agent_version: section?.agent_version ?? null,
        card_url: section?.card_url ?? null,
        allowed: section?.policy.allowed === true,
      });
    }
    return { a2a_agents: agents };
  }

  tool(
    "list_a2a_agents",
    "sdlc team registry: active A2A agents with their version and the verdict of the A2A policy",
    NONE,
    (_a, call) => list(call),
  );
  tool(
    "get_a2a_agent",
    "sdlc team registry: one A2A agent with the digest of its stored Agent Card, its skills and the policy verdict",
    BY_ID("A2A agent"),
    (a, call) => agent(call, idOf(a)),
  );
}
