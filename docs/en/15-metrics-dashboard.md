# Metrics dashboard

The metrics dashboard shows, across the whole registry, how artifacts are used and whether they help: sessions,
verification pass rate, transfer rate, ablation uplift and a token estimate. The numbers come from three sources:
session facts uploaded by the CLI ([Session metrics](16-session-metrics.md)), usage reports, and ablation evidence
([Skill evals](17-skill-evals.md)). This page defines each metric and describes the `/metrics` page, the artifact
card panel, the API, the export, the report for management, how to report usage, and likes and the artifact rating.

## Definitions

| Metric | Meaning | Source |
|---|---|---|
| Transfer Rate | helped / assessed uses across all versions; empty when no use was assessed | usage reports |
| Ablation Score | `uplift` of the latest ablation evidence; empty when there is none | ablation evidence |
| Skill Age | days since the artifact was created | registry timestamps |
| Verification Pass Rate | pass / (pass + fail) over session facts; empty when there are none | session facts |
| Token Cost | `ceil(sum(size) / 4)` over the text files of the latest non-purged version | version file sizes |
| Token Efficiency | `round(transfer_rate / (token_cost / 1000), 3)`; empty when the rate or the cost is missing or zero | derived, an **estimate** |

Token Cost and Token Efficiency are labelled as estimates (`token_cost_estimated: true`). They are computed from
file sizes, not from measured model spend.

### Token estimate

1. Take the files of the latest non-purged version with the extensions `.md`, `.txt`, `.json`, `.yaml`, `.yml`,
   `.toml`.
2. `token_cost = ceil(sum(sizes) / 4)`.
3. `token_efficiency = round(transfer_rate / (token_cost / 1000), 3)` when `transfer_rate` is known and
   `token_cost > 0`.

The Quality tab shows a finer context cost (what loads on every turn, when the artifact is used, and on demand);
see [Quality and security](09-quality-and-security.md).

## The `/metrics` page

**Metrics** in the navigation opens the board: totals for the filtered set (artifacts, sessions, transfer,
ablation), filters by search text, type, status and team, sortable columns, pagination, and **CSV** / **JSON**
export buttons for signed-in users. The artifact page has a metrics panel with the same per-artifact numbers, so the
card and the board always agree; the panel also splits session usage by agent (the board does not). Reviewers and admins
also see **Agents and models in evals** at the bottom of the board (`GET /api/v1/evals/summary`): one row per eval runtime
from the latest ablation run of each skill, with the share solved with and without the skill, the uplift and the cost per
solved task. In-app help: `pages/metrics` and `getting-started/reading-metrics`.

## Who sees what

| Surface | Who |
|---|---|
| Board | anyone allowed to read the catalog; team artifacts only for team members, owners, co-authors, reviewers and admins |
| Export | signed-in users only |
| Card metrics | same as reading the artifact |

Purged artifacts never appear; retired artifacts are hidden unless you filter for them.

## Board API

```
GET /api/v1/metrics/overview?type&status&team&q&sort&order&limit&offset
```

- `sort`: `name`, `status`, `skill_age_days`, `sessions_count`, `verification_pass_rate`, `transfer_rate`,
  `ablation_score`, `token_efficiency` or `last_used_at` (default `transfer_rate`).
- `order`: `asc` or `desc` (default `desc`; empty values always last).
- `limit` 1–200 (default 50), `offset` ≥ 0, `q` up to 64 characters.
- Response: `{ totals, items, next_offset }`. `totals` covers the whole filtered visible set, not just the page.

`GET /api/v1/artifacts/:type/:name/metrics` returns the same per-artifact fields (`uses`, `helped`,
`transfer_rate`, `ablation_score`, `token_cost`, `token_efficiency`, `token_cost_estimated`) plus the session
metrics.

`unassessed_uses`, in the totals, in every row and as the last column of the export, is the part of `uses` whose benefit
was not measured (`helped: null` in the report). Transfer Rate and Token Efficiency leave it out.

A bad `sort` answers `400 sort_invalid`; any other bad parameter answers `400 query_invalid`.

## Reporting usage

A usage report says how many times an artifact was applied and how many times it helped. It feeds the uses, the helped
count and Transfer Rate. Send it from the **Evidence** tab of the artifact page, with the CLI, through the API or with
the MCP tool `record_usage` ([MCP](13-mcp.md)):

```bash
skillforge report-usage skill/pdf-tools --uses 10 --helped 7 --report-id run-42
skillforge report-usage skill/pdf-tools --uses 3 --not-assessed
curl -X POST "$SKILLFORGE_URL/api/v1/artifacts/skill/pdf-tools/usage" \
  -H "Authorization: Bearer $SKILLFORGE_TOKEN" -H "Content-Type: application/json" \
  -d '{"uses": 3, "helped": null, "report_id": "run-43"}'
```

- `uses` is a whole number from 0 to 100000. `helped` is required: a whole number from 0 to `uses`, or `null`.
- `helped: 0` says that the artifact did not help. `helped: null` (`--not-assessed` in the CLI, **Benefit not assessed**
  in the form) says that it was applied but the benefit was not measured: the use counts, and Transfer Rate does not
  change.
- `version` is the latest one by default. `source` (up to 64 characters) names where the report comes from.
- `report_id` (up to 128 characters) makes a repeat safe: a second report with the same id is not counted, and the
  answer is `200` with the first report. A new report answers `201`.
- `basis` is `loaded` when the artifact was really applied or `assigned` when it was only given to a role. Assigned
  reports are shown apart and do not change the uses or Transfer Rate.
- One person can send up to 200 reports per artifact a day (UTC); then the answer is `429 rate_limited`.

The answer holds `version`, `use_count`, `help_count`, `transfer_rate`, `unassessed_count` and `report`, the report as
stored. A bad field answers `400 usage_invalid` with a `message` that names the rules. A server older than 0.9.3 refuses
`helped: null` and records nothing.

## Export

```
GET /api/v1/metrics/export?format=csv|json
```

Takes the same filters and sort as the board, without pagination, up to 5000 rows. Another `format` answers
`400 format_invalid`.

- Signed-in users only: anonymous requests get `401`, MCP tokens get `403 mcp_token_forbidden`.
- JSON: `{ generated_at, truncated, columns, items }`.
- CSV: UTF-8 without BOM, CRLF line ends, a fixed column order, strings quoted with doubled quotes; `X-Truncated:
  true` when rows were cut off.
- **Spreadsheet safety:** a text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
  leading `'`, so a spreadsheet does not run it as a formula. Numbers (including a negative ablation score) are left
  as they are; empty values stay empty.
- The response is a download (`Content-Disposition: attachment; filename="skillforge-metrics-<date>.csv"` or
  `.json`) and is never cached (`Cache-Control: no-store`).

## CLI

```bash
skillforge metrics [--type <type>] [--status <status>] [--team <name>] [--q <text>] \
  [--sort <field>] [--order asc|desc] [--limit <n>] [--offset <n>] [--json | --csv]
```

Without a flag it prints a table; `--json` prints the overview, `--csv` downloads the export (sign-in required).

## Report for management

`/admin/report` (admins only) answers a manager's questions from session usage facts:

- sessions, people and active artifacts over 7, 30, 90 or 365 days, compared with the previous period of the same
  length;
- sessions by week;
- a table by consuming team, with a context token estimate;
- a table by artifact;
- `active`, `aging` and `zombie` artifacts nobody used in the period.

The same data as JSON: `GET /api/v1/admin/report?days=30` (`days` 1–365, 30 by default). The context estimate is sessions ×
(the every-turn cost + the when-used cost) from the Quality tab's context cost, so real use can be higher. In-app
help: `pages/admin-report`.

## Likes and the artifact rating

### Likes

A signed-in person who can see an artifact and does not own it can like it with **Like** on the artifact card, and
take the like back by pressing it again. The owner sees the count without the button; an anonymous visitor sees the
count and a sign-in link. The count is public; the registry never shows who liked an artifact.

```bash
curl -X PUT    "$SKILLFORGE_URL/api/v1/artifacts/skill/release-notes/like" -H "Authorization: Bearer $SKILLFORGE_TOKEN"
curl -X DELETE "$SKILLFORGE_URL/api/v1/artifacts/skill/release-notes/like" -H "Authorization: Bearer $SKILLFORGE_TOKEN"
```

Both answer `200 { likes_count, liked_by_me }`, and repeating either changes nothing. Without sign-in the answer is
`401`, for your own artifact `403 cannot_like_own`, for an MCP token `403`, and for an artifact you cannot see `404`.
The artifact card returns `likes_count` and `liked_by_me`; a catalog item returns `likes_count`.

### The rating

The rating is a score from 0 to 100 made of five parts. Each part is a value from 0 to 1:

| Part | Weight | Value | Without data |
|---|---|---|---|
| Usage | 0.30 | `min(1, log2(1 + people) / log2(21))`, where people are those with session facts or usage reports in the last 90 days (assigned installs do not count); 20 people give 1 | 0 |
| Checks | 0.20 | `pass / (pass + fail)` over session facts | left out |
| Transfer | 0.15 | the Transfer Rate | left out |
| Likes | 0.20 | `w / (w + 5)`, where `w` = likes of people who used the artifact + 0.5 × other likes | 0 |
| Quality | 0.15 | the quality score of the latest version / 100 | left out |

`score = round(100 × Σ(weight × value) / Σ(weight))` over the parts that have a value, so a part without data does
not pull the score down; the other weights are scaled up instead.

The score is shown only when at least **three different people** have used or liked the artifact. Below that the
card says **Not enough data** and how many people there are now, but still shows the parts, so the author can see
what is missing. A like updates the rating of its artifact at once; everything else is recomputed when the server
starts and then every hour.

On the artifact card the **Rating** block shows the score, the five parts with their value and weight, and a short
note on how the score is computed. Values are written as numbers, never only as colour. In the catalog an artifact
with a rating shows `★ <score>` and its likes count, and **Sort → Rating** (`sort=rating`) puts the highest scores
first and the artifacts without a rating after them.

From the API, the artifact card carries `rating { score, enough, people, components, computed_at }`, where each of
`components.usage`, `checks`, `transfer`, `likes` and `quality` is `{ value, weight }`, and a catalog item carries
`rating_score` when the rating is shown:

```bash
curl "$SKILLFORGE_URL/api/v1/artifacts?sort=rating" -H "Authorization: Bearer $SKILLFORGE_TOKEN"
```

The rating helps you choose between artifacts; it does not move them through the lifecycle. Automatic aging and
zombie moves follow their own rules ([Lifecycle by data](08-lifecycle-by-data.md)).

## See also

- [Session metrics](16-session-metrics.md)
- [Skill evals](17-skill-evals.md)
- [Lifecycle by data](08-lifecycle-by-data.md) — the same signals drive automatic aging and zombie moves
- [Quality and security](09-quality-and-security.md)
- [Admin handbook](handbook/admin.md)
