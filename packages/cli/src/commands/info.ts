import { EXIT } from "../exit.ts";
import type { AppContext } from "../context.ts";
import { requireClient, setExit } from "../context.ts";

export function parseTypeName(spec: string): { type: string; name: string; version?: string } {
  const at = spec.indexOf("@");
  const main = at >= 0 ? spec.slice(0, at) : spec;
  const version = at >= 0 ? spec.slice(at + 1) : undefined;
  const slash = main.indexOf("/");
  if (slash < 0) {
    throw new Error(`expected <type>/<name>, got: ${spec}`);
  }
  return {
    type: main.slice(0, slash),
    name: main.slice(slash + 1),
    ...(version ? { version } : {}),
  };
}

function latestNotesLine(
  latest: { changelog?: string | null; changelog_source?: string | null } | null | undefined,
): string | undefined {
  const notes = latest?.changelog;
  const notesSource = latest?.changelog_source;
  if (notesSource === "pending" || !notes || !notes.trim()) return undefined;
  const first = (notes.trim().split("\n")[0] ?? notes.trim()).replace(/\r$/, "");
  const source = notesSource ?? "author";
  return "notes (" + source + "): " + first;
}

export async function runInfo(ctx: AppContext, spec: string): Promise<void> {
  const { client } = requireClient(ctx);
  const { type, name } = parseTypeName(spec);
  const res = await client.request("GET", `/api/v1/artifacts/${type}/${name}`);
  if (!res.ok) throw client.errorFromResult(res);

  if (ctx.out.json) {
    ctx.out.printJson(res.data);
    setExit(EXIT.OK);
    return;
  }

  const data = res.data as {
    artifact: {
      type: string;
      name: string;
      description: string;
      status: string;
      tags: string[];
      download_count: number;
      latest_version: string | null;
    };
    latest: {
      version: string;
      provenance?: { source?: string; ref?: string | null };
      changelog?: string | null;
      changelog_source?: string | null;
    } | null;
    versions: Array<{ version: string }>;
    install: InstallBlock;
  };

  const a = data.artifact;
  ctx.out.write(`${a.type}/${a.name}`);
  ctx.out.write(`description: ${a.description}`);
  ctx.out.write(`status: ${a.status}`);
  const versions = data.versions.map((v) => v.version).join(", ");
  ctx.out.write(`versions: ${versions}`);
  if (data.latest?.provenance) {
    const p = data.latest.provenance;
    ctx.out.write(`provenance: ${p.source}${p.ref ? `:${p.ref}` : ""}`);
  }
  const notesLine = latestNotesLine(data.latest);
  if (notesLine) ctx.out.write(notesLine);
  if (a.tags?.length) ctx.out.write(`tags: ${a.tags.join(", ")}`);
  ctx.out.write(`downloads: ${a.download_count}`);
  for (const line of formatInstallLines(data.install, a.type)) {
    ctx.out.write(line);
  }
  setExit(EXIT.OK);
}
type InstallRuntime = {
  label: string;
  supported: boolean;
  command: string | null;
  reason: string | null;
};

type InstallBlock = {
  marketplace?: boolean;
  marketplace_name: string;
  marketplace_url: string;
  plugin_name: string;
  cli?: string;
  runtimes?: InstallRuntime[];
};

/** Install lines for skillforge info, following install.marketplace from the server. */
export function formatInstallLines(install: InstallBlock, type: string): string[] {
  if (install.marketplace !== false) {
    return [
      `/plugin marketplace add ${install.marketplace_url}`,
      `/plugin install ${install.plugin_name}@${install.marketplace_name}`,
    ];
  }
  if (type === "settings") {
    return install.cli ? [install.cli] : [];
  }
  const supported = (install.runtimes ?? []).filter((r) => r.supported && r.command);
  if (supported.length > 0) {
    return supported.map((r) => `${r.label}: ${r.command}`);
  }
  const reason = install.runtimes?.[0]?.reason ?? "";
  return [`not installed: ${reason}`];
}
