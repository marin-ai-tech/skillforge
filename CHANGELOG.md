# Changelog

All notable changes to SkillForge. Versions follow [Semantic Versioning](https://semver.org/); while the major version
is 0, a minor version may change behavior.

## 0.9.5 — 2026-12-28

### Fixed
- The search ignores letter case in every alphabet, not only in Latin: a Russian word is found whether it starts a sentence or not. This holds for the catalog, `skillforge search`, the MCP tool `search_artifacts` and the metrics board. Latin queries answer as before.

## 0.9.4 — 2026-12-27

### Added
- The help explains every error code the server can answer with, in both languages: what it means, why it happens and how to fix it. The codes are in the section **Error codes** of the topic about the page or action; a new topic, **API error codes**, describes the general ones and how to read an answer. The help assistant finds them by the name of the code, and a test keeps the help in step with the server.

## 0.9.3 — 2026-12-27

### Added
- A usage report can say that the benefit was not measured: `helped: null` in `POST …/usage` and in the MCP tool `record_usage`, `skillforge report-usage --not-assessed`, **Benefit not assessed** in the form on the Evidence tab. Such a use counts as a use everywhere and stays out of Transfer Rate, Token Efficiency and the lifecycle rule `low_transfer`; with no assessed uses the rate is empty, not 0. `helped: 0` still means that the skill did not help, and stored reports keep their meaning. Responses, the metrics export (last column) and the web page show the number of such uses (`unassessed_uses`; `unassessed_count` next to `use_count`). An older server refuses `helped: null` and records nothing; to check support, look for `"null"` in the type of `helped` of `record_usage` in `tools/list`.
- The answer to a usage report includes `report`, the report as stored: for a repeated `report_id` it is the first one, which stays. `usage_invalid` now has a `message` that names the rules of the fields.
- New help topics in both languages: the artifact rating and likes, registering an A2A agent, shadow skills, and updating the server and finding why it stopped. The CLI topic starts with a map of all commands.
- A [CLI reference](docs/en/23-cli-reference.md): every command with its options, exit codes and environment variables. A test compares it with `--help`.

### Changed
- The documentation, the in-app help and the screenshots are checked against the code of this release: nine artifact types, rules in every agent, the Registry policies page, security clearance, session records, the reasons of a refused promotion. New screenshots of News and My workspace.

### Fixed
- The help assistant reads long help topics to the end. It used to get only the first 6000 characters of a topic, so it did not know, for example, the CLI exit codes. Now it gets the introduction, the sections closest to the question and the names of the sections left out.
- The help assistant finds the topic of a code by its name, such as `E_MCP_POLICY`, instead of a neighbouring one, and knows about MCP servers, rules and A2A agents.

## 0.9.2 — 2026-12-14

### Added
- The built-in `sdlc-registry` plugin answers `list_a2a_agents` and `get_a2a_agent`: active A2A agents with their version and the verdict of the current A2A policy, and for one agent the digest of its stored Agent Card (`card_digest`, checked against the bytes read), its interfaces, skills, authorization schemes by kind and the policy's reasons. sdlc compares the digest with the card it fetches itself. An A2A agent the token cannot see, a candidate or an unknown name is an error that does not say which.

### Fixed
- `sdlc-registry` lists now include team artifacts visible to the caller, and review backfill includes team skills. Plugin lists without `includeTeam` retain anonymous visibility; purged artifacts remain excluded.

## 0.9.1 — 2026-12-13

### Changed
- With an Agent Space budget broker, a call with a task budget grant that the broker refuses because a budget is spent (`429`, code `budget_exceeded` or `*_budget_exceeded`) is reported as `llm_budget_exhausted`: the assistant answers `429` instead of `502 llm_rate_limited`, and the chat explains what to do. The interface also has texts for `llm_disabled` and `unknown_purpose`.

## 0.9.0 — 2026-12-12

### Added
- `skillforge sessions import --harness qwen` reads native Qwen Code 0.26.9 JSONL. It records successful skill calls, resolves the installed version from local evidence when available and supports preview, session records and deduplicated imports.

## 0.8.1 — 2026-12-03

### Added
- A release notes draft from the model before publishing: a **Suggest** button on the publish form (only when the dry run says the model writes notes) and `skillforge publish --suggest-notes`. The draft is 1–5 plain lines from the difference with the previous version; the author edits it and publishes it as their own text. The package content goes to the model provider. Without the model there is no button; `--suggest-notes` together with `--changelog` exits with code 2 and sends no request.
- The help assistant can tell what is new between versions. From the Versions tab you can ask about an artifact you can see; from My agents you can ask what is new for your agents. Release notes of artifacts you can see go to the model provider; the assistant never acts on them.

## 0.8.0 — 2026-12-02

### Added
- Release notes on every version. The next version of an existing artifact must describe what changed (10–2000 characters) unless the model task is on — then you may leave the field empty and the model writes the notes, marked as generated. The Versions tab shows the notes and their source; you can compare the notes between versions, edit them if you own or maintain the artifact, and see the first line on a new-version news item. The CLI prints the notes on `skillforge info` and, with `--notes`, on `skillforge outdated`. A publish refused for missing notes names `--changelog` and exits with code 1. The dry run (`POST /api/v1/artifacts/validate`) never refuses for notes; it answers `release_notes: { required, by_model }`, so the publish form asks for the field only when it is needed. Imports and other automatic paths write notes of their own, marked automatic.
- Likes and the artifact rating. A signed-in person who can see an artifact (but does not own it) can like it from the card; the owner sees the count without the button, and an anonymous visitor sees the count and a sign-in link. Nobody sees who liked. The card shows the artifact rating or «Not enough data» with a breakdown of five parts (usage, checks, transfer, likes, quality) and a short note on how the score is computed. The catalog can sort by rating and shows the score and the likes count on cards.

## 0.7.2 — 2026-12-02

### Added
- The web app has an icon in the browser tab: a white spark on the brand color.

## 0.7.1 — 2026-12-02

### Added
- Session records. `skillforge sessions import --include-sessions` also sends one record per session, with skills or without: start, duration, human turns, model, the set of skills, the outcome of the last check and the number of failed checks — never text, paths, commands or the raw session id. With `--include-local` a record also names local skills by fingerprint and their context estimate. The skill metrics panel compares sessions with the skill and without it per agent and model; shares appear only with 20 sessions and 3 people on each side, under the line that this is a link, not a cause. My space shows your own records. Deleting your session data deletes your records; the retention limit applies to them.

### Changed
- The user menu is grouped: Mine, Work and, for administrators, an Administration branch with five sub-groups (people and access, policies and connections, reports, distribution, maintenance). The branch is collapsed outside the admin pages and expanded on them; every item has its own row, the current page is marked, and the menu fits a low or narrow window with its own scrolling. The header lists Catalog, Publish, Teams, Metrics, News, plugin pages, Start and Help in that order; Publish is shown only to contributors and above.
- The admin page `/admin/lifecycle` is called «Registry policies» and opens with a table of contents: security, MCP, A2A, quality rubric, lifecycle. «Agents» in the menu is «My agents», «Agents admin» is «Server agents».
- The artifact card's `install` block has `marketplace` (`false` for settings profiles, MCP servers, rules and A2A agents). `skillforge info` prints the `/plugin` commands only for marketplace types; a settings profile prints `skillforge settings apply …`, a rule prints the command of each runtime, and an MCP server or A2A agent prints `not installed: <reason>`. The Install tab shows no marketplace commands or plugin archive for those types.

## 0.7.0 — 2026-12-01

### Added
- A2A agents in the catalog: the new type `a2a-agent`. `skillforge a2a register <name> --card-url <url>` (or `POST /api/v1/a2a-agents`) has the registry fetch the agent card itself — no redirects, size and time limits — check it and publish a version through the usual review. A changed card gives a new version. An administrator sets the A2A policy (allowed card and interface origins; `http` only on a private address) next to the MCP policy; without a policy registration is refused. The artifact card shows interfaces, auth schemes (types only, never values), skills and the policy verdict. A2A agents are called over A2A and are not installed.
- Shadow skills. `skillforge sessions import --include-local` also sends skills used in sessions that are not in the registry: only the skill name and a fingerprint of the `SKILL.md` body, never the text or paths. A copy of a registry skill with the same body counts for that skill. The administrator's inventory page lists shadow skills without people's names; a skill is named only when at least two people sent it, the rest is one count. Each person sees their own shadow skills in My space and deletes them together with their session facts. Without the flag nothing about unregistered skills is sent.
- A session fact carries the installed version of the skill. `sessions import` reads the lock files of the session's project and of the user, and the sdlc team file, when the installation is not newer than the use; the path itself is not sent. `/metrics` counts versions only from installed and time-based facts and reports `version_unknown_sessions_count`; the metrics panel marks versions found by time and shows «Version unknown». Importing the same sessions again corrects facts recorded by a former client.
- Skills sdlc inserts into a stage command are recorded as `preloaded` session facts (Claude Code and OpenCode), with the model that ran the stage. A call of the same skill in the same run stays one `invoked` fact.
- Usage breakdown in one unit: `GET …/usage` adds `assigned` and `all_uses`, `GET …/metrics` adds `invoked_sessions_count`, `assigned_uses` and `assigned_repeats`; reports assigned to roles are shown apart and do not enter uses or the transfer rate. `record_usage` and `POST …/usage` accept `occurrence_id`: a repeated stage event of the same change adds a repeat instead of a second report.
- Packs may contain rules (`rule`). `pack install` installs them like `install rule/…` and checks every item before writing any file: an item the chosen agent or scope cannot take stops the command with exit code 1 and names the item and the reason.

### Changed
- On the first start of 0.7.0, the retention limit `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (default 365) removes session facts and shadow skill facts older than 365 days and then runs daily; facts older than the limit are refused on intake. Set it to `0` to keep everything; an invalid value stops the server at start.
- A pack item of a type packs do not allow is an item problem `item_type_not_allowed` naming the allowed types (`check` lists it, publishing answers 422), not a 400.
- `sessions import --include-local` sends batches of at most 500 facts and 500 local facts; without the flag a batch stays 1000.

### Fixed
- Reports assigned to roles no longer keep a skill alive in the lifecycle: the last activity, the `low_transfer` rule window and the return from `aging` count only reports of real use. A skill sdlc only assigns to stage roles now ages like an unused one.

## 0.6.3 — 2026-11-26

### Changed
- Installing an agent keeps its tool restrictions in every runtime. Restrictions written as `tools` (an allow-list), `disallowedTools` or `readonly: true` are read as three classes — editing, shell, network — and written in the runtime's own form: OpenCode `permission` deny, Codex `sandbox_mode = "read-only"` and `web_search = "disabled"`, Cursor `readonly: true`, Qwen Code `disallowedTools` in Qwen tool names. Before, a reviewer agent forbidden to edit files could edit them after `install` for OpenCode, Codex or Qwen Code.
- A restriction the runtime cannot enforce (Codex and Cursor cannot forbid the shell, Cursor cannot forbid the network, Claude Code does not apply `readonly`) stops `install`, `sync` and `pack install` with exit code 1 before any file is written. `--allow-weaker-restrictions` installs anyway and records the lost classes in the lock as `weaker_restrictions`.
- An agent installed by a former CLI is reinstalled at the same version on the next `sync`, so its restrictions arrive; a file you edited is kept (exit code 5).

### Fixed
- CLI refusals print the server's text after the code, for example `version_not_newer: version must be greater than 1.0.0`. `run skillforge login` is suggested only when signing in helps (HTTP 401); a role that does not allow the command says `your role does not allow this`. `not_owner` on a pack names the pack and its owner, and `mcp_token_forbidden` says the command needs a regular token. Exit codes are unchanged.
- `skillforge login --password-stdin` signs in when Windows PowerShell 5.1 pipes the password: the one or two BOMs PowerShell puts at the start of stdin are dropped (the rest of the line, spaces included, is the password). Every stdin reader of the CLI drops them now.
- The server log says why the server stopped: `server_stopping` with the signal (including `SIGHUP` and `SIGBREAK` on Windows), `server_crashed` for an unhandled error or a failed start (the process exits with code 1, secrets masked), and `server_exit` with the code. A log without `server_exit` at the end means the process was killed from outside; see «Why the server stopped» in the self-hosting guide.

## 0.6.2 — 2026-11-24

### Fixed
- The MCP connection snippets on the tokens page no longer write the MCP token into a client config file. Every HTTP snippet names the `SKILLFORGE_MCP_TOKEN` environment variable, which the client expands at start: OpenCode with `{env:SKILLFORGE_MCP_TOKEN}` in the command, Qwen Code with a block for `~/.qwen/settings.json`, Cursor with `${env:SKILLFORGE_MCP_TOKEN}`, Codex with `--bearer-token-env-var SKILLFORGE_MCP_TOKEN`. Before, the OpenCode, Qwen Code and Cursor snippets kept the token in plain text (which `agent scan --mcp` itself reports as a literal secret), and the Codex snippet used `SKILLFORGE_TOKEN`, the variable the CLI reads as its regular token. The notes and help say how to replace an entry made by a former snippet.

## 0.6.1 — 2026-11-24

### Fixed
- The tests of the public source tree no longer read the second-language help, which that tree does not contain; the 0.6.0 release build on GitHub stopped on them. No change in the product: 0.6.1 is 0.6.0 with this fix.

## 0.6.0 — 2026-11-24

### Added
- Help and docs: «First steps» — the whole path from starting SkillForge to checking it with your agents in eleven steps, each with a sign that it is done, first in Getting started and in `docs/en`.
- Method packs can be authored: a pack page `/packs/<name>` (roles of a chosen version, versions with who published them, a diff between two versions), a form to check and publish a new pack or version, `POST /api/v1/packs/check` (every problem at once, nothing written), and CLI `skillforge pack publish <file> [--dry-run]` and `skillforge pack show`. A publish refusal lists every problem in `problems`; an item the author cannot see is `unknown_item`.
- My space shows «My usage reports»: your own usage reports per artifact you can see (reports, helped of uses, basis, last version and time), and a first-steps hint when you have tokens but no agent snapshot or session facts.
- MCP version tracking in the web: a Source releases block on the MCP server card (six states, a Check now action for the owner, a maintainer or an admin, and other versions from agent snapshots), inventory columns for the version in the registry and for differing installs, and a `mcp_version` notification preference whose title is built in the reader's language. Help and the MCP and self-hosting guides cover source releases, drift, and `SKILLFORGE_NPM_REGISTRY_URL`, `SKILLFORGE_PYPI_URL` and `SKILLFORGE_MCP_RELEASE_CHECK`.
- CLI profiles: several named sign-ins live side by side in `~/.skillforge/config.json`. Choose one with `--profile`, `SKILLFORGE_PROFILE`, or a `.skillforge/profile` project binding. `skillforge profile list` (and `profile list --json`) lists names and addresses, never tokens; `skillforge doctor` shows the active profile and its source.
- Security Clearance: a reviewer marks the blocking security findings of a version as false positives with a reason
  (`POST` and `DELETE /api/v1/artifacts/:type/:name/versions/:version/security-clearance`). The mark is audited
  (`security_clearance_set`, `security_clearance_removed`), shown in the version as `security_clearance`, and the
  verdict stays `fail`. The author of the version cannot clear it (an admin can, marked `self_clearance` in the audit).
- Quality tab: when the security verdict is `fail`, a reviewer who is not the version's publisher (or an admin) can record a Security Clearance with a reason, or remove it after confirmation. The verdict stays `fail`. Help covers the mark, the form and removal.
- `skillforge install` installs a cleared version without `--allow-risky` and says who cleared it.
- `skillforge validate` and `skillforge publish` print `security: <verdict>` with the blocking rules and, on `fail`,
  that a reviewer must clear the findings before the artifact becomes active.
- `install`, `sync` and `pack install` adopt skills copied into a project before SkillForge: when every file of the
  version already on disk without a lock entry matches what the CLI would write (the same bytes, or a text file that
  differs only in line endings), the files are written, the lock gets an entry and the result is `adopted`
  (`Adopted <key>@<version> (local files match the registry)`; `sync`: `adopted=N`, `  adopted <key>@<version>` and the
  `adopted` field with `--json`). A differing file is still refused with exit code 5, and only differing files are
  named; `--force` is unchanged.

### Changed
- Files tab of a large artifact: a version with more than 100 files opens only the artifact folder and the path to the selected file, with Expand all / Collapse all; a filter finds files by part of the path (at most 500 rows); folders announce whether they are open.
- Several profiles for one registry address without a choice, and without `default` among them, are refused with `profile_ambiguous` instead of using the first entry.
- When a profile is chosen explicitly (`--profile`, `SKILLFORGE_PROFILE`, or a project binding), `SKILLFORGE_TOKEN` is ignored (one stderr line names the profile and the source); `--token` still wins. Without an explicit profile the previous order is unchanged.
- `login --profile` (and a binding or `SKILLFORGE_PROFILE`) does not move `default` when a default already exists. `login` without an explicit profile and `login --name` still do.
- Activation, assignment to a team as `default` or `required`, and method packs refuse a version whose security scan
  failed without a current clearance (`security_not_cleared`, `item_security_not_cleared`). Artifacts, assignments and
  packs that already exist are not touched.

### Fixed
- A failing eval run-finished hook (it writes the provenance record of the run) and a failing plugin event handler are written to the server log as `background_task_failed` instead of being swallowed or printed to the console only.
- MCP package identity includes the registry type, so the same name on npm and on PyPI no longer collides in usage and inventory matching. npm release-check URLs encode the package identifier (one path segment, or `@scope%2Fname`). A failure in a background release check or a drift notice after an upload is written to the server log and does not fail the pass or the upload.
- Dark-theme contrast of filled accent and danger buttons now meets WCAG 2.2 AA, and undefined colour classes (`text-accent-fg`, `text-ok`) are replaced with theme tokens.
- Security check: "without asking the user to <verb>" (for example "…without asking the user to fill a record") is no
  longer an `instruction_override` finding; it describes not burdening the user. A hidden action stays a finding: the
  phrase at the end of a sentence, with "first", "for permission", "for confirmation" or "to" with a consent verb
  (approve, confirm, allow, agree, consent). Quality algorithm 6: stored reports are recomputed on start.
- `agent scan --mcp`: a stdio server started through `cmd /c` or `cmd /k` (the form Claude Code needs on Windows for
  `npx`) is analyzed by the wrapped command, so its launcher, package and pinned version are reported and the approved
  `mcp-server` artifact matches. Before, the snapshot showed `cmd` without a package.
- Tokens page, Claude Code: the HTTP snippet is a project `.mcp.json` block whose header is
  `Bearer ${SKILLFORGE_MCP_TOKEN}`; Claude Code expands the variable at start, so no file keeps the MCP token. The
  former `claude mcp add --transport http … --header "Authorization: Bearer <token>"` wrote it into `~/.claude.json`
  in plain text, and the MCP inventory then reported a literal secret. Help and the MCP guide say how to remove such an
  entry (`claude mcp remove skillforge`); the stdio bridge stays recommended.

## 0.5.22 — 2026-11-20

### Added
- The `codealive` starter pack has six more skills: `pragmatic-verification`, `agentic-readiness`,
  `mcp-management`, `plugins-management`, `repo-activity-summary` (CodeAlive-AI/ai-driven-development) and
  `maintaining-vcs-hygiene` (CodeAlive-AI/jj-agentic-workflow), eighteen in all. They are copied unchanged; reinstalling
  the pack adds the six as candidates and reports the twelve already installed as `exists`.
- News: the checkbox **Only my artifacts** above the feed keeps only the news about artifacts you own, co-author or
  watch. It is shown to a signed-in reader, kept in the address as `mine=1`, and like the other filters hides the
  pinned posts and the separator **Earlier — already seen**.

### Changed
- Boolean query flags accept `true`/`1` and `false`/`0` on every route; any other value is `400`.
- Form fields have a stronger border (3:1 against the background in the light and dark themes).
- News: **Earlier — already seen** stands right after the last item newer than your previous visit, your own recent
  actions included. Before, it was placed by counting the unread items down the list, so an unread pinned post or
  your own actions moved it and already seen news looked new.
- `POST /api/v1/news/seen` also answers `previous_seen_at`: the mark before this call, `null` when there was none.
- A bundle may hold up to 4000 files and 64 MiB (was 1000 and 32 MiB).

### Fixed
- A failing background task (routine schedule, evaluation batches, aging sweep, import cleanup, mirror and source
  checks) writes `background_task_failed` to the server log instead of failing silently; the same error in a row is
  written once.

## 0.5.21 — 2026-11-20

### Fixed
- A git import of one folder failed on Windows with "Filename too long" when another folder of the repository had
  long paths: the server checked out the whole repository. Now only the folder (and the files at the repository root)
  is written to disk, and every clone allows long paths. The same applies to mirrors and tracked sources checked
  through git. Git import of a folder needs git 2.27 or newer on the server.

## 0.5.20 — 2026-11-19

### Fixed
- The Source panel of an artifact kept saying "New beta version for review" after that version was moved to stable
  (or deleted), until the next check of the source. The badge now says "New version from the source", and the note
  names the version's channel as it is now: in beta for review, stable, or deleted.

## 0.5.19 — 2026-11-19

### Fixed
- The `skillforge mcp` stdio bridge works after a regular `skillforge login`. The CLI now keeps a separate MCP token:
  save it once with `skillforge login --url <server> --mcp-token-stdin` (the first line of stdin, checked against
  `/mcp`). The bridge uses it, while `install`, `sync` and other commands keep the regular token. Before, the bridge
  sent the regular token and got `mcp_not_allowed`, and logging in with the MCP token broke `install` and `sync`.
- The tokens page names that command in the stdio note for every client.

## 0.5.18 — 2026-11-19

### Added
- News: one feed for the whole registry on `/news`, a **News** item in the header with the count of what is new
  since your last visit, and **What's new** on Home. The registry writes an item when an artifact first becomes
  active, a stable version that is not the first one appears, or an artifact turns zombie, is retired or comes back;
  beta versions, moves to aging and candidates make no news. An admin posts for everyone or any team, a team lead
  for their own team: drafts, scheduled publication, expiry, pinned and important posts, all in the audit log.
  Every item is shown only to those who may see its artifact or its team, checked on each read.
- News outside the web page: a daily or weekly news summary (a notification and the `news.summary` event for
  plugins), the `news.published` event for every item, an Atom feed (`/api/v1/news.atom`, and a personal link that
  opens only the feed, shown once, replaced or revoked in the cabinet), `skillforge news` and `skillforge news
  seen` in the CLI, and the MCP tool `list_news`, which also tells an agent that a skill it uses was retired and
  what replaces it. `GET /api/v1/news` takes `since` and `unread=true` and returns `seen_at`. New setting
  `SKILLFORGE_NEWS_TICK_MS`.

## 0.5.17 — 2026-11-18

### Fixed
- Tracked sources from a large GitHub repository never updated without `git` on the server: the archive transport
  counted the import limits over the whole repository (here 2354 files) instead of the source's folder (36), and
  refused a link anywhere in it. Now only the folder is read and counted (5000 files, 64 MB); a link outside the
  folder is skipped, an unsafe path anywhere still fails the check.
- A stalled download, an archive over 64 MB unpacked or a broken one failed as an unnamed `check_failed` with nothing
  in the log. They are now `github_unreachable`, `archive_too_large` and `archive_broken`; the download may take 5
  minutes; an unforeseen error is logged as `source_check_failed` or `mirror_check_failed`.
- The background check of mirrors and tracked sources ran a full `SKILLFORGE_MIRROR_INTERVAL_HOURS` after start,
  so every restart put it off. It now goes by due date: 5 minutes after start and then hourly, it checks what was
  last checked longer ago than the interval, and passes never overlap.

## 0.5.16 — 2026-11-16

### Fixed
- The `sdlc-registry` plugin credited the wrong roles in `report_outcome`: it matched the gate id of
  `gate.<gate>.<outcome>` (intent, spec, plan, …) against the roles' stages. It now takes the stage from the event's
  `stage` field (sdlc 0.32.1) or maps the gate to its stage (intent → plan, spec → design, plan → build, verify and qa
  → test, review and release → deploy); the plan gate credits the build-stage roles, not the plan-stage ones.

## 0.5.15 — 2026-11-15

### Added
- Reviewers and admins see **Agents and models in evals** at the bottom of `/metrics`
  (`GET /api/v1/evals/summary`): one row per eval runtime across the registry, from the latest ablation run of each skill,
  with the share solved with and without the skill, the uplift and the cost per solved task. Without eval runs the section
  explains how to set them up.

## 0.5.14 — 2026-11-15

### Added
- `skillforge sessions import` sends the model that called a skill (`message.model` in Claude Code, `modelID` in
  OpenCode); `--no-model` leaves it out. The artifact card's metrics show a **By model** table (`by_model`): a model is
  named only when at least two people in the registry reported it. Importing again fills in the model of facts
  sent before, without counting them twice.

### Compatibility
- Session facts accept an optional `model`; a malformed one is dropped and the fact still counts. Older CLIs send
  no model; older servers drop it. Migration `0054` adds the column `session_facts.model`.

## 0.5.13 — 2026-11-15

### Added
- The artifact card's metrics tab shows session usage **by agent** (`by_runtime` in
  `GET /api/v1/artifacts/:type/:name/metrics`): sessions, users, verification pass rate and last use per agent the
  facts were imported from. A source that is not a known agent goes to one "Other sources" row and is not shown; a
  row of one user hides its pass rate when the skill has more users.

## 0.5.12 — 2026-11-14

### Added
- Rules for Codex, Gemini CLI and Qwen Code: `skillforge install` and `sync --type rule --runtime codex|gemini|qwen`
  keep the rule in `.<agent>/skillforge/rules/` and write one SkillForge block into `AGENTS.md`, `GEMINI.md` or
  `QWEN.md` in the project root. Text outside the block (including the sdlc process-rules block) is not changed; a
  hand edit inside the block or broken markers stop the command before any write (`--force` rebuilds the block);
  uninstalling the last rule removes the block. Warnings for the Codex 32 KiB `AGENTS.md` limit and for a rule that an
  agent would read twice.

### Compatibility
- `install rule/... --runtime codex|gemini|qwen` used to exit with code 1 and `sync` skipped the rules; they now
  install. The user scope is still refused.

## 0.5.11 — 2026-11-14

### Fixed
- `/admin/plugins` lists the MCP tools of each loaded plugin, marks the ones for integrations, says which plugins add
  MCP tools once enabled, and after disabling says the MCP tools are already off.
- On a narrow screen the plugin description column no longer shrinks to a sliver.

### Compatibility
- `GET /api/v1/admin/plugins` has a new `contributions.mcp_tools` list; other fields are unchanged.

## 0.5.10 — 2026-11-14

### Fixed
- A settings profile with a path under a `_FILE`, `_PATH` or `_DIR` variable in `env` (such as `GITHUB_TOKEN_FILE:
  /run/secrets/gh`) is no longer refused as a literal secret; MCP configs and profiles share one rule.
- The agent page shows a file built from a registry artifact as **built from** `type/name@version` with a link to
  that artifact, instead of a link to a page that does not exist, a Publish button and an install command for its
  local name.

### Added
- Plugins can add MCP tools (`ctx.mcp.tool`, capability `mcp`): they appear on `/mcp` next to the built-in tools
  and read the registry only as the calling token. A tool marked for integrations is seen only by an integration
  token (`integration: true`, **For an integration, not an agent** on the token page).
- The built-in `sdlc-registry` plugin answers sdlc's team registry (`list_roles`, `get_role`, `list_skills`,
  `get_skill`, `list_rules`, `get_rule`) on SkillForge's `/mcp`, so sdlc needs no adapter; `report_outcome` (integration
  tokens only) records sdlc stage outcomes as `assigned` usage. It is off until an administrator turns it on.
- A plugin manifest may set `enabled_by_default: false`: the plugin is recorded disabled when first seen.

### Documentation
- README screenshots and the animated tour show the current interface (language switch, the Rules tab).
- README, docs and in-app help list rules among the artifact types and in the agent support tables, say that
  `harvest` drafts a rule by default, list five MCP tools, and describe `sync` with local edits as it works now.
- The Publish page subtitle no longer lists only four of the eight types.

### Compatibility
- Migration 0053 adds the integration flag to API tokens (default off); existing tokens behave as before.
- Release archives and the image carry the `sdlc-registry` plugin; it is recorded disabled when first seen, so nothing
  changes until an administrator turns it on on `/admin/plugins`.
- MCP `tools/list` also lists the tools of enabled plugins with the `mcp` capability.

## 0.5.9 — 2026-11-14

### Added
- Rules install into OpenCode: `skillforge install rule/<name> --runtime opencode` (and `sync`) writes
  `.opencode/rules/<name>.md` and adds `.opencode/rules/*.md` once to `instructions` in the project's OpenCode config,
  keeping its comments and other keys; a config it cannot read stops the install with the line to add by hand.
- `skillforge sessions import --harness opencode --root <dir>` counts skill use from OpenCode session exports
  (`opencode export`), with the same four-field facts as for Claude Code.
- MCP tool `read_artifact_files`: every file of a version in one call, with files over the limits listed in `omitted`.
- A file built from a registry artifact can name it in front matter (`skillforge-source: <type>/<name>@<version>`);
  `agent scan` then compares it with that artifact instead of showing it as `local_only` and the source as
  `registry_only`.

### Fixed
- `agent scan --mcp` no longer flags a path under a `_FILE`, `_PATH` or `_DIR` variable (such as
  `SKILLFORGE_TOKEN_FILE`) as a literal secret.

### Compatibility
- `install` and `sync` of a rule with `--runtime opencode` used to refuse or skip it; now they install it and may create
  or edit the project's `opencode.json`.
- MCP `tools/list` has five tools. The database gets a column for the source marker (migration 0052).

## 0.5.8 — 2026-11-13

### Security
- A file whose name says it holds a secret (`.env`, a private key or key store, a credentials file such as
  `auth.json` or `settings.local.json`) never becomes part of a version. The CLI and the Publish page stop before
  anything is sent, the registry refuses it with `E_SECRET_FILE` on every path (publish, import, mirrors, tracked
  sources), and agent snapshots leave it on the machine. Templates such as `.env.example` are allowed.

### Fixed
- `skillforge sync` no longer stops on one artifact it cannot install (a forged signature, a damaged file): it lists
  it in `failed`, installs the rest and exits with the worst code among the failures.
- An anonymous browser tab no longer asks for the session every second, and a signed-in user no longer sees
  **Sign in** flash while the page loads.
- `skillforge publish` of an existing version prints one message with the code and the next step instead of the bare
  code twice. Notification titles and kind labels are written in the reader's language.
- `npm run seed:demo` works again on a fresh local registry.
- `skillforge agent scan --runtime reckon` run from inside `.reckon` finds the learned skills.
- Help: provenance sources, what a new version does to the artifact's status, the `scope` and `labels` commands,
  the OpenCode files read by `--mcp`, how review runs start, and what "imported" means in the inventory.

### Compatibility
- A publish or an import that carried such a secret file and passed before is refused now; a mirror or a tracked
  source with one gets `failed` with `E_SECRET_FILE`. Already published versions stay as they are.
- `skillforge sync --json` has a new `failed` list.

## 0.5.7 — 2026-11-13

Steadier tests and release tooling. No change to the product.

### Changed
- The end-to-end tests start Chromium without `/dev/shm` shared memory, so a page no longer crashes in a container
  with a small `/dev/shm`; the password change test prepares its user itself and runs on its own.
- The release tools script shows the NSIS installation, retries it and checks `makensis` right away, so a failed
  install stops the job at once instead of the release tests minutes later.

### Compatibility
- No change to data, the API or the CLI.

## 0.5.6 — 2026-11-13

Keyboard focus stays on buttons, fields and checkboxes while their request runs.

### Fixed
- Buttons, fields and checkboxes keep keyboard focus while their request runs: they are marked unavailable to
  assistive technology (`aria-disabled`, `aria-busy`) instead of being disabled, and a second press meanwhile is
  ignored, so a form is not sent twice. Controls that are unavailable by meaning (an empty required field) stay
  disabled.

### Compatibility
- No change to data, the API or the CLI. Scripts and tests that look for the `disabled` attribute on a button while
  its request runs see `aria-disabled="true"` instead.

## 0.5.5 — 2026-11-13

Import keeps whole skill folders, a refused Agent Space budget grant is named as such, and the Source panel is
easier to read and to use from the keyboard.

### Fixed
- Import takes a whole skill folder: a zip, a folder upload or a git `path` that holds one skill folder used to give a
  skill with only its `SKILL.md`, the rest listed as unclaimed. A `SKILL.md` at the root of the source now takes every
  file no other package claims; commands, agents, hooks and other skill folders stay separate. Mirrors and tracked
  sources follow the same rule. Versions imported before stay as they are; import the folder again to get the full
  skill.
- A budget grant the Agent Space broker refuses (`401` or `403`) is reported as `budget_grant_rejected` instead of a
  provider error: the assistant answers `403` and says to get a new grant. A review-assistant run that got no result
  keeps the reason in its `error` (a code, such as `budget_grant_rejected` or `llm_timeout`) instead of `null`.
- The Source panel starts with a summary line (when the source was last checked and its state), shows the state as a
  badge with an icon (✓ new beta version, ⏳ quarantine, ⚠ problem), and keeps keyboard focus on its controls while a
  save or a check runs. A repeated message is announced again by screen readers.

### Compatibility
- No database migration. The help assistant answers a refused grant with `403 budget_grant_rejected` instead of
  `502`; the Agent Space broker reports the refusal on its socket from the Agent Space change
  `fix-skillforge-grant-refusal` on, and an older broker still gives `502 llm_upstream_error`.
- A review-assistant run that failed without any result now has a code in `error` instead of `null`.
- An import preview of one skill folder lists more files in the skill than before.

## 0.5.4 — 2026-11-13

Rules as an artifact type, model calls paid from Agent Space task budgets, and updates of skills that came from the
internet: a new upstream commit becomes a beta version for review.

### Added
- The `rule` artifact type: one `rules/<name>.md` with optional `paths`. It installs into Claude Code
  (`.claude/rules/`) and Cursor (`.cursor/rules/*.mdc`); a rule without `paths` is limited to 1500 tokens, since the
  agent loads it on every turn. An aging artifact whose latest version is confirmed again (`validate` or a `gate`
  evidence) returns to active.
- The Agent Space budget broker (`SKILLFORGE_BUDGET_SOCKET`): every model call goes through the broker's Unix socket,
  which holds the provider key and charges task budgets, with no fallback to the provider. A task budget grant can be
  given to the help assistant and to review-assistant checks; it is never stored, returned or logged.
- review-assistant runs paid from a task budget: idempotent by request id, resumable after a restart, bound to a
  coming publication, or queued as a list.
- Tracked sources: an artifact that came from git (an import, a starter pack, or a publish with provenance
  `import:<url>@<commit>:<path>`) keeps a link to its upstream folder, and existing artifacts get one from their
  provenance. With the mirrors (`SKILLFORGE_MIRROR_INTERVAL_HOURS`) or on **Check now**, the registry takes a new
  upstream commit through the source policy, the quarantine, the edit rules and the import checks, and publishes a
  changed folder as a new version in the `beta` channel; stable and the status stay. Edit rules (delete files by a
  glob, replace an exact string) keep local changes across updates; a rule that finds nothing stops the check as
  `edits_outdated`. GitHub sources work without `git` on the server, through `SKILLFORGE_GITHUB_API_URL` (with
  `SKILLFORGE_GITHUB_TOKEN` when set). The artifact page has a Source panel; the API is
  `GET`/`PUT /api/v1/artifacts/:type/:name/source` and `POST …/source/check`.

### Changed
- `skillforge harvest sessions` and harvest drafts write a rule by default (`rules/<name>.md`); `--type skill` and
  `type: "skill"` keep the skill draft.
- Skill checks by a model parse the answer strictly: one invalid finding (an invented quote, an extra key, a wrong
  category) rejects the whole answer as `invalid_output` instead of dropping that finding. The prompt version is now
  2, so earlier checks no longer count as up to date; run **Check published skills** to check them again.
- The CodeAlive starter pack has twelve skills:
  - `pragmatic-orchestration` follows its upstream release 5.0.1, and `coordinator-mode` from the same release is new;
  - `ux-best-practices` (UX audits and design against WCAG 2.2 AA) and `ubiquitous-language` (a project thesaurus for
    naming) are new.

  Installing the pack again adds the new skills and a new version of `pragmatic-orchestration`; versions already
  installed stay as they are. `pack.json` carries the local changes listed in `NOTICE.md` as edit rules, and the
  install puts them on each skill's tracked source.

### Fixed
- Git imports, mirrors and source checks take files exactly as they are in the repository. On Windows, Git's
  `core.autocrlf=true` (the Git for Windows default) used to turn line ends into CRLF in every imported text file.
  Versions imported that way stay as they are; a mirror on such a host publishes the same files with their original
  line ends once.

### Compatibility
- One database migration (`0051_artifact_sources`) and three migrations of the review-assistant plugin run on start;
  back up the data folder first, as for any upgrade. Existing artifacts with git provenance get a tracked source,
  turned on; the first background check runs one mirror interval after start (24 hours by default).
- Model checks of skills made before this release count as out of date (prompt version 2).
- No change to the CLI commands you already use, except the `harvest sessions` default above. A `skillforge publish`
  of one `.md` in a `rules/` folder publishes a rule.

## 0.5.3 — 2026-11-09

The Windows installer works again: the installers of 0.5.1 and 0.5.2 could stop while unpacking on Windows. The
archives, the CLI and the container image are unchanged.

### Fixed
- The installer unpacks its files with .NET instead of the system `tar.exe`, which converted file names through the
  console code page and failed on a dependency file with a non-ASCII name. Reinstalling the same version replaces its
  folder. Your data folder is not touched.
- The release script passes the payload folder to NSIS with the host's path separator, so the installer also builds
  with `makensis` on Windows.
- The README, the changelog and "Why SkillForge" named rules among the artifact types; the seven types are skills,
  commands, agents, hooks, plugins, settings profiles and MCP servers.

### Changed
- The release workflow installs the Windows installer on a Windows runner before it publishes anything.

### Compatibility
- No change to data, the API or the CLI. If the 0.5.1 or 0.5.2 installer stopped, run the 0.5.3 installer.

## 0.5.2 — 2026-11-09

CI on Windows is green again. No change to the product.

### Changed
- The release script and its tests share one way to run `tar`: on Windows the system `tar.exe` first and, when it
  fails (it crashed on the GitHub Windows runner), Git's GNU tar.

### Compatibility
- No change to data, the API or the CLI.

## 0.5.1 — 2026-11-09

The first release built by GitHub Actions: 0.5.0 was tagged, but its release workflow stopped before publishing
anything. Same product as 0.5.0, now also as a container image, with a tour and screenshots in the README.

### Added
- The container image `ghcr.io/marin-ai-tech/skillforge` (`:<version>` and `:latest`), published by the release
  workflow: the registry starts with one `docker run`. CI builds the image and checks that it answers the health check.
- A short animated tour and screenshots of the catalog, publishing, an artifact page, the Quality and Install tabs, the
  lifecycle board, metrics and the help center in the README.

### Changed
- CI and the release workflow install NSIS and the official Windows `node.exe` before the tests, since the release
  tests build the installer; test servers get 60 seconds to start on hosted runners.
- On Windows without the system `tar.exe`, the release script uses GNU tar with `--force-local`, and a failed `tar`
  now reports its error.

### Compatibility
- No change to data, the API or the CLI. Upgrade from 0.5.0 by installing over it.

## 0.5.0 — 2026-11-09

The first public release: a self-hosted registry for coding-agent artifacts, with review, lifecycle and installation
into eight agents.

### Added
- **Seven artifact types** with validation per type: skills, commands, agents, hooks, plugins, settings
  profiles and MCP servers.
- **Publishing** from the web interface and `skillforge publish`; **import** from zip archives, folders and git, with an
  import source policy and quarantine for fresh commits; upstream **mirrors** that re-import new releases as beta;
  installable **starter packs**.
- **Review and lifecycle**: candidate review with the self-promotion rule, statuses active, aging, zombie and retired,
  the lifecycle board with the "clean up today" list, holds and "replaced by" successors.
- **Checks**: a quality score with codes per type, hook risk analysis, duplicates and context cost, a content security
  scan with an install policy, company and team quality rules as a publish gate, evidence and evals on versions.
- **Versions and channels**: immutable, signed versions (Ed25519, checked by `skillforge install`), stable and beta
  channels, an acceptance gate, pins, downgrade protection, version diffs and rollback.
- **Teams**: organization and team visibility, ownership and co-authors, team availability (unavailable, installed by
  default, required) honoured by `sync`, `install` and `uninstall`; registry labels.
- **Agents**: install, sync and scan for Claude Code, Codex, Gemini CLI, Cursor, OpenCode, Qwen Code, Devin and
  Reckon, a Claude Code plugin marketplace and settings profiles; agent snapshots and an organization inventory.
- **MCP**: the registry as an MCP server for agents (search, read and usage reporting), MCP servers as governed
  artifacts with an origin policy, and shadow MCP servers found by `skillforge agent scan --mcp`.
- **Metrics**: a metrics dashboard, session metrics from local agent logs, transfer rate and a report for management.
- **Orchestration** (off by default): workflows, routines and platform hooks with budgets and gates.
- **Server plugins** with a versioned API, badges on artifact cards and extension pages; the bundled `review-assistant`
  plugin runs independent reviews with external reviewers or a connected model.
- **Sign-in** with passwords, OIDC (including a Google preset) and LDAP/Active Directory; four roles; tokens with
  scopes, including MCP-only tokens.
- **Operations**: backups with retention and offline restore, health, `skillforge doctor` and a diagnostics bundle,
  rotated logs with masking, an audit log with NDJSON export.
- **In-app help** for every page and an optional help assistant that answers from the help with your own
  OpenAI-compatible model.
- **Releases**: zip and tar.gz archives, the CLI as one package, a Windows installer with Node.js, a Docker image.

### Compatibility
- Node.js 24 or later. Data lives in one SQLite database and a folder of blobs; migrations run on start.
- The interface ships in English. Other languages can be added locally (see CONTRIBUTING.md).

### Known limits
- Orchestration runs commands as the server's operating-system user without file-system isolation; turn it on only
  on a trusted installation.
- Review, scans and policies lower the risk of a harmful artifact; they do not sandbox the agents that use it.
- Cursor, Gemini CLI, Devin and Reckon do not accept every artifact type; see the agent pages for what each gets.
