# Server plugins

This page is for the people who run a SkillForge server. It explains server plugins: how an admin installs,
enables and configures them, what a plugin can add to the registry, which trust rules apply, and how the
bundled `review-assistant` plugin works. Server plugins are different from the `plugin` artifact type, which
is a Claude Code plugin bundle published in the catalog (see [Artifact types](05-artifact-types.md)).

## Trust model first

A server plugin is JavaScript that runs inside the SkillForge process, with the same privileges as the server
and full access to its database. The ownership and visibility rules do not sandbox it. Install only plugins
you would trust as application code on that host, and only an admin with access to the server's file system
can install one.

## Installing a plugin

Plugins live on the server file system, in `SKILLFORGE_PLUGINS_DIR` (default `<data_dir>/plugins`). Every
subfolder that contains `skillforge-plugin.json` is a candidate plugin.

1. Copy the plugin folder into the plugins directory, for example `<data_dir>/plugins/hello/`.
2. Restart the server. Plugins are loaded at startup, after database migrations and before the server
   accepts traffic.
3. Open **Plugins** in the user menu (`/admin/plugins`) and check the status of the new row.

Release builds also carry the `review-assistant` and `sdlc-registry` plugins in `SKILLFORGE_BUNDLED_PLUGINS_DIR`. A plugin of the
same name in your plugins directory replaces the bundled one.

To stop loading every plugin without deleting folders, start the server with
`SKILLFORGE_PLUGINS_DISABLED=true`.

## The manifest

```json
{
  "name": "hello",
  "version": "1.0.0",
  "api": 1,
  "description": "Routes, a migration, events and UI contributions.",
  "main": "index.js",
  "capabilities": ["routes", "events", "db", "ui"],
  "config_schema": {
    "type": "object",
    "properties": {
      "greeting": { "type": "string", "default": "Hello from config" },
      "shout": { "type": "boolean", "default": false }
    }
  }
}
```

| Field | Rule |
|---|---|
| `name` | kebab-case, at most 64 characters, equal to the folder name |
| `version` | the plugin's version |
| `api` | must be `1` |
| `description` | optional, at most 200 characters |
| `main` | the ES module to load, default `index.js`; must stay inside the plugin folder |
| `capabilities` | mostly informational; `process`, `llm` and `mcp` are required to use those APIs |
| `enabled_by_default` | optional, default `true`; with `false` the plugin stays off until an admin turns it on |
| `config_schema` | properties of type `string`, `number`, `boolean` or `array`, with defaults; drives the admin JSON editor |

## Load status and failures

Each plugin ends up in one of three states, shown on `/admin/plugins` and counted in
`GET /api/v1/health` as `plugins: { loaded, errors, disabled }`:

- `loaded` — `register(ctx)` ran without errors;
- `disabled` — an admin turned it off; `register` is skipped;
- `error` — the manifest, the module import, a migration or `register` failed; the row shows the message.

Failures are isolated: a broken plugin becomes `error` while the other plugins and the core server keep
running.

## Administering plugins

The **Plugins** page (`/admin/plugins`, admins only) shows the plugins directory, a trust notice, and a row
per plugin with name, version, description, status, error text and a summary of what it contributes.

- **Enable or disable.** The toggle stores the flag; the change takes effect after a restart, and the row
  shows "restart required" until then. A disabled plugin's badges are hidden.
- **Configure.** Edit the JSON configuration and save. The server validates it against `config_schema`; on
  success the plugin sees the new values immediately, without a restart. An invalid value or unknown key is
  refused with `config_invalid`.

The same operations are available as `GET /api/v1/admin/plugins` and `PATCH /api/v1/admin/plugins/<name>`.
Other roles get `403`.

## What a plugin can add

The module exports `register(ctx)`. The context offers:

| Area | What it gives |
|---|---|
| `logger` | console output prefixed with the plugin name |
| `config.get()` | the stored configuration merged with schema defaults, re-read on every call |
| `routes.register`, `routes.public` | HTTP handlers under `/api/v1/ext/<name>`; public ones answer without sign-in |
| `auth.requireRole` | role checks inside a handler |
| `events.on` | registry events (see below) |
| `db.migrate`, `db.prepare`, `db.exec` | SQL migrations and queries; tables and indexes must be named `ext_<name>_*` |
| `registry` | read-only access to artifacts, versions and files, the A2A section of an `a2a-agent` version (`a2aSection`, with the verdict of the current A2A policy), plus `addEvidence`, `setBadge`, `clearBadge` |
| `notifications.send` | in-app notifications of kind `plugin` |
| `ui.nav`, `ui.page`, `ui.artifactTab` | a header link, a markdown page under `/ext/<plugin>/<page>`, and a tab on the artifact page after Install |
| `process.spawnIsolated` | start an external process without a shell (needs the `process` capability) |
| `llm` | call the model connected on the Assistant page by purpose; the key never reaches the plugin (needs `llm`) |
| `mcp.tool` | an MCP tool on `/mcp` (needs `mcp`); see below |

Event handlers run after the database commit. An exception in a handler is logged and never fails the
original request. The events are:

- `artifact.published`, `artifact.transitioned`, `version.validated`, `artifact.purged`;
- `agent.scanned` — a snapshot was saved, with its status summary;
- `comment.created` — with an excerpt of at most 200 characters and the mentions;
- `notification.created`;
- `news.published` — a news item: kind, artifact with its `visibility` and owner `team`, version, statuses, the
  post's title, team and `important` flag, and a link; once per item, a scheduled post when its time comes;
- `news.summary` — a user's news summary for the period: `username`, `email` (or null), `period`, `items`;
- `auth.login`, `server.started`.

A plugin that stores content derived from a version must delete it when it receives `artifact.purged`.

A plugin that forwards news decides what leaves the registry: `news.published` carries the artifact's visibility and
team, so a webhook can drop the news of teams it should not reach. A minimal forwarder:

```js
export function register(ctx) {
  ctx.events.on("news.published", async (evt) => {
    const { url, team } = ctx.config.get();
    if (!url || (evt.item.artifact?.team && evt.item.artifact.team !== team)) return;
    await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(evt) });
  });
}
```

### MCP tools

`ctx.mcp.tool({ name, description, inputSchema, audience? }, handler)` adds a tool to `tools/list` and
`tools/call` of `/mcp`. The name is `a-z0-9_`, starts with a letter, at most 64 characters, and may not be the name
of a built-in tool or of a tool another plugin declared first — either stops the plugin with a load error.
`audience: "integration"` hides the tool from ordinary MCP tokens: only a token created with `integration: true`
sees and calls it.

`handler(args, call)` returns the result object or throws (the message goes back as `isError`). `call.caller` is
`{ username, role, integration }`; `call.registry(name, args)` calls a built-in tool — `search_artifacts`,
`get_artifact`, `read_artifact_file`, `read_artifact_files`, `record_usage`, `list_news` — as the same token, so the plugin
sees and reports exactly what the token may. A handler has 30 seconds. A disabled plugin's tools disappear at once.

### Visibility

`ctx.registry` reads as the server, not as a person. `registry.listArtifacts` returns only `org` artifacts unless it is
called with `includeTeam: true`; `getArtifact`, `getVersion`, `readFile` and `a2aSection` do not check who is asking. A
plugin that answers a person must check access itself or read through `call.registry` in an MCP tool.

### Badges

`registry.setBadge(type, name, badge)` puts a short badge on the artifact card: an `id`, a tone `ok`, `info`,
`warn` or `danger`, a `label` of at most 40 characters, and optional `labels` with the text per interface
language. The catalog never calls plugin code per card; it shows the stored badge.

### Notifications

```js
await ctx.notifications.send({
  users: ["alice", "bob"],            // at most 20, de-duplicated
  title: "Review finished",           // at most 120 characters
  text: "Optional detail",            // at most 500 characters
  url: "/artifacts/skill/x",
  artifact: { type: "skill", name: "x" },
  version: "1.2.0",
});
```

Notifications go only to users who can see the artifact (when one is given) and who allow plugin
notifications. A plugin may send at most 200 per hour. Send plain text, not HTML, and prefer registry paths
over external links.

### Extension pages

Pages added with `ui.page` render as markdown at `/ext/<plugin>/<page>`; raw HTML is skipped, never executed.
Their header links appear after News for everyone who can read the registry, including anonymous visitors
when public read is on. If a link disappears, check the plugin's status on `/admin/plugins`.

## The review-assistant plugin

`review-assistant` adds an independent review of artifact versions on the artifact page's **Review** tab.

- **Run.** A reviewer or admin starts a run on the tab, or, with the plugin option `auto_on_publish`, every
  publish starts one. Several external reviewers, each a different model, audit the version against a
  checklist. A judge merges their findings with an agreement count. One run per version at a time.
- **Findings.** Each finding has a category, a file and line, a severity, the agreement count and a
  suggestion. A reviewer decides each one: **Fix**, **Verify**, **Defer** (with a reason) or **Reject**.
  Decisions are recorded with the reviewer's name, and the publisher of the version is notified of each
  decision.
- **Result.** A finished run by external reviewers is stored as evidence on the version, and the artifact
  card gets a badge such as "Review: 2 findings" or "Review: clean".

Reviewers are defined by the operator in the JSON file named by `SKILLFORGE_REVIEWERS_FILE`. The plugin reads
it at the start of every run, so models can be added or removed without a restart. Without a file, or with an
empty list, a run answers `reviewers_not_configured`.

```json
{
  "reviewers": [
    { "id": "strict", "command": ["claude", "-p", "--output-format", "json"], "env": {} },
    { "id": "lenient", "command": ["codex", "exec", "--sandbox", "read-only"], "env": {} }
  ]
}
```

Each entry has an `id`, a `command` as an argument array, an optional `env` and an optional `timeout_s`
(default 300). Reviewers must run without tools, so that they cannot read the operator's files or tokens or
reach the network: for Claude Code, `claude -p` with an empty tool list and `--output-format json`; for
Codex, `codex exec --sandbox read-only`. The plugin starts them directly, without a shell, passes an allowlisted
environment plus the entry's `env`, and kills the whole process tree on timeout. A task carries at most 512 KiB of the
version's text files.

The file may also name a `judge`, `{ "command": [...], "timeout_s": 300 }`: a command that gets the findings of all
reviewers and returns the merged list. Without it, or when it fails, the plugin merges the findings itself. Two plugin
options limit a run: `reviewers` (the ids to use) and `max_findings` (50 by default, per reviewer).

### Skill checks with the connected model

When a model is connected on the Assistant page and skill checks are on, every published skill version also
gets a background check by the single reviewer `llm`, with no reviewers file needed. Publishing does not wait
for it. A finding is kept only if its quote is really in the file. A check does not change the status and
does not count as review evidence; no findings does not mean the skill is safe. See
[Backups and operations](20-backups-and-operations.md) for the model settings.

## The sdlc-registry plugin

The built-in `sdlc-registry` plugin answers the team registry of sdlc (`team.registry` in `sdlc.yaml`) on SkillForge's
own `/mcp`: `list_roles` and `get_role` (agents tagged `sdlc-role`), `list_skills` and `get_skill` (every file of a
skill in one call, with sdlc's checksum), `list_rules` and `get_rule`, and `list_a2a_agents` and `get_a2a_agent`
(active A2A agents with the verdict of the current A2A policy; `get_a2a_agent` adds `card_digest`, the sha256 of the
stored `agent-card.json`, checked against the bytes read, which sdlc compares with the card it fetches). It reads only through the built-in tools as the
calling token. `report_outcome`, for integration tokens only, turns an approved or rejected sdlc gate into `assigned`
usage reports for the skills of the roles of its stage; they do not change Transfer Rate. The outcomes `approved` and `passed` count as helped; `rejected`, `rework` and
`failed` as not helped; other outcomes are skipped. The stage is the event's
`stage` field (sdlc 0.32.1 and later), or for an older event the stage of its gate (intent → plan, spec → design,
plan → build, verify and qa → test, review and release → deploy); roles list stages, not gate names. An event of a
change is keyed by project, change, stage and outcome (`report_id` is a hash of them, `occurrence_id` the event id), so a
repeated check of the same change adds to the report's `repeats` instead of a second report; an event without a change
is keyed by its id. The plugin is off until an
administrator turns it on (`enabled_by_default: false` in its manifest). The in-app help topic
`getting-started/sdlc-registry` describes it for users.

## See also

- [Self-hosting](03-self-hosting.md) — environment variables, including the plugin and reviewer settings.
- [Quality and security](09-quality-and-security.md) — the review assistant in the review flow.
- In-app help: `getting-started/plugins`, `pages/admin-plugins`, `pages/ext-page`,
  `getting-started/notifications-for-plugins`, `getting-started/review-assistant`.
