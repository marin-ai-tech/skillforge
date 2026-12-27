# MCP

SkillForge meets the Model Context Protocol (MCP) in two ways, and this page covers both. First, SkillForge
is itself an MCP server: a coding agent connects to it and reads approved artifacts without installing files.
Second, the registry describes the other MCP servers your company approves, as artifacts of type
`mcp-server`, governed by an MCP policy and cross-checked against what people actually run.

## Connect with a prompt

The quickest way to connect is to let the agent do it. You need a coding agent that can run commands, such as
Claude Code, Codex, Cursor, OpenCode or Qwen Code; a chat-only tool cannot. Open the agent in the project you work
on, paste the prompt and replace `<server>` with the address of your SkillForge, for example
`https://skills.example.com`.

The full prompt installs the CLI, signs you in, installs the active artifacts your teams use and connects the agent
to the registry over MCP:

```text
This prompt needs a coding agent that can run commands, such as Claude Code, Codex, Cursor, OpenCode or Qwen Code.

Connect yourself to our SkillForge registry at <server>. Never ask me for a password or a token in this chat: when
a step needs one, tell me the exact command to run in my own terminal and wait until I say it is done.
1. Check that Node.js 24 or later is installed, then install the SkillForge CLI:
   npm i -g <server>/downloads/skillforge-cli.tgz
   (if that address is not found: npm i -g https://github.com/marin-ai-tech/skillforge/releases/latest/download/skillforge-cli.tgz)
2. Ask me to create an API token on <server>/me/tokens and to run: skillforge login --url <server> --token <my token>
   Then check with: skillforge whoami
3. Install the active artifacts my teams use into your own folders:
   skillforge sync --status active --runtime <your runtime: claude-code, codex, cursor, opencode, qwen or gemini>
   Tell me what was installed and what was skipped, with the reasons.
4. Ask me to create a second token on <server>/me/tokens with "Allow agents to load active skills via MCP" checked,
   to pick you in the client switch under it and to apply the HTTP snippet the page shows. If your client is not in
   the switch, tell me how to add an HTTP MCP server named skillforge at <server>/mcp with the header
   "Authorization: Bearer ${SKILLFORGE_MCP_TOKEN}": the token lives only in the SKILLFORGE_MCP_TOKEN environment
   variable, never in a config file. Then check that the skillforge MCP server answers by calling search_artifacts;
   if you only see it after a restart, tell me so.
5. Finish with two lines: how to update (skillforge sync) and how to cut access (revoke the tokens on <server>/me/tokens).
```

If the agent only needs to search and read approved skills, the short prompt connects MCP alone, without the CLI:

```text
Connect yourself to the SkillForge MCP server at <server>/mcp. Do not ask me for the token in this chat: ask me to
create a token on <server>/me/tokens with "Allow agents to load active skills via MCP" checked, to pick you in the
client switch under it and to apply the HTTP snippet the page shows. Then call search_artifacts and show me what you
can see.
```

Why two tokens: the MCP token works only for agents and the REST API refuses it, so `install` and `sync` need a
regular token (see [Consent: MCP tokens and tags](#consent-mcp-tokens-and-tags)). The prompt keeps secrets out of the
chat, so they do not end up in the agent's transcript. Read what the agent proposes to run before you run it.

## Part 1. SkillForge as an MCP server for agents

### What an agent can do

The endpoint is `POST /mcp` (JSON-RPC 2.0, Streamable HTTP), also reachable through the `skillforge mcp`
stdio bridge. It offers six tools:

| Tool | What it does |
|---|---|
| `search_artifacts` | Search approved artifacts by `query`, `type` and `tag`; `limit` is 1–50, 20 by default |
| `get_artifact` | Return an artifact: the text of its main file, the list of files, each with `sha256` and a `binary` flag, and the version `digest` |
| `read_artifact_file` | Return one file: UTF-8 text up to 256 KiB, other files up to 4 MiB as base64 |
| `read_artifact_files` | Return all files of a version in one call, each as `read_artifact_file` does; files over 4 MiB or past 8 MiB in one answer are listed in `omitted` with a reason |
| `record_usage` | Report that an artifact was applied and whether it helped — `helped` is a number, or `null` when the benefit was not measured — optionally with `basis` `loaded` or `assigned` |
| `list_news` | Registry news since `since` (7 days by default), at most `limit` (20, up to 100), optionally of `kinds`: new artifacts, stable versions, status changes with the replacement, and posts for the token owner's audience |

`helped` must be sent: a number from 0 to `uses`, or `null`. `helped: null` counts the use and leaves Transfer Rate
alone; `helped: 0` says that the skill did not help. One person can send up to 200 reports per artifact a day. A server
that does not know `null` answers with an error and records nothing. To check first, look at `record_usage` in
`tools/list`: its `helped` has the type `["integer", "null"]`. The answer carries `unassessed_count` and `report`, the
report as stored (for a repeated `report_id`, the first one).

All but `record_usage` only read. `list_news` follows the same consent as search (the owner's rights and the token's
tags), except that a retired, zombie or aging artifact still gives its news, so an agent learns that a skill it uses
was retired and what replaces it; candidates never appear. Through MCP an agent cannot publish, change a lifecycle status or install files;
that stays with `skillforge install` and the web interface.

Enabled plugins with the `mcp` capability add their own tools to the same list ([Plugins](14-plugins.md)). A tool a
plugin marks for integrations is visible only to a token created with `integration: true` (**For an integration,
not an agent** on the token page); an agent's token does not see it.

### What an agent can see

- Only artifacts in status `active`, the same set as the Claude Code marketplace. Candidate, aging, retired
  and zombie artifacts answer as not found, so an agent cannot probe drafts.
- Only what the token's owner may see: team visibility applies (see
  [Teams, visibility and ownership](11-teams-visibility-ownership.md)).
- A path given to `read_artifact_file` must match a file path of the version exactly: no `..`, no
  backslashes, no normalisation tricks.
- Because `get_artifact` returns hashes and the digest, a client can verify what it received.

### Consent: MCP tokens and tags

MCP is off by default. To allow it, create an API token on `/me/tokens` and enable **Allow agents to load
active skills via MCP**.

- Optionally add up to ten kebab-case MCP tags (each at most 32 characters). The agent then sees only active
  artifacts that share at least one tag, matched against version tags or registry labels. Empty tags expose
  every active artifact you can see.
- Consent is fixed at creation. To change it, create a new token and revoke the old one.
- An MCP token works only for agents. On the REST API it may call just `GET /api/v1/me` and
  `GET /api/v1/health`; anything else returns `403 mcp_token_forbidden`, whatever your role. Use a regular
  token for `install`, `sync` and `publish`.
- Revoking the token cuts the agent's access at once.

Every MCP request must carry `Authorization: Bearer <token>`. Browser cookies are ignored, and requests with
an `Origin` header are rejected, so a web page cannot drive MCP on your behalf.

### Connecting a client

After you create the token, the tokens page shows a snippet for HTTP and one for the stdio bridge, with a
switch per client. HTTP is the main way: the command carries the MCP token, and nothing else is needed; for Claude
Code the HTTP snippet is a project `.mcp.json` block that names the `SKILLFORGE_MCP_TOKEN` variable instead.

The stdio bridge `skillforge mcp` keeps the token out of the agent's configuration. It needs the MCP token, which
the CLI keeps next to your regular one. Save it once; it reads the first line of stdin, so the token stays out of
your shell history:

```bash
skillforge login --url <server> --mcp-token-stdin                      # paste the token, press Enter
Get-Clipboard | skillforge login --url <server> --mcp-token-stdin      # PowerShell, from the clipboard
pbpaste | skillforge login --url <server> --mcp-token-stdin            # macOS, from the clipboard
```

The CLI checks the token against `/mcp` first: a token without MCP consent is refused with `mcp_not_allowed` and
nothing is saved. Your regular login stays as it is, so `install` and `sync` keep working, and a new
`skillforge login` to the same address keeps the MCP token. The bridge sends `--token`, then `SKILLFORGE_TOKEN` from
the client's environment, then the saved MCP token, then the regular one; a regular token gets `mcp_not_allowed`, and
the bridge then prints the command above. It exits with code 3 without a URL and 4 without a token.

```bash
# claude-code: HTTP is a project .mcp.json block (below); the token never appears on the command line
claude mcp add skillforge -- skillforge mcp                                   # recommended
claude mcp remove skillforge      # an entry from the former HTTP command kept the token in ~/.claude.json

# Codex: the token never appears on the command line; config.toml keeps only the variable name
codex mcp add skillforge --url <server>/mcp --bearer-token-env-var SKILLFORGE_MCP_TOKEN
codex mcp add skillforge --env SKILLFORGE_URL=<server> -- skillforge mcp      # recommended

# OpenCode: expands {env:SKILLFORGE_MCP_TOKEN} at start; running the command again replaces a former entry
opencode mcp add skillforge --url <server>/mcp --header "Authorization=Bearer {env:SKILLFORGE_MCP_TOKEN}"
opencode mcp add skillforge -- skillforge mcp

# Qwen Code (user scope): HTTP is a ~/.qwen/settings.json block (below)
qwen mcp add -s user skillforge skillforge mcp
qwen mcp remove -s user skillforge   # an entry from the former HTTP command kept the token in ~/.qwen/settings.json
```

For Claude Code over HTTP, put this block into the project `.mcp.json` and set `SKILLFORGE_MCP_TOKEN` to the MCP
token in the environment Claude Code starts from. Claude Code expands `${SKILLFORGE_MCP_TOKEN}` at start, so the file
keeps only the variable name. The former `claude mcp add --transport http` command wrote the token into
`~/.claude.json` in plain text; remove such an entry with `claude mcp remove skillforge` and connect again.

```json
{"mcpServers":{"skillforge":{"type":"http","url":"<server>/mcp","headers":{"Authorization":"Bearer ${SKILLFORGE_MCP_TOKEN}"}}}}
```

Every other HTTP entry names the same variable in its client's syntax, and the client expands it at start: set
`SKILLFORGE_MCP_TOKEN` to the MCP token in the environment Codex, OpenCode, Qwen Code or Cursor starts from. Codex
reads it with `--bearer-token-env-var SKILLFORGE_MCP_TOKEN`; an entry made by the former command reads another
variable, so run the command again. Qwen Code gets a block for `mcpServers` in the user-level
`~/.qwen/settings.json`, not a command, because bash and PowerShell would expand the variable before Qwen Code saves
it:

```json
{"mcpServers":{"skillforge":{"httpUrl":"<server>/mcp","headers":{"Authorization":"Bearer ${SKILLFORGE_MCP_TOKEN}"}}}}
```

Cursor is configured in the user-level `~/.cursor/mcp.json`. Its HTTP entry names `${env:SKILLFORGE_MCP_TOKEN}`;
an entry with the token itself in the header should get the variable instead. The stdio entry keeps the token out of
the file:

```json
{"mcpServers":{"skillforge":{"url":"<server>/mcp","headers":{"Authorization":"Bearer ${env:SKILLFORGE_MCP_TOKEN}"}}}}
```

```json
{"mcpServers":{"skillforge":{"command":"skillforge","args":["mcp"]}}}
```

Do not commit a token: keep it out of a project-level `.cursor/mcp.json`. Any other MCP client connects over
HTTP to `<server>/mcp` with `Authorization: Bearer`. The per-runtime pages under [Agents](agents/README.md)
list the details.

### Content risk

Treat skill bodies as untrusted text inside the agent prompt: a careless or malicious skill can inject
instructions. Rely on the review gate before an artifact becomes `active` (see
[Lifecycle and review](07-lifecycle-and-review.md)), keep MCP tags narrow for sensitive teams and prefer
short-lived tokens for experiments.

## Part 2. MCP servers as artifacts

### The `mcp-server` type

An `mcp-server` artifact describes an approved MCP server that people configure in their agents. It holds two
files, stored under `mcp/<name>/`:

- `MCP.md` — frontmatter with `name`, `description` and optional `tags`, then documentation;
- `server.json` — how to run or reach the server, with the field names of the official MCP registry:
  `packages` (`registryType` `npm`, `pypi` or `oci`, `identifier`, `version`, `transport`,
  `environmentVariables`), `remotes` (`type`, `url`, `headers`) and an optional `tools` list.

A package example:

```json
{
  "packages": [
    {
      "registryType": "npm",
      "identifier": "@modelcontextprotocol/server-github",
      "version": "2025.4.8",
      "runtimeHint": "npx",
      "transport": { "type": "stdio" },
      "environmentVariables": [
        { "name": "GITHUB_PERSONAL_ACCESS_TOKEN", "isRequired": true, "isSecret": true }
      ]
    }
  ],
  "tools": [{ "name": "search_issues", "description": "Search issues and pull requests" }]
}
```

A remote example, with the secret left as a variable each person fills in:

```json
{
  "remotes": [
    {
      "type": "streamable-http",
      "url": "https://mcp.sentry.dev/mcp",
      "headers": [
        { "name": "Authorization", "isSecret": true, "value": "Bearer {sentry_token}",
          "variables": { "sentry_token": { "isSecret": true } } }
      ]
    }
  ]
}
```

Publish it like any other artifact:

```bash
skillforge validate ./mcp/github-tools --type mcp-server
skillforge publish ./mcp/github-tools --type mcp-server
```

SkillForge does not install an MCP server into agents yet, and an MCP server is not a marketplace plugin:
people configure it in their agent by hand, as its artifact page shows.

### What publishing refuses

| Code | Refused when |
|---|---|
| `E_MCP_JSON_INVALID` | `server.json` is missing, not an object, or lists neither `packages` nor `remotes`; a package has no `identifier` |
| `E_MCP_UNPINNED` | an `npm` or `pypi` package has no exact version, or an `oci` image has no `@sha256:` digest (`latest`, ranges and tags are refused) |
| `E_MCP_SECRET_LITERAL` | a variable, header or argument that is secret, or looks secret, has a literal value or default |
| `E_MCP_SHELL` | `runtimeHint` is a shell, or an argument contains shell syntax such as `;`, `\|`, `&&` or `$(` |
| `E_MCP_TRANSPORT_UNKNOWN` | an unknown `registryType`, package transport (not `stdio`, `streamable-http`, `sse`) or remote type |
| `E_MCP_URL_INVALID` | a remote `url` that is not plain `https`, carries credentials or a key-like query parameter, or points to `localhost` |
| `E_MCP_POLICY` | the package type or remote origin is not allowed by the MCP policy |

Values made only of `{variables}`, optionally after `Bearer`, are references, not literals. Open a code in
in-app help (for example `codes/E_MCP_UNPINNED`) for causes and fixes.

### The MCP policy

An admin sets the policy in the **MCP servers policy** panel on the **Registry policies** page
(`/admin/lifecycle`), or with `GET` and `PUT /api/v1/admin/mcp-policy`:

- `registry_types` — which package types an MCP server may run from (`npm`, `pypi`, `oci`; all three by
  default);
- `remote_origins` — which remote origins are allowed, as `https://host[:port]` or `https://*.domain` (the
  wildcard matches subdomains only), at most 100. The list is empty by default, so remote servers cannot be
  published until an admin allows their origin.

```json
{ "registry_types": ["npm", "pypi", "oci"], "remote_origins": ["https://mcp.sentry.dev", "https://*.acme.example"] }
```

Every change is written to the audit log as `mcp_policy_change`. A version outside the policy is refused
with `E_MCP_POLICY`; the message names the field and the origin, never the path.

### The server card

On the artifact page, the Overview of an `mcp-server` shows the MCP server card:

- the package and version, or the remote address;
- variables and headers, marked secret or required;
- the tools it declares;
- whether this version matches the current MCP policy, with the reason when it does not;
- how many installs the inventory has seen, by how many people, and how many run this exact version;
- source releases: whether a newer package version is out at npm or PyPI (or that the check failed, or that checks
  are not available for container images). The owner, a maintainer or an admin can start a check from the card;
- other pinned versions seen in agent snapshots, when they differ from the version in the registry.

The usage numbers are counts only. A package matches by its identifier and registry type whatever the launcher (`npx`, `bunx`,
`pnpm dlx`, `uvx`), a remote server by its origin. The organisation inventory also has columns for the version in
the registry and for how many installs use a different version.

Release checks use `SKILLFORGE_NPM_REGISTRY_URL` and `SKILLFORGE_PYPI_URL` (https, or http only on loopback).
`SKILLFORGE_MCP_RELEASE_CHECK=false` turns the checks off. See [Environment variables](03-self-hosting.md#environment-variables).

### Connecting an approved server to an agent

SkillForge does not install MCP servers into agents: each person, or their agent, adds the server to the agent's
MCP configuration by hand, in the version the registry approves. The artifact is the source of truth, so the
configuration copies `server.json` and does not invent a version.

The quickest way is to let the agent do it. The agent must be able to run commands and already be connected to the
registry over MCP ([Connect with a prompt](#connect-with-a-prompt)). Replace `<name>` with the artifact name, for
example `codegraph`:

```text
This prompt needs a coding agent that can run commands and is already connected to our SkillForge registry over MCP.

Connect the MCP server <name> approved in our SkillForge registry to this project, in the approved version. Never ask
me for a secret in this chat: when the server needs a key or a token, tell me the variable to set or the command to
run in my own terminal, and wait until I say it is done. Show me every file change before you apply it.
1. Read the approved description: call get_artifact with type "mcp-server" and name "<name>", then read_artifact_file
   for mcp/<name>/server.json and mcp/<name>/MCP.md. Tell me the package and version (or the remote address), the
   transport, the arguments, the variables and headers it needs, and the tools it declares.
2. Add it to this project's MCP configuration for your client (for Claude Code: .mcp.json), exactly as server.json
   says. A package runs pinned: npm as npx -y <identifier>@<version> <arguments>, pypi as uvx <identifier>==<version>
   <arguments>, oci as the image by its digest. A remote server is added by its url, with secret headers as references
   to variables, never literal values. Keep the other servers as they are; replace a server with the same name only
   after I agree.
3. Follow the setup steps in MCP.md (for example, building an index), restart if your client needs it, and check that
   the server's tools answer.
4. Tell the registry what you run: skillforge agent scan --runtime <your runtime> --mcp (names, versions and variable
   names only, never values), and show me the summary it prints.
5. Finish with one line: to update, the new version is approved in SkillForge first, then the version in the
   configuration changes.
```

By hand, the same steps:

1. Open the artifact page (`/artifacts/mcp-server/<name>`) and read the server card and `MCP.md`.
2. Add the server to the project configuration. For a package, pin the version from `server.json`; for Claude Code,
   in `.mcp.json`:

   ```json
   { "mcpServers": { "codegraph": { "type": "stdio", "command": "npx", "args": ["-y", "@colbymchenry/codegraph@1.6.4", "serve", "--mcp"] } } }
   ```

   On Windows, Claude Code starts a stdio server through `npx` only behind `cmd /c`. The scan reads the package
   and version behind the wrapper (`/c` or `/k`, unwrapped once), so the entry still matches the approved artifact:

   ```json
   { "mcpServers": { "codegraph": { "type": "stdio", "command": "cmd", "args": ["/c", "npx", "-y", "@colbymchenry/codegraph@1.6.4", "serve", "--mcp"] } } }
   ```

   A project entry wins over a user-level entry with the same name, so a project stays on the approved version even
   when a global install changes. A remote server keeps its secret as a variable reference, for example
   `"headers": { "Authorization": "Bearer ${SENTRY_TOKEN}" }`, and the value lives in the environment.
3. Do what `MCP.md` asks (an index, a login), restart the agent if it needs it, and call one of the declared tools.
4. Run `skillforge agent scan --runtime claude-code --mcp`, so the inventory shows the server and its version next to
   the approved one.

To update, register the new version of the artifact first, then change the version in the configuration and scan
again. A server that runs without a matching artifact shows up in the inventory as a shadow server (see below).

## Shadow MCP servers

The MCP servers people actually run come from `skillforge agent scan --mcp`, which sends names, transport,
package and pinned version, remote origin and variable names, never values (see
[Agents and inventory](12-agents-and-inventory.md)). The organisation inventory lists every server it has
seen, with unpinned installs and literal secrets first, and names the `mcp-server` artifact that declares
the same package or origin. A server with no such artifact is a shadow server.

A practical loop for admins:

1. Ask people to scan with `--mcp`.
2. In the inventory, look for shadow servers with several installs and for literal secrets.
3. Describe the servers you approve as `mcp-server` artifacts, pinned and without secret values, and allow
   their remote origins in the policy.
4. Ask people to fix literal secrets on their machines (a reference such as `${VAR}`) and to pin versions,
   then scan again.

## See also

- [Artifact types](05-artifact-types.md) — every type, including `mcp-server` and the `plugin` type's
  optional `.mcp.json`.
- [Quality and security](09-quality-and-security.md) — the other publish checks.
- In-app help: `getting-started/mcp`, `getting-started/artifact-types`, `pages/tokens`,
  `pages/admin-inventory`, `pages/admin-lifecycle`, `pages/artifact`.
