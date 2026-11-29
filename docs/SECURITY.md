# Security

The repository is public. Anything committed here can be read by anyone. Treat the docs, issues, and pull requests the same way.

## What never goes in the repo

Do not commit passwords, client secrets, API keys, or customer data. That includes real email addresses, job names, street addresses, photos, and notes from a real job.

Use `person@example.com` when an example address is needed.

The Google client ID in `.env.production` is public by design. A client secret is not. Do not download one.

Sign-in addresses for the live site belong in the GitHub Actions variable `VITE_ALLOWED_EMAILS`. Google's test-user list belongs in the Google console. Local tries belong in `.env.local`, which git ignores.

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
