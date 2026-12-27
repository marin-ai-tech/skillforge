# CLI reference

> Every `skillforge` command with its options, and what the exit codes mean. Task-by-task recipes are in the
> [Cookbook](21-cookbook.md); `skillforge <command> --help` prints the same options in the terminal.

## Options every command shares

| Option | Meaning |
|---|---|
| `--url <base>` | Address of the registry |
| `--token <token>` | API token for this call; it may stay in the shell history, so prefer `SKILLFORGE_TOKEN` or `login` |
| `--profile <name>` | A saved sign-in; default: `SKILLFORGE_PROFILE`, then `.skillforge/profile` in the project, then the default sign-in |
| `--json` | Print only JSON to stdout |
| `--no-color` | No colors |
| `-h`, `--help` | Help of the command |

In `evidence add` the address of the registry is `--registry`, because `--url` is the link to the evidence there.
`plugin-dir` takes only `--url` and `--token`: Claude Code runs it.

## Exit codes

| Code | Meaning |
|---:|---|
| 0 | Success |
| 1 | The registry or the check refused it: validation, a policy, you are not the owner |
| 2 | A wrong argument, or a conflict: the version or the content already exists |
| 3 | No registry configured, or it does not answer |
| 4 | Not signed in, or not allowed; the message names the reason |
| 5 | Local changes block the install, update or removal |
| 6 | Not found |

`sync` goes on after an artifact it cannot install and ends with the worst code. Errors go to stderr.

## Environment variables

| Variable | Meaning |
|---|---|
| `SKILLFORGE_URL` | Address of the registry |
| `SKILLFORGE_TOKEN` | API token; ignored when a profile is chosen with `--profile`, `SKILLFORGE_PROFILE` or `.skillforge/profile` |
| `SKILLFORGE_PROFILE` | Name of the saved sign-in |
| `SKILLFORGE_CONFIG` | Path of the config file with the sign-ins |
| `SKILLFORGE_CACHE_DIR` | Folder of the plugin cache used by `plugin-dir` |
| `SKILLFORGE_SESSIONS_ROOT` | Folder with session logs for `sessions import`, instead of `--root` |
| `NO_COLOR` | Any value turns colors off |

## Signing in and checking

### `login`

`skillforge login`

Log in and store credentials in the local config.

| Option | Meaning |
|---|---|
| `--username <user>` | Username for password login |
| `--password-stdin` | Read password from stdin |
| `--mcp-token-stdin` | Read a token with MCP consent from stdin and save it for the stdio bridge (skillforge mcp) |
| `--name <name>` | Config entry name (default: host[:port]) |

### `logout`

`skillforge logout`

Revoke the stored token and remove the config entry.

### `whoami`

`skillforge whoami`

Show the current authenticated user.

### `profile list`

`skillforge profile list`

List CLI profiles; tokens are never printed.

### `health`

`skillforge health`

Check SkillForge server health.

### `doctor`

`skillforge doctor`

Health/status checklist, or download an admin diagnostics bundle (--bundle).

| Option | Meaning |
|---|---|
| `--bundle` | Download an admin diagnostics bundle from the server |
| `--output <path>` | Output path for --bundle archive |

### `project status`

`skillforge project status`

Compare local install lock to the registry (exit codes; --json: ok/checks/status/summary).

| Option | Meaning |
|---|---|
| `--into <dir>` | Install root (default: runtime project dir / .claude) |

## Finding artifacts

### `search`

`skillforge search <query>`

Search artifacts.

| Option | Meaning |
|---|---|
| `--type <type>` | Filter by type |
| `--status <status>` | Filter by status |
| `--tag <tag>` | Filter by tag |
| `--limit <n>` | Page size |

### `list`

`skillforge list`

List artifacts.

| Option | Meaning |
|---|---|
| `--type <type>` | Filter by type |
| `--status <status>` | Filter by status |
| `--tag <tag>` | Filter by tag |
| `--team <name>` | Filter by owner team |
| `--owner <user>` | Filter by owner username |
| `--label <label>` | Filter by registry label |
| `--visibility <visibility>` | Filter by visibility: org \| team |
| `--limit <n>` | Page size |

### `info`

`skillforge info <type/name>`

Show artifact details and install commands.

### `suggest`

`skillforge suggest`

Suggest registry skills for this project from local signals (needs consent).

| Option | Meaning |
|---|---|
| `--dir <path>` | Project directory (default: current) |
| `--accept` | Agree that the CLI reads file and dependency names of this project |
| `--revoke` | Withdraw the consent |

### `news`

`skillforge news`

Show registry news you can see (date, kind, text, link); --json prints the API answer. Needs a personal API token.

| Option | Meaning |
|---|---|
| `--since <date>` | Only news after this ISO 8601 date or date-time |
| `--unread` | Only news newer than your seen mark (see skillforge news seen) |
| `--kind <kinds>` | Comma-separated kinds: new_artifact, new_version, status_change, post |
| `--limit <n>` | Page size |

### `news seen`

`skillforge news seen`

Mark the news feed seen: --unread then shows only newer news.

## Publishing

### `validate`

`skillforge validate <path>`

Validate an artifact directory or file without publishing.

| Option | Meaning |
|---|---|
| `--type <type>` | Artifact type |
| `--name <name>` | Artifact name override |
| `--description <text>` | Description override |
| `--version <version>` | Version |
| `--changelog <text>` | Changelog |
| `--provenance <source[:ref]>` | Provenance source[:ref] |

### `publish`

`skillforge publish <path>`

Validate and publish an artifact.

| Option | Meaning |
|---|---|
| `--type <type>` | Artifact type |
| `--name <name>` | Artifact name override |
| `--description <text>` | Description override |
| `--version <version>` | Version |
| `--changelog <text>` | Changelog |
| `--provenance <source[:ref]>` | Provenance source[:ref] |
| `--visibility <visibility>` | Scope: org \| team (first publish) |
| `--team <name>` | Owner team when --visibility team |
| `--agents <list>` | Agents the artifact is for, e.g. claude-code>=2.1,codex |
| `--suggest-notes` | Ask the model for a release notes draft and print it, without publishing |

### `a2a register`

`skillforge a2a register <name>`

Register an A2A agent by the address of its agent card (a candidate for review).

| Option | Meaning |
|---|---|
| `--card-url <url>` | Address of the agent card, e.g. https://host/.well-known/agent-card.json |
| `--description <text>` | Description (default: the card's) |
| `--tag <tag>` | Tag (repeatable) |
| `--version <semver>` | Version (default: the card's version when it is semver) |
| `--visibility <scope>` | org or team |
| `--team <name>` | Owner team when --visibility team |

### `pack install`

`skillforge pack install <name[@version]>`

Install a pack (or one role of it) at its pinned versions.

| Option | Meaning |
|---|---|
| `--role <role>` | Only this role |
| `--into <dir>` | Install root (default: .claude) |
| `--runtime <id>` | Target agent runtime: claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon (default: claude-code) |
| `--scope <scope>` | Runtime scope: project (default) or user |
| `--force` | Overwrite local changes |
| `--allow-weaker-restrictions` | Install an agent even if this runtime cannot enforce all of its tool restrictions (recorded in the lock) |

### `pack publish`

`skillforge pack publish <file>`

Publish a method pack version from a JSON file (or only check it with --dry-run).

| Option | Meaning |
|---|---|
| `--dry-run` | Only check the pack; print every problem, publish nothing |

### `pack show`

`skillforge pack show <name[@version]>`

Show a method pack version: who published it, roles and items.

### `pack list`

`skillforge pack list`

List team method packs.

### `metadata set`

`skillforge metadata set <type/name>`

Set or reset artifact metadata.

| Option | Meaning |
|---|---|
| `--display-name <text>` | Display name |
| `--description <text>` | Description |
| `--tags <list>` | Comma-separated tags |
| `--reset <field>` | Reset display_name, description, or tags |

### `evidence add`

`skillforge evidence add <type/name@version>`

Add an evidence record to a version you can publish.

| Option | Meaning |
|---|---|
| `--kind <kind>` | gate \| run \| diff \| review \| eval \| ablation |
| `--url <url>` | Evidence link: http(s) URL or registry path starting with / |
| `--file <path>` | Evidence document: a UTF-8 text file up to 64 KiB (instead of --url) |
| `--summary <text>` | Short summary (max 500 chars; no secrets) |
| `--tasks <n>` | Ablation tasks (1..1000) |
| `--passed-with <n>` | Ablation passed with skill |
| `--passed-without <n>` | Ablation passed without skill |
| `--runner <id>` | Optional ablation runner label (max 64) |
| `--registry <base>` | Registry base URL |

### `harvest sessions`

`skillforge harvest sessions`

Draft a rule from rules you keep asking your agent for (local session logs, no network).

| Option | Meaning |
|---|---|
| `--dir <path>` | Session logs (default: ~/.claude/projects) |
| `--out <dir>` | Where to write rules/<name>.md (or skills/<name>/SKILL.md) |
| `--name <name>` | Draft name, kebab-case |
| `--min <n>` | How many times a rule must recur (default 3) |
| `--type <type>` | rule (default) or skill |

## Installing

### `install`

`skillforge install <type/name[@spec]>`

Install an artifact bundle into a local directory.

| Option | Meaning |
|---|---|
| `--into <dir>` | Install root (default: .claude) |
| `--runtime <id>` | Target agent runtime: claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon (default: claude-code) |
| `--scope <scope>` | Runtime scope: project (default) or user |
| `--force` | Overwrite local changes |
| `--allow-downgrade` | Allow installing a lower version than the installed one |
| `--allow-risky` | Install even if the registry's security scan failed |
| `--allow-weaker-restrictions` | Install an agent even if this runtime cannot enforce all of its tool restrictions (recorded in the lock) |

### `sync`

`skillforge sync`

Install or update artifacts matching filters; optional prune.

| Option | Meaning |
|---|---|
| `--into <dir>` | Install root (default: .claude) |
| `--runtime <id>` | Target agent runtime: claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon (default: claude-code) |
| `--scope <scope>` | Runtime scope: project (default) or user |
| `--status <status>` | Filter by status |
| `--type <type>` | Filter by type |
| `--tag <tag>` | Filter by tag |
| `--prune` | Remove installed artifacts not in the filtered set |
| `--force` | Overwrite local changes |
| `--allow-downgrade` | Allow moving to a lower version than the installed one |
| `--allow-risky` | Install even if the registry's security scan failed |
| `--allow-weaker-restrictions` | Install an agent even if this runtime cannot enforce all of its tool restrictions (recorded in the lock) |

### `outdated`

`skillforge outdated`

Show installed versions against the pinned (wanted) and latest versions.

| Option | Meaning |
|---|---|
| `--into <dir>` | Install root (default: .claude) |
| `--runtime <id>` | Target agent runtime: claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon (default: claude-code) |
| `--scope <scope>` | Runtime scope: project (default) or user |
| `--notes` | Print release notes of versions newer than the installed one |

### `uninstall`

`skillforge uninstall <type/name>`

Remove an installed artifact and its lock entry.

| Option | Meaning |
|---|---|
| `--into <dir>` | Install root (default: .claude) |
| `--runtime <id>` | Target agent runtime: claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon (default: claude-code) |
| `--scope <scope>` | Runtime scope: project (default) or user |
| `--force` | Remove even if your team requires it |

### `settings apply`

`skillforge settings apply <settings/name[@version]>`

Merge a settings/<name> profile into user, project, or local settings.

| Option | Meaning |
|---|---|
| `--scope <scope>` | Target scope: user \| project \| local |
| `--dry-run` | Print changes without writing |

### `plugin-dir`

`skillforge plugin-dir <type/name@version>`

Print the path of a ready Claude Code plugin directory (marketplace command source); cached per version.

## Usage and metrics

### `report-usage`

`skillforge report-usage <type/name>`

Report how often an artifact was applied and how often it helped (Transfer Rate).

| Option | Meaning |
|---|---|
| `--uses <n>` | Times the artifact was applied (0..100000) |
| `--helped <m>` | Times it helped (0..uses); 0 means it did not help |
| `--not-assessed` | Instead of --helped: the benefit was not measured; the uses count, Transfer Rate does not change |
| `--version <version>` | Version (default: latest) |
| `--source <source>` | Report source label (max 64 chars) |
| `--report-id <id>` | Idempotency key: a repeated id is not counted twice (max 128 chars) |
| `--basis <basis>` | loaded (really applied) or assigned (only assigned to a role; not counted in Transfer Rate) |

### `sessions import`

`skillforge sessions import`

Parse local session transcripts and upload usage facts.

| Option | Meaning |
|---|---|
| `--harness <name>` | Session harness adapter (claude-code, opencode, qwen) (default: "claude-code") |
| `--root <dir>` | Sessions root directory |
| `--since <date>` | Only facts with used_at >= date (ISO) |
| `--no-model` | Send no model name with the facts |
| `--include-local` | Also send name and fingerprint of local skills not in the registry |
| `--include-sessions` | Also send one record per session (start, duration, turns, model, skills and check outcome). Text, paths, commands and the raw session id never leave the machine |
| `--dry-run` | Print facts without uploading |

### `metrics`

`skillforge metrics`

Show registry metrics board (table, --json overview, or --csv export).

| Option | Meaning |
|---|---|
| `--type <type>` | Filter by artifact type |
| `--status <status>` | Filter by status |
| `--team <name>` | Filter by owner team |
| `--q <text>` | Search name/description |
| `--sort <field>` | Sort field (default transfer_rate) |
| `--order <asc\|desc>` | Sort order (default desc) |
| `--limit <n>` | Page size (1-200) |
| `--offset <n>` | Page offset |
| `--csv` | Download CSV export body (requires auth) |

## Agents

### `agent scan`

`skillforge agent scan [dir]`

Upload an agent directory snapshot and show comparison.

| Option | Meaning |
|---|---|
| `--name <agent>` | Agent name |
| `--runtime <runtime>` | Runtime (claude-code, codex, gemini, cursor, opencode, qwen, devin, reckon, generic) |
| `--mcp` | Also read this runtime's MCP server configs and send names, versions and flags (never values); your consent for this run |

### `agent status`

`skillforge agent status`

Show comparison for a stored agent.

| Option | Meaning |
|---|---|
| `--name <agent>` | Agent name |

### `agent list`

`skillforge agent list`

List your agents.

### `agent publish`

`skillforge agent publish <type/name>`

Publish an item from an agent snapshot.

| Option | Meaning |
|---|---|
| `--name <agent>` | Agent name |
| `--version <version>` | Version override |
| `--changelog <text>` | Changelog |

### `agent rm`

`skillforge agent rm`

Delete a stored agent snapshot.

| Option | Meaning |
|---|---|
| `--name <agent>` | Agent name |

### `mcp`

`skillforge mcp`

stdio MCP bridge to POST /mcp on the configured registry.

## Review, teams and conversations

### `lifecycle`

`skillforge lifecycle`

Show cleanup board (reviewer+/admin).

### `lifecycle hold`

`skillforge lifecycle hold <type/name>`

Set or clear a lifecycle hold (reviewer+/admin).

| Option | Meaning |
|---|---|
| `--until <iso>` | Hold until ISO date (future, <= 365 days) |
| `--reason <text>` | Hold reason (min 5 characters) |
| `--off` | Clear the active hold |

### `lifecycle sweep`

`skillforge lifecycle sweep`

Run lifecycle policy sweep (admin).

| Option | Meaning |
|---|---|
| `--dry-run` | Plan only; do not change statuses |

### `teams list`

`skillforge teams list`

List teams.

### `teams show`

`skillforge teams show <name>`

Show a team.

### `teams create`

`skillforge teams create <name>`

Create a team (admin).

| Option | Meaning |
|---|---|
| `--lead <user>` | Initial lead username |

### `teams add`

`skillforge teams add <name> <user>`

Add a member to a team.

| Option | Meaning |
|---|---|
| `--role <role>` | member \| lead (default: "member") |

### `teams remove`

`skillforge teams remove <name> <user>`

Remove a member from a team.

### `scope`

`skillforge scope <type/name>`

Change artifact visibility scope.

| Option | Meaning |
|---|---|
| `--visibility <visibility>` | org \| team |
| `--team <name>` | Owner team when --visibility team |
| `--reason <text>` | Optional reason for audit |

### `labels`

`skillforge labels <type/name> <action> <labels>`

Manage artifact registry labels.

### `comments`

`skillforge comments <type/name>`

List comments on an artifact (threaded).

| Option | Meaning |
|---|---|
| `--version <version>` | Filter by version |

### `comment`

`skillforge comment <type/name>`

Create a comment on an artifact.

| Option | Meaning |
|---|---|
| `--body <text>` | Comment body |
| `--version <version>` | Attach to version |
| `--reply <id>` | Reply to comment id |

### `watch`

`skillforge watch <type/name>`

Watch or unwatch an artifact.

| Option | Meaning |
|---|---|
| `--off` | Stop watching |

### `notifications`

`skillforge notifications`

List notifications.

| Option | Meaning |
|---|---|
| `--unread` | Only unread |

### `notifications read`

`skillforge notifications read [ids...]`

Mark notifications as read.

| Option | Meaning |
|---|---|
| `--all` | Mark all visible unread as read |

### `purge`

`skillforge purge <type/name[@version]>`

Irreversibly purge an artifact or version (admin).

| Option | Meaning |
|---|---|
| `--reason <text>` | Audit reason; never include the secret |
| `--confirm <reference>` | Exact type/name[@version] |
| `--delete-backups` | Delete existing registry backups |

## Evals, runs and automation

### `evals`

`skillforge evals [type/name]`

Show eval suite (or use subcommands push/run/runs/journal).

### `evals push`

`skillforge evals push <type/name>`

Replace the eval suite from a JSON file.

| Option | Meaning |
|---|---|
| `--file <path>` | Suite JSON file (cases, optional gate) |
| `--gate <required\|off>` | Set gate when pushing |

### `evals run`

`skillforge evals run <type/name>`

Enqueue an eval run (optionally wait for completion).

| Option | Meaning |
|---|---|
| `--kind <kind>` | trigger \| compare \| ablation |
| `--version <ver>` | Candidate version |
| `--against <ver>` | Baseline version for compare |
| `--runner <id>` | Runner id |
| `--scope <scope>` | all \| holdout |
| `--wait` | Wait until done or failed |

### `evals runs`

`skillforge evals runs <type/name>`

List eval runs.

### `evals batch`

`skillforge evals batch <type/name>`

Enqueue an eval batch across runners (optionally wait).

| Option | Meaning |
|---|---|
| `--kind <kind>` | trigger \| compare \| ablation |
| `--version <ver>` | Candidate version |
| `--against <ver>` | Baseline version for compare |
| `--runner <ids>` | Comma-separated runner ids (default: all configured) |
| `--scope <scope>` | all \| holdout |
| `--wait` | Wait until done or failed |

### `evals batches`

`skillforge evals batches <type/name>`

List eval batches.

### `evals journal`

`skillforge evals journal <type/name>`

Show eval journal by version.

### `runs list`

`skillforge runs list <type/name>`

List run outputs of an artifact (newest first).

| Option | Meaning |
|---|---|
| `--version <ver>` | Only outputs of this artifact version |
| `--run <id>` | Only outputs of this run id, e.g. eval:42 |
| `--kind <kind>` | Only this run kind, e.g. eval |
| `--limit <n>` | Max rows (1-200, default 50) |

### `runs show`

`skillforge runs show <type/name> <id>`

Show run output metadata, or the raw content with --raw.

| Option | Meaning |
|---|---|
| `--raw` | Print the stored content to stdout as is |

### `workflows list`

`skillforge workflows list <type/name>`

List workflow definitions of an artifact.

### `workflows save`

`skillforge workflows save <type/name> <workflow>`

Create or update a workflow definition from a JSON file.

| Option | Meaning |
|---|---|
| `--file <path>` | Workflow definition JSON |

### `workflows run`

`skillforge workflows run <type/name> <workflow>`

Enqueue a workflow run (optionally wait for completion).

| Option | Meaning |
|---|---|
| `--input <json>` | Run input as JSON |
| `--wait` | Wait until done, failed or cancelled |

### `workflows trace`

`skillforge workflows trace <type/name> <runId>`

Show a workflow run trace (steps, exit codes, branch targets).

### `routines list`

`skillforge routines list <type/name>`

List routine definitions of an artifact.

### `routines save`

`skillforge routines save <type/name> <routine>`

Create or update a routine definition from a JSON file.

| Option | Meaning |
|---|---|
| `--file <path>` | Routine definition JSON |

### `routines run`

`skillforge routines run <type/name> <routine>`

Trigger a routine run manually.

### `routines runs`

`skillforge routines runs <type/name>`

List routine runs of an artifact.

### `routines disable`

`skillforge routines disable <type/name> <routine>`

Disable a routine (kill switch).

### `hooks list`

`skillforge hooks list`

List hook subscriptions.

### `hooks subscribe`

`skillforge hooks subscribe <type/name>`

Subscribe a published hook artifact version (admin).

| Option | Meaning |
|---|---|
| `--version <ver>` | Artifact version (default: latest) |

### `hooks unsubscribe`

`skillforge hooks unsubscribe <id|type/name>`

Remove a hook subscription by id or <type>/<name> (admin).

### `hooks decisions`

`skillforge hooks decisions`

List hook runtime decisions (admin, reviewer).

| Option | Meaning |
|---|---|
| `--limit <n>` | Max rows (default 200) |

### `hooks evaluate`

`skillforge hooks evaluate`

Evaluate subscribed hooks for an event.

| Option | Meaning |
|---|---|
| `--event <event>` | Hook event (e.g. PreToolUse) |
| `--tool <name>` | Tool name for matcher filtering |
| `--input <json>` | JSON input payload |

## See also

- [User guide](02-user-guide.md) — the same tasks in the web app and the CLI.
- [Cookbook](21-cookbook.md) — recipes, CI among them.
- [Self-hosting](03-self-hosting.md) — how to install the CLI from your registry.
- In-app help: `getting-started/cli`.
