---
title: Registering an A2A agent
summary: How to put a running A2A agent in the catalog by the address of its card, what the registry checks and who sets the policy.
section: publishing
learn:
  - Why an A2A agent is registered, not published
  - Which command registers it and who may run it
  - What the A2A policy allows
  - What the common refusals mean
related: getting-started/artifact-types, pages/admin-lifecycle, getting-started/cli, getting-started/lifecycle
---

An A2A agent is a running agent that other agents call over the A2A protocol. The registry stores its description as an artifact of the type `a2a-agent`. Nobody uploads a card of their own: the registry fetches it from the agent, so the catalog shows what the agent says about itself.

## Steps

1. An admin allows the address in the A2A agents policy on Registry policies (`a2a-policy`), one per line: `https://host[:port]`, `https://*.domain` or `http://<internal IP>:<port>`. While the list is empty, registration is closed.
2. A contributor or higher runs the command, or calls `POST /api/v1/a2a-agents`:

```bash
skillforge a2a register <name> --card-url https://agent.example.com/.well-known/agent-card.json
```

3. The registry fetches the card once, without credentials and without following redirects, checks it and publishes a candidate. The version is the card's `version` when it is semver, or `--version`.
4. A reviewer promotes the candidate as any other artifact. When the card changes, register it again: a changed card needs a new version, and the same card again is `digest_exists`.

`--description`, `--tag`, `--visibility` and `--team` work as in `publish`.

## Common refusals

- `a2a_register_required` — a package with `A2A.md` was sent to publish, validate or import. Register the agent by its address instead.
- `E_A2A_CARD_INVALID` — the card is not an A2A 1.0 card.
- `E_A2A_URL_INVALID` — the address carries credentials or a key, or uses `http` outside an internal network.
- `E_A2A_POLICY` — the address of the card or of one of its interfaces is outside the policy.
- `a2a_card_unreachable` — the registry could not fetch the card.

## What the page shows

On the Overview, the section `a2a-card` shows the addresses, the kinds of authorization (never a value), the skills, the capabilities, when the card was fetched and whether it matches the current policy. The agent's owner issues its token; the registry stores none. Nothing is installed, and an A2A agent is not in the plugin marketplace.
