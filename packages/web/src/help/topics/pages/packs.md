---
title: Team method packs
summary: A method pack is how a team works as one versioned set of roles, each with artifacts at pinned versions, installed with a single command and kept at those versions by sync.
section: ui-catalog
learn:
  - What a pack and its roles contain
  - How to publish a new pack version
  - How to install a pack or one role
  - Why sync keeps pack versions
related: getting-started/cli, getting-started/versions-and-digests, pages/catalog
---

## What this page is for

Teams want to adopt a whole way of working — how they plan, build and review — not a loose set of skills. A pack captures it: a name, a version, a title and roles such as `developer` or `reviewer`, each listing skills, commands, agents, hooks, plugins, settings profiles or rules at exact versions (MCP servers and A2A agents cannot be in a pack; workflows come with the artifacts that carry them). Pack versions never change once published, so everyone who installs `team-method@1.0.0` gets the same files, even after newer artifact versions appear in the catalog.

## What you see

- The list of packs (`pack`) with title, name and latest version.
- The pack name leads to its page; **Roles** (`pack-open`) shows its roles (`pack-role`) with the pinned artifacts and a ready install command for each role.
- An empty state (`packs-empty`) when no pack has been published.

## Common tasks

1. Open the page from the user menu (`menu-packs`) or go to `/packs`.
2. Copy the command for your role, for example `skillforge pack install team-method@1.0.0 --role developer`, and run it in your project. Without `--role` every role is installed. A rule of the pack is installed for your agent the same way as `skillforge install rule/<name>`. Before writing anything the command checks every item: if one cannot be installed for the chosen agent (a rule for Devin, a hook or plugin that goes through the Claude Code marketplace), nothing is installed and the message names each such item.
3. Keep working as usual: `skillforge sync` does not move the pinned versions; installing a newer pack version moves them.
4. To publish a new pack, press **New pack** (`pack-new`, contributors and above): fill in the name, version and roles, **Check**, then **Publish**. A new version of an existing pack is published on its page. The same from a terminal: `skillforge pack publish pack.json` (`--dry-run` only checks).

> [!NOTE]
> A new version must be higher than the latest one, and only the pack's owner or an admin can publish it. Use `skillforge pack list` to see packs from the terminal.

## Permissions

Everyone signed in can see packs and install them. Contributors and above can publish a new pack; a new version of an existing pack is published by its owner or an admin. Anonymous visitors are sent to sign in.

## Error codes

The API and the CLI return these codes, the interface shows a sentence instead. General codes: [API error codes](getting-started/error-codes).

| Code | Why it happens | Fix |
|---|---|---|
| `version_not_newer` | The pack already has this version or a higher one; `message` names it. | Give the pack a higher version. |
| `unknown_item` | The registry has no such artifact or version, or you may not see it. | Check the type, the name and the exact version. |
| `item_not_active` | The artifact is not active, for example it still waits for review. | Ask a reviewer to promote it, or take another artifact. |
| `item_not_org` | The artifact is visible only to a team, and a pack is for everyone. | Ask its owner to open the artifact to everyone, or leave it out. |
| `item_type_not_allowed` | A pack cannot hold artifacts of this type; the list `allowed` in the answer names the types it can. | Remove the item. |
| `item_security_not_cleared` | The version has security findings that no reviewer has cleared. | Open the Quality tab of that version; a reviewer clears the findings, or a new version fixes them. |
