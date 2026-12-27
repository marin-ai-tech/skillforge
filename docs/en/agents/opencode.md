# OpenCode

OpenCode reads skills, commands and agents from `.opencode` in a project and from `~/.config/opencode` for the user.
SkillForge installs skills unchanged and translates commands and agents into the frontmatter OpenCode accepts. This
page lists the folders, the translation rules, the MCP connection and the MCP configs that `agent scan --mcp` reads.

## On this page

- [Folders](#folders)
- [What installs and how](#what-installs-and-how)
- [Install and sync](#install-and-sync)
- [Commands and agents for OpenCode](#commands-and-agents-for-opencode)
- [Connect OpenCode over MCP](#connect-opencode-over-mcp)
- [Scan the agent folder](#scan-the-agent-folder)
- [Known limits](#known-limits)
- [See also](#see-also)

## Folders

| | Value |
|---|---|
| `--runtime` | `opencode` |
| Project folder | `.opencode` in the current directory |
| User folder | `~/.config/opencode` (`--scope user`) |
| Lock file | `.skillforge-lock.json` in that folder |

Support is verified against the real client in automated tests.

## What installs and how

| Type | How it installs |
|---|---|
| `skill` | copied as is to `skills/<name>/` |
| `command` | translated to `commands/<name>.md` |
| `agent` | translated to `agents/<name>.md` as a subagent |
| `hook` | not supported: "hooks are not supported by opencode (its hooks use a different event and settings schema); install the hook in Claude Code with /plugin install" |
| `plugin` | not supported: "Claude Code plugins are not supported by opencode; install the plugin in Claude Code with /plugin install" |
| `settings` | not supported: "settings profiles are not supported by opencode (they target Claude Code settings.json)" |
| `mcp-server` | not installed yet; configure it in OpenCode by hand as the artifact page shows |
| `rule` | copied as is to `rules/<name>.md`, project scope only; the line `.opencode/rules/*.md` is added once to `instructions` of the project's OpenCode config, so OpenCode loads the rules on every turn (it has no path rules) |

## Install and sync

```bash
skillforge install skill/pdf-tools --runtime opencode
skillforge install agent/code-reviewer --runtime opencode --scope user
skillforge sync --runtime opencode --status active --prune
skillforge outdated --runtime opencode
```

## Commands and agents for OpenCode

| Type | File | Frontmatter | Body |
|---|---|---|---|
| command | `commands/<name>.md` | only `description` (omitted when there is none) | unchanged |
| agent | `agents/<name>.md` | `description`, `mode: subagent` and, for a restricted agent, `permission` | unchanged |

OpenCode takes the agent name from the file name. Other agent fields are dropped on purpose, because OpenCode rejects
its whole configuration when it meets Claude Code values of `color` or `tools`. The CLI prints
`warning: agent <name>: dropped <fields> (not supported by opencode)` to stderr.

The restrictions those fields carry are not lost: an agent that forbids itself editing, the shell or the network
(`tools` without the class, `disallowedTools` with it, `readonly: true`) gets `permission` with `edit: deny`,
`bash: deny` or `webfetch: deny`. For an sdlc reviewer role (`tools: [read, grep, glob, bash]`, `readonly: true`)
that is `edit: deny` and `webfetch: deny`, the same as sdlc writes; `opencode debug agent <name>` shows the result.

## Connect OpenCode over MCP

Create an MCP-enabled token on `/me/tokens` and pick OpenCode in the client switch:

```bash
opencode mcp add skillforge --url <server>/mcp --header "Authorization=Bearer {env:SKILLFORGE_MCP_TOKEN}"
opencode mcp add skillforge -- skillforge mcp
```

The second command runs the `skillforge mcp` stdio bridge, which uses the MCP token saved once with
`skillforge login --url <server> --mcp-token-stdin`. Note the `Authorization=Bearer` form of the header that OpenCode expects. The first command keeps only the variable name in
the config: OpenCode expands `{env:SKILLFORGE_MCP_TOKEN}` at start, so set the variable to the MCP token in the
environment OpenCode starts from. An entry made by the former command kept the token in plain text; running the
command again replaces it.

## Scan the agent folder

```bash
skillforge agent scan --runtime opencode --name laptop-opencode
skillforge agent scan --runtime opencode --name laptop-opencode --mcp
```

Without a folder argument the scan reads `.opencode`. An agent file without `name` in its frontmatter takes its name
from the file name. An item the CLI installed with translation and that you did not change compares as `in_sync` or
`outdated` through the lock file and shows "installed with translation".

With `--mcp`, the CLI also reads every OpenCode config it finds:

| Scope | Files |
|---|---|
| project | `opencode.json`, `opencode.jsonc`, `.opencode/opencode.json`, `.opencode/opencode.jsonc` in the current directory |
| user | `~/.config/opencode/opencode.json`, `~/.config/opencode/opencode.jsonc` |

Comments in `.jsonc` files are allowed. Only names, transport, package and pinned version, the remote origin and
variable names are sent, never values.

## Session metrics

`skillforge sessions import --harness opencode --root <dir>` reads session exports. Make them first with
`opencode export <session-id> > <dir>/<session-id>.json`. See [Session metrics](../16-session-metrics.md).

## Known limits

- Agents always install as subagents; `description` is kept, and the agent's tool restrictions become `permission`.
- The user folder is `~/.config/opencode`, not `~/.opencode`.
- Hooks, plugins and settings profiles are Claude Code features and do not install into OpenCode.

## See also

- [Agent runtimes](README.md) for the comparison of all agents.
- [Agents and inventory](../12-agents-and-inventory.md) for snapshot statuses and MCP findings.
- [MCP](../13-mcp.md) for MCP tools and consent.
- In-app help: `getting-started/agent-support`, `getting-started/mcp`.
