# Delete safeguard

Date: 2026-11-28

## Context

The field user can remove a file the app uploaded. The company Drive also holds folders and files the app did not create. A mistake there cannot be undone if the file is permanently deleted.

## Decision

Uploads stamp private Drive `appProperties` with `createdBy` set to `newland-cam`. `trashFile` moves a file to trash only after a fresh read shows that stamp. It refuses folders, files without the stamp, and a failed read. It never permanently deletes. Commit `e43cf1c`.

**NEVER LOOSEN** this rule.

## Why

The stamp is private to this OAuth client, so a filename is not proof. Reading again at delete time means a stale screen cannot trash the wrong item. Trash can be restored from Drive. A permanent delete cannot.
