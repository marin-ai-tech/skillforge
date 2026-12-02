---
title: E_A2A_POLICY
summary: Blocking error: the company's A2A policy does not allow the address of this agent card or of one of its interfaces.
related: getting-started/artifact-types, pages/admin-lifecycle
---

## What it means

Blocking error: the origin of `card_url` or of a `supportedInterfaces[].url` matches no entry of the A2A policy's `card_origins`. An entry is `https://host[:port]`, `https://*.domain` (subdomains only) or `http://<internal IP>:<port>`. With an empty list no A2A agent is registered. The registry checks `card_url` before it sends any request. Severity label: **Blocking**.

## Common causes

A new agent nobody has approved yet; a card whose interfaces point to another host than the card itself.

## How to fix

Ask an admin to review the address and add it on the lifecycle page (`a2a-policy`). The message names the field and the origin, never the path.

```json
{ "card_origins": ["https://agents.example.com", "https://*.corp.example", "http://172.17.0.1:7710"] }
```
