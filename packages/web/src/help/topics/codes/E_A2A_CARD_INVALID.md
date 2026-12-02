---
title: E_A2A_CARD_INVALID
summary: Blocking error: the agent card the registry fetched is not an A2A 1.0 card, so the A2A agent is not registered.
related: getting-started/artifact-types, pages/admin-lifecycle
---

## What it means

Blocking error: `agent-card.json` is missing, is not a JSON object, or lacks a field that A2A 1.0 marks required (`specification/a2a.proto`): `name`, `description`, `version`, `capabilities`, `defaultInputModes`, `defaultOutputModes`, a non-empty `supportedInterfaces` with `url`, `protocolBinding` and `protocolVersion`, and `skills` with `id`, `name`, `description` and `tags`. A `provider`, when given, needs `url` and `organization`. Severity label: **Blocking**.

## Common causes

An agent that still serves an A2A 0.3 card (`url` instead of `supportedInterfaces`); the address of a web page instead of `/.well-known/agent-card.json`; a skill without tags.

## How to fix

Point `--card-url` at the agent's `/.well-known/agent-card.json` and make the agent serve an A2A 1.0 card. The message names the field, never its value.

```json
{ "name": "Reckon", "description": "A coding agent.", "version": "3.221.0", "capabilities": {}, "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain"], "supportedInterfaces": [{ "url": "https://agents.example.com/a2a/v1", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }], "skills": [{ "id": "rescue", "name": "Rescue", "description": "Fix a task until a check passes.", "tags": ["coding"] }] }
```
