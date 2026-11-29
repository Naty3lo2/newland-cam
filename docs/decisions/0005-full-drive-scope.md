# Full Drive scope for the existing Jobs tree

Date: 2026-11-27

## Context

Newland already has a Jobs tree in Google Drive. The app has to find those folders and upload into them.

## Decision

Ask for `https://www.googleapis.com/auth/drive`, plus the email scope. The scopes live in `src/config/brand.ts`. Do not switch this deployment to `drive.file`.

## Why

`drive.file` only sees files this app created, or files the user picks one by one. It cannot walk an existing Jobs tree, so it would create duplicate folders. The full Drive scope is the narrowest scope that can both match existing folders and upload.

A future public sale may have to use `drive.file` and pass Google's verification. That is a different product shape. It is not this decision.
