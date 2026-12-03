---
title: Publish fields
summary: The Publish form fields for type, name, description, version, release notes, model compatibility, and provenance. Fill them to set the artifact's identity and metadata before you submit.
related: pages/publish, getting-started/provenance
---

## What it does

Form fields for type, name, description, optional version, release notes, model compatibility, and provenance source/ref (human|reckon|agentspace|dreamteam|import|agent|harvest). For the next version of an existing artifact, release notes are required (10–2000 characters) unless the model task is on; then you may leave the field empty and the model will describe the changes. When the dry run says the model writes notes, a Suggest button asks for a 1–5 line draft from the difference with the previous version; you edit it before publishing. The package content goes to the model provider. The dry run tells whether notes are needed.

## When to use

Use to set identity and metadata before submit; leave version blank for autoversion 0.1.0 then patch+1.

## Requires

Requires sign-in with contributor+ to publish.
