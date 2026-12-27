---
title: Artifact rating and likes
summary: How the score on an artifact page is counted from five parts, when it appears, and what a like is.
section: evidence
learn:
  - What the five parts of the rating are and how much each weighs
  - Why a page says Not enough data
  - Who can like an artifact and who sees it
related: pages/artifact, pages/catalog, getting-started/evidence-and-usage, getting-started/session-metrics, getting-started/quality
---

The rating is a number from 0 to 100 on the artifact page. Catalog cards show it with a star, and the catalog can sort by it.

## When it appears

The rating appears when at least 3 different people have used or liked the artifact. Until then the page says "Not enough data" and how many people there are. A person used the artifact if they sent session facts or usage reports in the last 90 days; reports with the basis `assigned` do not count.

## Five parts

| Part | Weight | What it measures |
|---|---|---|
| Usage | 30% | People who used it in the last 90 days. The first people add the most; 20 people give the full part. |
| Checks | 20% | The share of session facts whose check passed, among those that passed or failed. |
| Transfer | 15% | Transfer Rate: how often it helped, over uses with an assessed benefit. Uses reported with `helped: null` are left out. |
| Likes | 20% | A like of a person who used the artifact counts as 1, any other like as 0.5. Ten counted likes give two thirds of the part; no likes give 0. |
| Quality | 15% | The quality score of the latest version. |

The rating is the weighted mean of the parts that have data. A part without data (no checks, no assessed uses, no quality report) is left out, and the other weights are scaled up. The page shows every part with its weight.

## Likes

A signed-in person who can see the artifact presses **Like** on its page and presses it again to take the like back. The owner sees the count without the button (`cannot_like_own`), and an anonymous visitor sees the count and a sign-in link. Nobody sees who liked.

> [!NOTE]
> The rating is a signal, not proof of quality. Read it together with evidence and reviews.
