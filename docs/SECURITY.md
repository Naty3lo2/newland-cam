# Security

The repository is public. Anything committed here can be read by anyone. Treat the docs, issues, and pull requests the same way.

## What never goes in the repo

Do not commit passwords, client secrets, API keys, or customer data. That includes real email addresses, job names, street addresses, photos, and notes from a real job.

Use `person@example.com` when an example address is needed.

The Google client ID in `.env.production` is public by design. A client secret is not. Do not download one.

Sign-in addresses for the live site belong in the GitHub Actions variable `VITE_ALLOWED_EMAILS`. The preview allowlist belongs in the **preview environment** variable `VITE_PREVIEW_ALLOWED_EMAILS`, not in the repository variable and not in a commit. Google's test-user list belongs in the Google console. Local tries belong in `.env.local`, which git ignores.

The Cloudflare API token belongs in the preview environment secret `CLOUDFLARE_API_TOKEN`. It is not a variable, not a log line, and not a pull request. The preview and CI workflows are checked so they do not echo secrets and cannot publish GitHub Pages.

## Preview is a different site

The live app and the preview must not share data. The layers are:

1. A different origin. The live site is `naty3lo2.github.io`. The preview is a `pages.dev` host. `localStorage`, IndexedDB, and the service worker do not cross that line. A second GitHub Pages site would not do this, because every Pages site on the account shares one origin.
2. A different storage key and database name, a different manifest id, and a different service-worker cache name, even on that other origin.
3. A different Drive folder name. If the preview folder name matches the production folder, the preview build refuses Drive.
4. A different Google Cloud project, a different OAuth client, and one test user who is not on the production client. The production project is not given the preview redirect.
5. A preview allowlist that should contain only that test account. An empty preview allowlist refuses Drive.
6. A bar that says `PREVIEW — TEST ONLY`, and an app name that says Preview, so a phone is not mistaken for the live app.
7. Test tools that simulate a bad send exist only in the preview build. The production bundle is scanned for a marker string and the build fails if it is there.

The honest limit: the app still asks for the full Drive scope. That scope can see the Drive of whoever signs in. The code cannot stop a person from typing the real company account into the preview if Google would allow it. Isolation depends on the preview Google project staying in Testing, on that project's test users being only the dedicated test account, and on the preview allowlist being only that same account. Do not add the real company accounts to the preview client or the preview allowlist. Do not sign the preview in with the account that holds the real jobs.

## Old addresses are still in history

Real email addresses used to be committed in `.env.production`. They were removed from the current file. They are still in older commits, including `687312e`.

Cleaning history deletes those copies. That rewrite needs Nataly's approval. It is a separate task. Do it before an outside collaborator is invited, and before the repository is made private. A private repository does not erase the public history that already exists.

## GitHub access

Each person gets their own GitHub account and their own access to this repository. Do not share a login, a password, or a personal access token.

Nataly is the one who merges to `main`. Merging publishes the site. Nobody else pushes to `main`.

## Place names from a map pin

When someone taps **Pin where I'm standing**, the app may ask BigDataCloud for a city and region. The code sends the latitude and longitude, rounded to three decimal places (about 100 meters), to `https://api.bigdatacloud.net/data/reverse-geocode-client`. No API key is in the repository.

The answer is kept in memory for that visit. If the address line was empty, the place name can be filled in, and that text can then be saved with the job. The coordinates are not sent to a CUB³D server. There isn't one.

Unverified: what BigDataCloud stores on their side is not written in this repository. Read their privacy policy before relying on it.
