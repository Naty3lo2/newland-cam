# Pull requests only

Date: 2026-11-28

## Context

Pushing to `main` runs the deploy workflow and replaces the live site.

## Decision

Changes land through a pull request. Nataly approves by merging. Ryan signs off first when the change is about jobsites. Nobody pushes to `main`.

## Why

A direct push publishes unreviewed work. A pull request is the review, and it is also the moment the docs and tests are checked.

Unverified: this note could not read GitHub's branch-protection settings (the API returned 403). The date is the day this rule was adopted. The protection rule itself is not stored in the repository. Confirm in the repo settings that `main` requires a pull request.
