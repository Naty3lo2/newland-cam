# Stay in Testing and renew the token quietly

Date: 2026-11-28

## Context

The full Drive scope triggers a heavy Google review. The sign-in token from the implicit flow lasts about an hour, and there is no refresh token, because a refresh token would need a client secret.

## Decision

Leave the OAuth app in Testing. Do not start Google's verification yet. Renew the hourly token quietly instead of asking the person to tap reconnect every hour. Commit `76a7c85`.

## Why

Testing is the practical choice for a private contractor tool. Quiet renewal covers the hourly token on the desktop and on the iPhone Home Screen icon. Google's 7-day Testing grant is a separate step. When that grant ends, the person still has to sign in again.

Unverified: the Google console was not opened for this note. Confirm the app is still in Testing. See [GOOGLE_CLOUD.md](../GOOGLE_CLOUD.md).
