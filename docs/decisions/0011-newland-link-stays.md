# The Newland link stays

Date: 2026-11-28

## Context

Newland's phones open https://naty3lo2.github.io/newland-cam/. That address is also the OAuth redirect in `src/lib/oauth.ts`. CUB³D Cam may get its own domain later.

## Decision

Keep the Newland link. Do not retarget the live site or the OAuth redirect as part of the rename. A CUB³D domain is later work, with its own Google client settings.

## Why

Changing the address breaks the Home Screen icon's sign-in until the OAuth client is updated to match. Newland is in field testing. The link they already use should keep working.

Unverified: the future domain name is not chosen in this repository.
