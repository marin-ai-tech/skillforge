---
title: Usage metrics from sessions
summary: How the CLI counts registry skill usage in local agent sessions without uploading transcripts, and exactly what leaves your machine.
section: evidence
learn:
  - What the CLI parses locally
  - Which fields are uploaded, including the model, and how to leave the model out
  - How Verification Pass Rate is computed
  - What `--include-local` and `--include-sessions` send, who can see it, and the comparison thresholds
  - How to delete your session data
related: getting-started/evidence-and-usage, getting-started/cli, pages/me, pages/artifact, actions/me/sessions-delete, getting-started/ablation-report
---

SkillForge can learn **how often registry skills are used in agent sessions** without uploading transcripts. Parsing happens **on your machine** in the CLI. Only a few fact fields leave the workstation, and only for skills whose names already appear in the registry you can see.

## What is parsed locally

Claude Code writes JSONL under `~/.claude/projects` (override with `SKILLFORGE_SESSIONS_ROOT` or `--root`). The `claude-code` adapter streams line-by-line, reads only `*.jsonl` inside the root, skips lines over 1 MiB and files over 200 MiB, ignores bad JSON, and **does not follow symlinks or junctions outside the root**. Nothing from a transcript is executed.

A skill call is a `tool_use` with `name: "Skill"` and `input.skill`. A skill preloaded to a subagent through its `skills:` field is seen in the subagent's log and counts too, with `basis: preloaded`; a call and a preload in one agent run are one fact. The skills an sdlc stage command prints into itself (the `## Skills of this stage (<stage>)` block of `/sdlc:build`, `/sdlc-build` and the other stages) count the same way: one `preloaded` fact for each skill whose text is there. The block counts only at the start of the message the client wrote for the command: the same text in an answer, in a command's output or later in a message counts for nothing, and a skill marked `Missing` or past the size limit has no fact. The metrics panel shows how many sessions only preloaded the skill. The verification window runs from that call until the next **different** skill or the end of the session. The last matching test/build command in the window sets `verification` to `pass`, `fail`, or `none`.

## What is uploaded

Each fact is exactly `{ skill, session_key, used_at, verification, basis, model, version }`. `model` is the model that called the skill: `message.model` of the Claude Code line with the call (never `<synthetic>`) or `modelID` of the OpenCode message; for an sdlc stage skill, the model that ran the stage command; a skill preloaded to a subagent through `skills:` has none. The provider, tokens, cost and message text are not sent. Add `--no-model` to send no model at all. `session_key` is the first 32 hex characters of `sha256(sessionId)` — the raw session id never leaves your machine. Prompts, commands, paths and cwd are never sent. Without `--include-local`, private local skill names are never sent either; those skills are counted only as `skipped_unknown` (a number, no names). With the flag, see **Shadow skills and privacy**.

```bash
skillforge sessions import --dry-run --json
skillforge sessions import --harness claude-code
skillforge sessions import --no-model
skillforge sessions import --include-sessions
```

> [!TIP]
> `--dry-run` prints the same facts and uploads nothing.

Without `--include-local`, batches are at most 1000 facts. With `--include-local`, a request has at most 500 facts and 500 `local_facts`. The server also caps the body at 512 KiB and 5000 **new** facts per user per UTC day.

## Shadow skills and privacy

Without `--include-local`, `skillforge sessions import` sends only facts for skills already in the registry you can see; skills that are not in the registry are counted only as `skipped_unknown` (a number, no names). The skill text, paths and descriptions are never sent.

With `--include-local`, the CLI also sends `local_facts`: the skill name and a fingerprint of the `SKILL.md` body (`mainFileFingerprint`, the same value as a version's `body_sha256`; metadata at the start of the file (frontmatter) is excluded). A local copy whose body fingerprint matches a registry version you can see is counted for that registry skill, not as a shadow skill.

An administrator sees a summary on the inventory page (`GET /api/v1/admin/shadow-skills`): name, fingerprint, and counts of people, agents, sessions and checks passed — never usernames. A skill is named only when at least two people sent it; skills of a single person are one number, without names. You see only your own shadow skills in My workspace (`GET /api/v1/me/shadow-skills`).

The server deletes session facts, shadow skill data and session records older than `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (default 365, including data already stored). Set the variable to `0` to keep everything. A fact or record older than the limit is refused on intake.

`DELETE /api/v1/me/session-facts` also deletes your shadow skill data and session records; the `deleted` count includes all of them.

## Session records

With `--include-sessions`, `skillforge sessions import` also sends one record per session, including sessions that used no skills. Each record is exactly `{ session_key, started_at, duration_s, turns, model, skills, outcome, failed_checks }` and, with `--include-local`, `local_skills` and `local_context_tokens`. `session_key` is the same 32-hex hash as in a fact. `started_at` is the earliest time in the session, `duration_s` is the difference to the last time in whole seconds, `turns` is the number of human messages, `model` is the model that wrote most of the main agent's replies (`--no-model` sends `null`), `skills` is `[{ name, basis }]` for registry skills (`invoked` if called at least once, otherwise `preloaded`), `outcome` is the last check of the session (`pass`, `fail` or `none`), and `failed_checks` is how many checks failed. With `--include-local`, `local_skills` are `{ name, fingerprint, basis }` by the same rule as `local_facts`, and `local_context_tokens` is the sum of those skills' context estimates from their `SKILL.md`.

Message text, command text, paths, `cwd` and the raw session id never leave your machine and never appear in `--dry-run` or `--json`.

The metrics panel of a skill shows a comparison of sessions with that skill and without it, per agent and model. A model is named only when at least two people reported it, as in **By model**. Shares (the green-check rate and the average context cost) are shown only when each side has at least 20 sessions from 3 people; otherwise the panel says "Not enough data" and does not show shares. Under the table: this is a link, not a cause: sessions with the skill may differ in other ways. See [Ablation](getting-started/ablation-report).

You can see your own records in My workspace. `DELETE /api/v1/me/session-facts` also deletes your session records (with `?source=`, only that source). The retention limit `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (default 365, `0` keeps everything) applies to records by `started_at`, including records already stored. A record older than the limit is refused on intake.

## Definitions

- **Skill Age** — whole days from the first published version's `published_at` to now (shown on the artifact card and metrics panel).
- **Verification Pass Rate** — `round(pass / (pass + fail), 3)`, or "—" / null when there are no pass/fail outcomes (only `none`).
- **sessions_count** — distinct `session_key` values across reporters; **users_count** — distinct reporters.
- **Invoked** (`invoked_sessions_count`) — sessions with at least one call of the skill; with **Only preloaded** they make `sessions_count`. **Assigned to roles** (`assigned_uses`) is the number of uses in usage reports with basis `assigned`: reports count uses, sessions count sessions, and the two are never added.
- **By model** (`by_model`) — the same numbers per agent and model; a model shows by name only when at least two people in the registry reported it, otherwise it counts as **Other or not reported**. When no model passes this rule, the panel says so instead of the table.
- **By agent** (`by_runtime`) — the same numbers per agent the facts were imported from (the `--harness` of `skillforge sessions import`); a source that is not a known agent counts as **Other sources** and is not shown. See [How to read metrics](getting-started/reading-metrics).

## Which version a fact stands on

The CLI finds the project of each session on your machine (the `cwd` of a Claude Code log, the `directory` of an OpenCode export) and reads the installs there: the SkillForge lock file of the agent folder in the project and in your home folder (`.skillforge-lock.json`, the `skill/<name>` entry with `installed_at`) and the sdlc record `openspec/.sdlc/team.json` (registry skills, with `at`). It sends `version`: the one version all installs made no later than the session name, or `null` when there is none or they disagree — a lock file keeps only the latest install, so the CLI does not guess. The project path and the files never leave your machine. The server keeps why the fact stands on its version (`version_basis`): `installed` (the version you sent), `unknown` (`null`, or a version the skill does not have) or `time` (no `version` at all: an older CLI and every fact imported before; the newest version published before the session, as before). Run `skillforge sessions import` again with a new CLI to replace a version set by time; an installed or unknown version is never rewritten. The metrics panel shows **By version** — a version set by time is marked — and **Version unknown: N** for the rest.

## Command patterns (heuristic)

Verification matches (word boundaries, case-insensitive) include: `npm test`, `npm run test|build|lint`, `pnpm|yarn test|build|lint`, `node --test`, `npx playwright test`, `pytest`, `python -m pytest|unittest`, `go test`, `cargo test|build|check`, `make test|check|lint`, `mvn test`, `gradle test`, `dotnet test|build`, `tsc`, `eslint`, `ruff`, `phpunit`, `rspec`. Success requires `is_error` not true and no `Exit code` other than 0. This is an honest signal of "checks after apply", not a quality score for the skill.

## Limits and deletion

MCP tokens cannot upload or delete session facts or session records. Use the cabinet panel **My sessions** (`me-sessions-delete`) or `DELETE /api/v1/me/session-facts` to remove your facts, shadow skill data and session records. Metrics on the artifact Overview update after the next refresh.

Supported harnesses are **claude-code**, **opencode** and **qwen**. For Qwen Code 0.26.9, run `skillforge sessions import --harness qwen` to read JSONL files from `~/.qwen/projects`. Only a skill call with a matching successful result in its session counts. Its verification is `none`.

For OpenCode, run `opencode export <session-id> > <dir>/<session-id>.json` for each session, then `skillforge sessions import --harness opencode --root <dir>`. A completed `skill` call counts. The last test or build command after it gives `pass` for exit code 0 and `fail` for other exit codes. The CLI reads UTF-8 and UTF-16 exports and counts unrecognized files in `skipped_lines`.
