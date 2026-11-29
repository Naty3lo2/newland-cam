# One codebase, per-company config

Date: 2026-11-27

## Context

More than one contractor may use CUB³D Cam. Copying the repository for each of them would split bug fixes.

## Decision

Keep one codebase. A company is a configuration change, mainly `src/config/brand.ts`, plus that deploy's allowlist. Newland General Construction is the first company. Do not fork the repo per client.

## Why

Fixes should reach every company from the same code. Names, colors, and Drive folders are data, not a separate project.

The header logo and photo are company settings in `brand.ts`. See [2026-11-28](2026-11-28-configurable-brand-header.md). The Home Screen icon is `appIcon` in that same file. See [2026-11-28 company logo](2026-11-28-company-logo-app-icon.md). Note types are still the fixed list in `src/lib/jobName.ts`. See [ROADMAP.md](../ROADMAP.md).
