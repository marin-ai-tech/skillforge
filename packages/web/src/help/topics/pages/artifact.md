---
title: Artifact page
summary: The artifact page presents one artifact and a selected version. Use it to read documentation and files, compare versions, check quality and evidence, install, and manage lifecycle status.
section: ui-catalog
learn:
  - What each tab shows, from Overview to Evidence
  - How to switch versions and compare digests
  - How reviewers promote, retire and restore from the lifecycle panel
  - Which roles may publish, transition, validate and add evidence
  - What a like is, how the artifact rating is computed, and that nobody sees who liked
related: getting-started/rating-and-likes, pages/catalog, getting-started/versions-and-digests, getting-started/lifecycle, getting-started/quality, actions/artifact/tabs, actions/quality/tab-quality, getting-started/evidence-and-usage, getting-started/tracked-sources
---

## What this page is for

Route `/artifacts/:type/:name` presents one artifact identity and a selected immutable semver. Use it to read rendered documentation, inspect canonical files, compare versions and digests, read audit events, and manage lifecycle status. The lifecycle panel under the header shows the current status and, for reviewer+, transition buttons such as promote, retire, and restore. Tab and version query parameters keep links shareable. Missing artifacts show the not-found page with `data-testid="not-found"`.

## What you see

- Header fields `detail-name`, `detail-type`, `detail-status`, `detail-version`, and `detail-description`.
- Like control: a signed-in visitor who is not the owner gets the button `artifact-like` («Like», with a visible pressed state, an icon, and `aria-pressed`); it sends `PUT` or `DELETE` `/api/v1/artifacts/:type/:name/like`. The likes count is a separate element with the visible number and an sr-only label «Likes: N», for the owner, an anonymous visitor, and a signed-in visitor alike. An anonymous visitor also sees a sign-in link. A failed toggle is rolled back and shown in an error line with `role="alert"` («Couldn't save your like. Try again.»); the error is cleared on the next success. Nobody sees who liked the artifact.
- Rating block `artifact-rating` is a `section` labelled by its heading (`aria-labelledby`). It shows the score (for example 72 / 100) or «Not enough data» with «The rating appears when at least 3 people have used or liked this artifact (now: N).» (N is `rating.people`), and five parts (`data-part` `usage`, `checks`, `transfer`, `likes`, `quality`). Each part has its name, a one-line explanation, a percent or a dash (`aria-hidden` «—» plus sr-only «no data»), and the weight. A short line in normal contrast explains the formula: the rating combines five parts; a bigger weight means more influence; a part with no data is left out and the other weights are scaled up.
- Lifecycle panel `lifecycle-panel` with optional `transition-*` buttons for reviewer and admin.
- Version selector `version-select` defaulting to `latest_version`.
- Tabs `tab-overview`, `tab-files`, `tab-versions`, `tab-audit`, `tab-install`, `tab-quality`, `tab-evidence` and `tab-comments` mirrored in the `tab` query parameter; those who may manage evals also see `tab-evals`, and with orchestration on `tab-workflows` and `tab-routines`. Enabled server plugins may add their own tabs.
- Overview may also show `replaced-by` (the successor of a replaced artifact), `availability` (which teams get the artifact by default or as required) and `overlays` (your layers of edits that install and sync apply over the published files).
- Versions has `version-compare`: pick two versions to see added, removed and changed files (`compare-summary`) and the diff of each file. When the help assistant is available (or needs sign-in), the tab also has **Ask the assistant what is new in this artifact** (`artifact-ask-whats-new`), which opens a consultation about this artifact.
- Each version on Versions shows its release notes and where they came from: a person, the registry or the model. Those who may publish edit them with **Edit notes**, and the comparison lists the notes between the two versions.
- For an `mcp-server`, Overview adds the section `mcp-card`: package and version or remote address, variables marked secret or required, tools, whether the version matches the current MCP policy, and how many installs the inventory has seen (counts only).
- For an `a2a-agent`, Overview adds the section `a2a-card`: the addresses, the kinds of authorization (never a value), the skills, when the card was fetched and whether it matches the current A2A policy.
- Overview stacks its blocks at full width: the rendered main file, usage and quality metrics (with a **By agent** table `metrics-by-runtime` when sessions were imported, and a **By model** table `metrics-by-model` when they name models), then the metadata (description, tags, version, digest, author, provenance, changelog).
- Overview also has the Agents section `artifact-agents`: one row per runtime with Installs (yes, or the reason the type does not install there) and Listed by the author (yes, from a version, or a dash); the hint above the table says whether the author listed agents ([details](getting-started/agent-support)).
- The metadata panel, for those who may edit metadata, has an Agents field with the author's list in the form `claude-code>=2.1, codex` and a Reset agents button ([details](getting-started/metadata)).
- The Source panel `source-panel`, for an artifact that came from git: the repository and folder, the branch or tag, the last commit and check, the state and the edit rules. The owner, a maintainer or an admin also get Check now (`source-check`), the tracking switch (`source-enabled`) and the branch or tag field (`source-ref`) ([details](getting-started/tracked-sources)).
- Files shows the file tree and the selected file; markdown files open rendered with the frontmatter as a table, and the Rendered / Source switch shows the exact file ([details](actions/artifact/file-view-mode)).
- Evidence tab shows the selected version's evidence records with author and time, the usage panel with uses, helped, uses not assessed and Transfer Rate (plus usage by source), a usage report form for signed-in users, and `evidence-form` for those who may publish the version.
- Quality tab shows selected-version grade, score, advisory checks with help links, the security scan verdict and findings (`quality-security`), the context cost (`quality-context`: tokens every turn, when used, and other files on demand), metrics, optional hook table with risk highlights, and latest-version registry duplicates. The Evals tab adds the cost per solved task by runner (`eval-cost`).
- While the security verdict is `fail`, Quality lets a reviewer who did not publish the version mark the findings as false positives with a reason; the verdict stays `fail` ([details](actions/quality/security-clearance-form)).
- Install tab shows, for active artifacts, the install command for the agent picked in `install-runtime-select` and download counts; types that the Claude Code plugin marketplace carries (not settings profiles, MCP servers, rules or A2A agents) also get its commands and direct `.tar.gz`/`.zip` downloads; non-active artifacts show `install-not-active`.
- Versions entries may show `version-validate`, `version-validated-at`, and model compatibility chips.
- Audit entries include transition from/to statuses and reasons. The browser tab title is the artifact name followed by · SkillForge.

## Common tasks

1. Open from Catalog, Home, or Lifecycle, or navigate directly to a known type/name.
2. Confirm type, status, and description in the header and lifecycle panel.
3. As a reviewer, promote a candidate with `transition-active` and an optional reason. If you published the latest version yourself, the button is disabled with a hint (`self-promotion-hint`): another reviewer promotes it; an admin can, with a required reason.
4. On Versions, validate a semver with model compatibility tags when evals pass.
5. On Audit, verify transition and validate events including actors and reasons.
6. Open Install, pick your agent and copy its install command, or download archives; Overview shows `meta-downloads`.
7. Open Versions and use `version-compare` to see what changed between two versions; `version-select` switches the version shown on every tab.
8. Open Quality (`?tab=quality`) before promoting a candidate to review grade, checks, hook risks, and duplicates.
9. Open Evidence (`?tab=evidence`) to read gate, run, diff, review and eval links and the Transfer Rate, or to add evidence to your version.
10. Check the Agents section on Overview before you install into an agent the author did not list.

## Permissions

Readable under public read or signed-in viewer+. New versions require contributor+. Lifecycle transitions and version validation require reviewer or admin. Bearer tokens inherit the owner role for API access. Contributors see the lifecycle panel status without transition buttons. Usage reports require any signed-in user; evidence requires the owner, a maintainer, or reviewer+ as an audited override. The metadata panel, including the Agents field, is for the owner, a maintainer, or reviewer+. The Source panel is shown to signed-in users who can see the artifact; its controls are for the owner, a maintainer, or an admin.
