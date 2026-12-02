---
title: Delete my session data
summary: Deletes your session data on the registry (session facts, shadow skills and session records); local transcripts on your machine are untouched. Use it to remove privacy-sensitive usage data or test imports.
related: getting-started/session-metrics, pages/me, actions/me/menu-me
---

## What it does

Removes every session usage fact attributed to your signed-in account from the registry (`DELETE /api/v1/me/session-facts`), including shadow skill data and session records; the `deleted` count includes all of them. Artifact metrics such as sessions count and Verification Pass Rate update for other readers. Local Claude Code transcripts on your machine are never touched.

## Privacy

Without `--include-local`, `skillforge sessions import` does not send the names of skills that are not in the registry. With the flag it sends only a name and a fingerprint of the `SKILL.md` body (`mainFileFingerprint`, the same as a version's `body_sha256`; metadata at the start of the file (frontmatter) is excluded), never the text. With `--include-sessions` it also sends one record per session: `{ session_key, started_at, duration_s, turns, model, skills, outcome, failed_checks }` and, with `--include-local`, `local_skills` and `local_context_tokens`. Message text, command text, paths, `cwd` and the raw session id never leave your machine. With `--no-model`, facts and session records are sent without a model name. An administrator sees a summary without people; you see only your own. The retention limit `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (default 365, `0` keeps everything) applies to facts and to session records (by `started_at`) already stored.

## When to use

Use when you want to clear privacy-sensitive usage attribution you previously uploaded with `skillforge sessions import`, or after testing imports on a shared registry.

> [!CAUTION]
> Confirm in the dialog; the action cannot be undone from the UI.

## Requires

Requires sign-in as the same user who uploaded the facts. MCP tokens cannot call this route. Optional `?source=` filter deletes only facts, shadow skill data and session records from that harness source.
