---
title: E_SINGLE_FILE_REQUIRED
summary: Blocking error: a command, an agent or a rule must be exactly one Markdown file, so input with more or fewer of them cannot be published.
related: pages/publish, actions/publish/issue-help
---

## What it means

Blocking error: a command, an agent and a rule each need exactly one .md file. Severity label: **Blocking**. Issue codes are stable across API, UI, and import. On Publish, Blocking errors prevent a successful parse; Warnings annotate the result and should still be reviewed.

## Common causes

Uploading several Markdown files as one command, agent or rule; selecting a skill folder for command type. Confirm the selected artifact type and that paths match the canonical layout for skill (`skills/<name>/`), command (`commands/<name>.md`), agent (`agents/<name>.md`), and hook (`hooks/hooks.json`).

## How to fix

Publish a command as a single commands/<name>.md file, an agent as agents/<name>.md and a rule as rules/<name>.md. Re-run validation on the Publish page and confirm the issue disappears from the issue list (issue-help links back to this topic).

```
# only
propose.md
```
