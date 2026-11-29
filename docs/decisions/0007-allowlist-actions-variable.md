# Allowlist comes from an Actions variable

Date: 2026-11-28

## Context

The in-app sign-in list was committed in `.env.production`. Those were real email addresses in a public repository.

## Decision

Keep the name `VITE_ALLOWED_EMAILS`. Remove the addresses from the repository. The deploy workflow sets that variable from the GitHub Actions repository variable of the same name. If the value is blank or has no `@`, the build fails and the site is not published. Commits `54f2b86` and `02d18dc`.

## Why

Real addresses should not be committed. An empty list would lock everyone out, so a missing variable must stop the publish. The list is still copied into the built website, because Vite bakes `VITE_` values into the browser bundle. Google's test-user list remains the real gate.

The old addresses are still in git history. See [SECURITY.md](../SECURITY.md).
