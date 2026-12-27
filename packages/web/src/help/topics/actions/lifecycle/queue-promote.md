---
title: Queue promote
summary: Promotes a candidate from the review queue to active through the transition dialog. Use it when the candidate is ready for normal use.
related: pages/lifecycle
---

## What it does

Promotes a candidate from the review queue to active via the shared transition dialog.

## When to use

Use when the candidate is ready for normal use.

## Requires

Reviewer or admin on the lifecycle review tab. A reviewer cannot promote a version they published themselves (`self_promotion_forbidden`); an admin can, with a reason. While the security scan is `fail` and no reviewer has cleared the findings, the promotion is refused (`security_not_cleared`).
