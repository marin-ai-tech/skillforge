---
title: Registry policies
summary: Registry policies hold what the registry allows: security, MCP, A2A and company quality rules. The lifecycle policy with its thresholds and sweep is here too.
section: ui-admin
learn:
  - Which policies an administrator sets on this page
  - What the lifecycle table settings mean
  - How to preview a sweep with a dry run
  - How to run a real sweep safely
  - Who may open this page
related: getting-started/lifecycle-by-data, getting-started/lifecycle-hold-sweep, actions/lifecycle/sweep-run
---

## What this page is for

Route /admin/lifecycle holds the policies of the registry: what the security scan blocks, which MCP servers and A2A agents are allowed, the company quality rules and the data-lifecycle policy, which administrators inspect here and run as a sweep. Use dry-run to preview which artifacts would age, zombie, or revive before applying changes. Real runs require ConfirmDialog confirmation. Thresholds come from SKILLFORGE_* environment variables validated at server start.

## What you see

- A table of contents (`policies-toc`): Security, MCP, A2A, Quality rubric, Lifecycle.
- Policy table with aging_days, zombie windows, transfer-rate threshold, ablation minimum tasks, revive settings, and max_per_sweep.
- Enabled banner, or the word "disabled" when SKILLFORGE_DATA_LIFECYCLE is off.
- Buttons sweep-dry-run and sweep-run; results show plan rows plus aged, zombied, revived, held, and deferred counters.
- Confirm dialog before a real sweep; dry-run never asks for confirmation.
- Panel `security-policy`: whether a failed content scan blocks publishing, import and agent uploads.
- Panel `mcp-policy`: which package types (`npm`, `pypi`, `oci`) an MCP server may run from and which remote origins (`https://host` or `https://*.domain`) are allowed; without any origin, remote MCP servers are not published (`E_MCP_POLICY`).
- Panel `a2a-policy`: from which addresses A2A agent cards and their interfaces may come, one per line; while the list is empty, A2A agents cannot be registered (`E_A2A_POLICY`). See [Registering an A2A agent](getting-started/a2a-agents).
- Panel of company quality rules: a threshold, a mode, check weights and your own criteria. See [Quality](getting-started/quality).

## Common tasks

1. Open Registry policies from the user menu (Administration, Policies and connections).
2. Confirm thresholds match the intended rollout.
3. Click Dry run and review plan rules such as low_transfer.
4. Confirm Run sweep only after the dry-run plan looks right.
5. Check /lifecycle cleanup for new zombie rows afterward.

> [!WARNING]
> A real sweep changes the status of every artifact in its plan. Always run Dry run first and review the plan rows before you confirm.

## Permissions

Admin role required. Reviewers use holds and the cleanup board but cannot open this page. MCP tokens cannot call mutating admin sweep routes beyond normal admin session or API token auth rules already enforced by the server.

## Error codes

The API and the CLI return these codes, the interface shows a sentence instead. General codes: [API error codes](getting-started/error-codes).

| Code | Why it happens | Fix |
|---|---|---|
| `invalid_policy` | A policy was not saved because of a wrong value: a package type that is not in the list, or an address that is not an origin such as `https://example.com`. The import source policy on the Import page answers with the same code and names the `field`. | Read the `message`, correct the value and save again. The previous policy still applies. |
