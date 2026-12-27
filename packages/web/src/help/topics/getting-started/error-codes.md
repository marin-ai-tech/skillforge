---
title: API error codes
summary: What each error code of the server can mean, how to fix the cause, and which topic explains the codes of an action.
section: operations
learn:
  - What the fields of an error answer say
  - What the codes common to all requests mean
  - Which topic explains the codes of an action
related: getting-started/cli, getting-started/server-update-and-stops, pages/not-found
---

When the server refuses a request, it answers with a short **error code**. The code is the same in every language and does not change when the text around it does, so use it in a search, in a script or in a message to an admin. The interface usually shows a sentence instead of the code. The CLI prints the code itself, and with `--json` the whole answer.

To find a code, type it into the search of the help centre or ask the help assistant about it.

## How to read an answer

```json
{
  "error": "bad_request",
  "message": "days must be an integer 1..365"
}
```

- `error` is the code. It is always there.
- `message` explains this very case in English, when there is something to add.
- `errors` lists the problems of a package or a definition one by one.
- `request_id` names the request in the server log. Some answers have it only in the header `x-request-id`.

Some codes add their own fields, for example `owner` for `not_owner`: the person to ask.

## General codes

Any request can end with these codes.

| Code | Why it happens | Fix |
|---|---|---|
| `bad_request` | A field is missing or has a wrong value. `message` or `fields` usually names it. | Correct the field and send the request again. |
| `unauthorized` | You are not signed in, the session has ended, or the token is wrong or revoked. | Sign in again or create a new token. |
| `forbidden` | You are signed in, but your role or your relation to the artifact does not allow this. | See [Roles](getting-started/roles), then ask the owner or an admin. |
| `not_found` | There is no such address, artifact, version or record. The answer is the same for a team artifact you may not see, so that it does not reveal what exists. | Check the type and the name. If a colleague can open it, ask for access to the team. |
| `conflict` | The same thing already exists, for example an agent with this name. | Choose another name, or change the existing one. |
| `disabled` | At sign-in: the password is correct, but an admin has disabled this account. | Ask an admin to enable it. |
| `purged` | An admin purged this version or artifact for good. | Take another version; see [Purge](getting-started/purge). |
| `feature_disabled` | This part of the server is turned off, for example the workflows. | Ask the operator whether it can be turned on. |
| `rate_limited` | Too many actions of one kind: sign-in attempts, comments, usage reports, session uploads or eval runs. | Wait: up to 15 minutes after failed sign-ins, up to an hour after comments. Daily limits start again at midnight UTC. |
| `validation_failed` | The package did not pass validation, and nothing was published. `errors` lists the `E_*` codes. | Fix them one by one: each has its own topic in the section **Validation codes**. |
| `internal_error` | The server failed in a way it did not expect. | Try once more, then give an admin the `request_id`. |
| `error` | The HTTP layer of the server refused the request before SkillForge looked at it. Codes that start with `FST_ERR` mean the same; `FST_ERR_CTP_BODY_TOO_LARGE`, for example, says that the request is too large. | Read the HTTP status and `message`. |
| `request_failed` | The interface got an answer without a code, usually because the server or a proxy before it is not available. | Reload the page. If it repeats, tell an admin. |

The codes `timeout`, `failed` and `invalid_output` belong to one case of an eval run: the runner did not answer in time, ended with an error, or answered in a wrong form. See [Eval runs](getting-started/eval-runs-runners).

## Codes for your own API client

The interface, the CLI and the agent settings build correct requests themselves. If you write your own client, you can also get these codes.

| Code | Why it happens | Fix |
|---|---|---|
| `invalid_body` | The body of a session upload is not a JSON object. | Send an object with `source` and a list. |
| `invalid_source` | `source`, the name of the program that sends the sessions, is empty or longer than 64 characters. | Give a short name. |
| `invalid_facts` | `facts` in a session upload is not a list. | Send a list, even an empty one. |
| `invalid_local_facts` | `local_facts` is there but is not a list. | Send a list or leave the field out. |
| `invalid_records` | `records` in an upload of session records is not a list. | Send a list. |
| `batch_too_large` | One upload has over 1000 session facts, or over 200 session records. | Split it into several requests. |
| `too_many_skills` | The session records of one upload name more than 20,000 skills in total. | Send fewer records at a time. |
| `invalid_request` | A question to the help assistant has a wrong form, for example an unknown language or mode. | Correct what `message` names. |
| `origin_not_allowed` | The request to the MCP endpoint has an `Origin` header, so it came from a web page. The endpoint serves agents, not browsers. | Connect from an agent or through `skillforge mcp`. |
| `release_check_disabled` | The check for new releases of an MCP server is turned off on this server. | The operator turns it on with `SKILLFORGE_MCP_RELEASE_CHECK`. |

## Codes of local mode

In [local mode](getting-started/sso) there is no sign-in, so the server accepts requests only from this computer.

| Code | Why it happens | Fix |
|---|---|---|
| `misdirected_host` | The server was opened by a name or an address of the network, not by a loopback address. | Open `http://127.0.0.1` or `http://localhost` with the port of the server. To let others in, turn on sign-in instead of local mode. |
| `cross_origin` | A page of another site sent the request, and the server refused it to protect your registry. | Use the interface of SkillForge itself. If you did not expect this request, close the page that sent it. |

## Where the other codes are explained

Each code is described where it appears, in the section **Error codes** of the topic:

- **Publishing:** [upload](getting-started/upload-artifacts), [the Publish page](pages/publish), [versions and release notes](getting-started/versions-and-digests), [channels](getting-started/channels-and-pinning), [metadata](getting-started/metadata), [provenance](getting-started/provenance), [import](pages/import), [tracked sources](getting-started/tracked-sources).
- **Review and lifecycle:** [statuses](getting-started/lifecycle), [holds](getting-started/lifecycle-hold-sweep), [security clearance](getting-started/quality), [purge](getting-started/purge), [comments](getting-started/comments-and-threads).
- **Access:** [teams](getting-started/teams), [ownership](getting-started/ownership), [sign-in](pages/login), [API tokens](pages/tokens), [SSO](getting-started/sso).
- **Evidence and evals:** [evidence](getting-started/evidence-and-usage), [eval runs](getting-started/eval-runs-runners), [the metrics page](pages/metrics), [catalog](pages/catalog).
- **Automation:** [workflows](getting-started/workflows), [routines](getting-started/routines), [run outputs](getting-started/run-outputs), [hooks](getting-started/hooks-runtime), [plugins](getting-started/plugins), [plugin notifications](getting-started/notifications-for-plugins).
- **Agents and the assistant:** [agents](getting-started/agents), [help assistant](getting-started/assistant), [method packs](pages/packs).
- **Administration:** [registry policies](pages/admin-lifecycle), [assistant settings](pages/admin-assistant), [harvest](pages/admin-harvest), [rollout](pages/admin-rollout).
