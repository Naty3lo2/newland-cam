# One codebase, per-company config

Date: 2026-11-27

## Context

More than one contractor may use CUB³D Cam. Copying the repository for each of them would split bug fixes.

## Decision

Keep one codebase. A company is a configuration change, mainly `src/config/brand.ts`, plus that deploy's allowlist. Newland General Construction is the first company. Do not fork the repo per client.

## Why

Fixes should reach every company from the same code. Names, colors, and Drive folders are data, not a separate project.

`brand.ts` does not yet cover a logo or per-client note types. Those are planned. See [ROADMAP.md](../ROADMAP.md).
