# Session metrics

Session metrics show how often a skill is actually used in agent sessions and whether the work around it passed
its checks. The CLI reads your local agent session logs, extracts a few facts about registry skills, and uploads
only those facts. This page explains what is sent and what is not, how the numbers are defined, the limits, the
CLI command and the API.

## Privacy

Session transcripts stay on your machine. The CLI parses Claude Code, OpenCode and Qwen Code session logs locally and
uploads these fields per use of a skill that is visible in the registry:

| Field | Content |
|---|---|
| `skill` | the registry skill that was used |
| `session_key` | a 32-hex hash of the session id, not the id itself |
| `used_at` | when the skill was used |
| `verification` | `pass`, `fail` or `none` (see below) |
| `basis` | `invoked`, or `preloaded` when a subagent got the skill through `skills:` or an sdlc stage command printed its text into itself (`## Skills of this stage`) |
| `model` | the model that called the skill (`message.model` in Claude Code, `modelID` in OpenCode); not sent with `--no-model` |

Prompts, commands, file paths, raw session ids, providers and token counts are never sent or stored. Without
`--include-local`, the names of your private local skills are never sent either. With `--include-local`,
`skillforge sessions import` also sends `local_facts`: the skill name and a fingerprint of the `SKILL.md` body
(`mainFileFingerprint`, the same as a version's `body_sha256`; frontmatter is excluded), never the text. A copy of a
registry skill (the same body fingerprint) is counted for that skill, not as a shadow skill. An administrator sees a
summary without people (`GET /api/v1/admin/shadow-skills`): a skill is named only when at least two people sent it;
the rest is one number without names. You see only your own (`GET /api/v1/me/shadow-skills`).
The server table `session_facts` has no columns for text, paths, commands or raw session ids. You can delete everything
you uploaded at any time (see API below).

With `--include-sessions`, `skillforge sessions import` also sends one record per session,
including sessions that used no skills. Each record is exactly
`{ session_key, started_at, duration_s, turns, model, skills, outcome, failed_checks }` and,
with `--include-local`, `local_skills` and `local_context_tokens`:

| Field | Content |
|---|---|
| `session_key` | the same 32-hex hash of the session id as in a fact, not the id itself |
| `started_at` | the earliest time in the session |
| `duration_s` | the difference to the last time, in whole seconds |
| `turns` | the number of human messages |
| `model` | the model that wrote most of the main agent's replies; not sent with `--no-model` |
| `skills` | `[{ name, basis }]` for registry skills (`invoked` if called at least once, otherwise `preloaded`) |
| `outcome` | the last check of the session: `pass`, `fail` or `none` |
| `failed_checks` | how many checks in the session failed |
| `local_skills` | only with `--include-local`: `{ name, fingerprint, basis }` by the same rule as `local_facts` |
| `local_context_tokens` | only with `--include-local`: the sum of those skills' context estimates from their `SKILL.md` |

Message text, command text, paths, cwd and the raw session id never leave your machine and never
appear in `--dry-run` or `--json`.

## Definitions

| Metric | Meaning |
|---|---|
| `sessions_count` | distinct `session_key` values across all reporters |
| `invoked_sessions_count` | sessions with at least one `invoked` fact; with `preloaded_sessions_count` (only `preloaded` facts) they make `sessions_count` |
| `assigned_uses`, `assigned_repeats` | uses and repeats of usage reports with basis `assigned`; they are not in `uses` or Transfer Rate, and reports are never added to sessions |
| `unassessed_uses` | the part of `uses` reported without measuring the benefit (`helped: null`); not in Transfer Rate |
| `users_count` | distinct reporters |
| Verification Pass Rate | `round(pass / (pass + fail), 3)`; empty (shown as "—") when pass + fail = 0 |
| Skill Age | whole days from the first version's `published_at` to now |
| `versions[].sessions_count` | distinct sessions on that version, from facts whose version was installed or set by time; `installed_sessions_count` and `time_sessions_count` split them |
| `version_unknown_sessions_count` | sessions where every fact's version is unknown (the CLI found no single install made before the session) |
| `by_model[]` | the same metrics per agent and model; `model` is `null` for any model fewer than two people reported and for facts without one; empty when no row names a model — the card then says why |
| `by_runtime[]` | the same metrics per agent the facts were imported from: `runtime` and `label` from the runtime table, or `null` for every other source in one row; `verification` is `null` when the row has one user and the artifact has more |
| `comparison[]` | sessions with this skill vs without it, per agent and model; a model is named only when at least two people reported it, as in `by_model`; shares (`green_rate`, `context_tokens_avg`) are present only when each side has at least 20 sessions from 3 people (`enough: true`), otherwise they are `null` and the panel says "Not enough data". This is a link, not a cause: sessions with the skill may differ in other ways |

A fact stands on the version installed on the person's machine. The CLI finds the session's project locally (the `cwd`
of a Claude Code log, the `directory` of an OpenCode export), reads the SkillForge lock files of the agent folder in the
project and in the home folder and the sdlc record `openspec/.sdlc/team.json`, and sends the one version all installs
made no later than the session name, or `null`. No path or file content is sent. The server keeps `version_basis`:
`installed` (the sent version exists for the skill), `unknown` (`null` or a version the skill lacks) or `time` (no
`version`: an older CLI and facts imported before — the newest version with `published_at <= used_at`, otherwise the
earliest). A repeat import with the new CLI replaces a version set by time; an installed or unknown one is kept.

## How verification is detected

After a skill is called, the CLI looks at the shell commands the agent ran until a different skill is called or the
session ends, and takes the last command that looks like a test, build or lint run. Recognised patterns (case
insensitive, whole words): `npm test`, `npm run test|build|lint`, `pnpm|yarn test|build|lint`, `node --test`,
`npx playwright test`, `pytest`, `python -m pytest|unittest`, `go test`, `cargo test|build|check`,
`make test|check|lint`, `mvn test`, `gradle test`, `dotnet test|build`, `tsc`, `eslint`, `ruff`, `phpunit`,
`rspec`.

The result is `pass` when the command did not end in an error and reported no non-zero exit code, `fail`
otherwise. When no such command ran, the fact is `none` and does not count towards the pass rate.

## Limits

| Limit | Answer |
|---|---|
| more than 1000 facts in one batch, or more than 500 facts or 500 `local_facts` when `local_facts` are sent | `400 batch_too_large` for a request the server rejects; the CLI splits `--include-local` uploads into at most 500 of each (without `local_facts` the batch stays 1000) |
| body larger than 512 KiB | `413` |
| more than 5000 **new** facts per user per UTC day | `429 rate_limited` |
| an MCP token | `403 mcp_token_forbidden` |
| `used_at` more than a day in the future or older than about two years | counted as `rejected` |
| `used_at` older than `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (when it is not `0`) | counted as `rejected` on intake; does not count against the daily limit |
| an unknown skill, or one you cannot see | counted as `unknown` (whether it exists is not revealed) |
| a fact already uploaded (same reporter, artifact, `session_key` and `used_at`) | counted as `duplicates`; uploads are idempotent |
| `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` | default 365: session facts, shadow facts and session records (by `started_at`) older than this many days are deleted on start and once a day; `0` keeps everything; applies to data already stored; older facts and records are also refused on intake |

Session records (`--include-sessions`) have limits of their own: at most 200 records in one batch
(`400 batch_too_large`), 20 000 skill entries in one request (`400 too_many_skills`), a body of 512 KiB (`413`) and
2000 new records per user per UTC day (`429 rate_limited`).

## CLI

```bash
skillforge sessions import [--harness claude-code|opencode|qwen] [--root <dir>] [--since <date>] [--dry-run] [--json] [--include-local] [--include-sessions] [--no-model]
```

- An explicit `--root` takes priority over `SKILLFORGE_SESSIONS_ROOT`. Claude Code defaults to `~/.claude/projects`.
- `--harness qwen` reads Qwen Code 0.26.9 JSONL from `~/.qwen/projects` by default. A skill use requires a
  successful matching `skill` result in the same session. The recorded verification is `none`.
- `--harness opencode` reads OpenCode session exports (`opencode export <session-id> > <dir>/<session-id>.json`)
  and needs `--root <dir>`: OpenCode has no documented session store. A completed `skill` tool call is a use; the
  last test or build command after it decides `pass` or `fail`.
- `--since` uploads only facts with `used_at` on or after that ISO date.
- `--dry-run` prints the facts that would be sent and uploads nothing, so you can check exactly what leaves the
  machine.
- `--include-local` also sends `local_facts` for skills that are not in the registry (name and body fingerprint only).
  The `--json` output includes `local_facts` (also with `--dry-run`); the upload result includes `uploaded.shadow`.
  With `local_facts`, the CLI sends at most 500 facts and 500 `local_facts` per request (without `local_facts` the batch stays 1000).
- `--include-sessions` also sends one record per session (see Privacy). `--dry-run --json` prints
  `records` in the form they would be sent. Records are uploaded in batches of at most 200. If the
  server answers `404`, the CLI prints `server does not accept session records` and still exits 0
  after the facts.

Exit codes: 0 success, 2 bad arguments, 3 no registry configured or the server is
unreachable, 4 not signed in, 6 sessions root not found.

## API

| Request | Purpose |
|---|---|
| `POST /api/v1/me/session-facts` `{ source, facts, local_facts? }` | upload facts; with `local_facts`, the response includes `shadow` |
| `POST /api/v1/me/session-records` `{ source, records }` | upload session records |
| `DELETE /api/v1/me/session-facts[?source=]` | delete your facts, shadow facts and session records (all, or from one source); returns `{ deleted }` (all counted) |
| `GET /api/v1/admin/shadow-skills` | admin summary of shadow skills, without usernames; a skill is named only when at least two people sent it |
| `GET /api/v1/me/shadow-skills` | your own shadow skills |
| `GET /api/v1/me/session-records/summary` | your own session records, per agent and model; shares only with at least 20 sessions on each side |
| `GET /api/v1/artifacts/:type/:name/metrics` | per-artifact metrics (public read, subject to visibility), including `comparison` |
| `GET /api/v1/me/overview` | your overview, including `sessions` |

The artifact card also shows `skill_age_days` and a **By agent** table from `by_runtime`. The source text a client
sent is never shown; read a difference between agents as a hint, since different people use different agents for
different tasks.

## See also

- [Metrics dashboard](15-metrics-dashboard.md)
- [Lifecycle by data](08-lifecycle-by-data.md) — session use counts as activity
- [Claude Code](agents/claude-code.md)
- [Viewer handbook](handbook/viewer.md)
