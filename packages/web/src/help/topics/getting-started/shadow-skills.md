---
title: Shadow skills
summary: What a shadow skill is, what the CLI sends about it, who sees it and how to delete it.
section: evidence
learn:
  - What counts as a shadow skill
  - What the CLI sends about it and what never leaves your machine
  - Where an administrator and you see shadow skills
  - How to bring one into the registry or delete the data
related: getting-started/session-metrics, pages/admin-inventory, pages/me, actions/me/sessions-delete
---

A shadow skill is a skill that people use in their agent sessions and that is not in the registry. Such skills have no owner, no review and no versions, yet a team may depend on them. The registry learns about them only when a person agrees to send them.

## What is sent

`skillforge sessions import --include-local` sends two things for each local skill that is not in the registry: its name and a fingerprint of the `SKILL.md` body. The text, the paths and the description are never sent. Without the flag nothing is sent about such skills; the command only prints how many there were (`skipped_unknown`). A local copy with the same body as a registry version you can see counts for that registry skill, not as a shadow skill. Add `--dry-run` to see what would be sent.

## Who sees it

- An administrator sees the shadow skills table on the inventory page: name, fingerprint, and counts of people, agents, sessions and passed checks, never the names of people. A skill is named only when at least two people sent it; the skills of one person are one number.
- You see your own shadow skills in My workspace.

## What to do with one

Publish it: `skillforge publish <folder>`. After that the same local copy counts for the registry skill, and the team gets versions, review and an owner.

## Delete the data

**Delete my session data** in My workspace, or `DELETE /api/v1/me/session-facts`, deletes your shadow skills together with your session facts and session records. Files on your machine stay. The server deletes data older than `SKILLFORGE_SESSION_DATA_RETENTION_DAYS` (365 days by default) by itself.
