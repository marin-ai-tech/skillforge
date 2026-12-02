---
title: E_A2A_URL_INVALID
summary: Blocking error: an address of the A2A agent carries credentials or a key, or uses http outside an internal network.
related: getting-started/artifact-types, pages/admin-lifecycle
---

## What it means

Blocking error: `card_url` or a `supportedInterfaces[].url` does not parse, carries `user:password@`, carries a key in the query (`key`, `token`, `secret`, `password`, `auth`, `sig`, `api_key`), or uses `http` with a host that is not an internal IP literal (10.x, 172.16–31.x, 192.168.x, 127.x, fc00::/7). `https` is allowed for any host. Severity label: **Blocking**.

## Common causes

A test agent on `http://agent.example.com`; a token pasted into the address; a host name instead of an internal IP for an agent without TLS.

## How to fix

Use `https`, or the agent's internal IP address with `http`; never put credentials into an address. The message names the field, never the address.

```bash
skillforge a2a register reckon --card-url http://172.17.0.1:7710/.well-known/agent-card.json
```
