# Google Cloud

Nataly owns one Google Cloud project, one OAuth client, and the hosting. A new contractor does not get their own Google Cloud project. They sign in with their own Google account, and their files stay in their own Drive.

The steps to recreate the setup are in [SETUP.md](../SETUP.md). This page says what that setup is supposed to be. Where this page and the Google console might disagree, **verify in console**.

## What is configured

The consent screen is an external app left in **Testing**. Do not click Publish. In Testing, only the accounts on Google's test-user list can finish sign-in. Google shows an "unverified app" warning. That is expected.

Verify in console: that the app is still in Testing, and that it was not switched to Internal or published. [SETUP.md](../SETUP.md) also describes an Internal Workspace app as an alternate. The current decision is Testing. See [decisions/0003-testing-mode-and-quiet-renewal.md](decisions/0003-testing-mode-and-quiet-renewal.md).

The test-user list is the real gate. The in-app allowlist is a second check. Verify in console which Google accounts are test users. Do not copy those addresses into the repository.

Testing grants expire after about 7 days. The person signs in again when Google asks. The hourly token is a separate clock. The app renews that one quietly. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Drive scope

The app asks for two scopes, set in `src/config/brand.ts`:

- `https://www.googleapis.com/auth/drive`
- `https://www.googleapis.com/auth/userinfo.email`

The full Drive scope is what lets the app see the Jobs tree that already exists and upload into it. The narrower `drive.file` scope can only see files this app created, or files someone picks one by one. It would miss an existing Jobs tree and create a second copy.

The email scope is only used to read the signed-in address and compare it to the allowlist.

The app does not change sharing and does not create "anyone with the link" access.

Verify in console that the consent screen still asks for the full Drive scope and the email scope.

## Client ID and allowlist

The OAuth client is a web client. The client ID is public. It lives in `.env.production` as `VITE_GOOGLE_CLIENT_ID`. Do not paste that value into docs, issues, or chat. There is no client secret. Do not create one.

The sign-in allowlist is not in the repository. The deploy build reads the GitHub Actions repository variable `VITE_ALLOWED_EMAILS`. The value is a comma-separated list, for example `ryan@example.com,nataly@example.com`. Spaces around the commas are fine. Capitalization does not matter. A semicolon or a new line also separates addresses. If the variable is blank or has no `@`, the deploy build stops so an empty list cannot ship.

Local development reads `.env.local`, which is gitignored. `npm run dev` does not read `.env.production`.

## Addresses on the OAuth client

These are the values in the code and in [SETUP.md](../SETUP.md). Verify in console that the OAuth client matches them.

- JavaScript origin: `https://naty3lo2.github.io`
- Redirect URI: `https://naty3lo2.github.io/newland-cam/`
- Local origin: `http://localhost:4731`
- Local redirect: `http://localhost:4731/`

The iPhone Home Screen flow uses the redirect URI exactly. The desktop popup is checked against the JavaScript origin.

## Preview project

The preview is a **different Google Cloud project**. Do not add a second client to the production project. The production project, its client, its scopes, and its test users stay as they are.

Create the project at [https://console.cloud.google.com/projectcreate](https://console.cloud.google.com/projectcreate). Suggested name: **CUB3D Cam Preview**. After it exists, the top bar must show that project. If it still shows the production project, stop.

In that new project:

1. Enable the Google Drive API. Open [https://console.cloud.google.com/apis/library/drive.googleapis.com](https://console.cloud.google.com/apis/library/drive.googleapis.com) and click **Enable**. The button may already say **Manage** if it is on. Confirm the project in the top bar first.
2. Configure sign-in. Google has renamed this area. You may see **Google Auth Platform** or **OAuth consent screen**. The older address is [https://console.cloud.google.com/apis/credentials/consent](https://console.cloud.google.com/apis/credentials/consent). The newer overview is [https://console.cloud.google.com/auth/overview](https://console.cloud.google.com/auth/overview).
   - Audience: [https://console.cloud.google.com/auth/audience](https://console.cloud.google.com/auth/audience). User type **External**. Publishing status **Testing**. Do not click **Publish**. The control may be labeled **Publish app** or **Make external app public**.
   - App name: **CUB³D Cam Preview**. That field is under Branding, [https://console.cloud.google.com/auth/branding](https://console.cloud.google.com/auth/branding), or on the consent screen. The label may be **App name** or **Application name**.
   - Support email: the owner's address. Do not copy it into the repo.
   - Scopes: the same two as production, on [https://console.cloud.google.com/auth/scopes](https://console.cloud.google.com/auth/scopes) or **Data access**. Add `https://www.googleapis.com/auth/drive` and `https://www.googleapis.com/auth/userinfo.email`. The Drive row may be labeled as seeing, editing, and deleting all Drive files. The email row may be labeled as seeing the account's email address. Do not add a broader scope, and do not switch to `drive.file`.
   - Test users: [https://console.cloud.google.com/auth/audience](https://console.cloud.google.com/auth/audience), section **Test users**. Add **only** the dedicated CUB³D test account. Do not add the accounts that use the live app.
3. Create the Web client. [https://console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials) → **Create credentials** → **OAuth client ID**. The newer list is [https://console.cloud.google.com/auth/clients](https://console.cloud.google.com/auth/clients).
   - Application type: **Web application**.
   - Name: **CUB³D Cam Preview**. The field may be labeled **Name**.
   - Authorized JavaScript origins: `https://cubd-cam-preview.pages.dev` with no slash and no path. If the Pages project name is not `cubd-cam-preview`, use `https://<that-name>.pages.dev` instead.
   - Authorized redirect URIs: `https://cubd-cam-preview.pages.dev/` with the trailing slash. Same rule if the project name differs.
   - Do not add the production origin or the production redirect to this client. Do not add this origin to the production client.
   - There is no client secret. If Google shows one, do not download it and do not put it in the repo.
4. Copy the client id into the GitHub preview environment variable `VITE_GOOGLE_CLIENT_ID`. It does not go in `.env.production`.

The preview Drive folder is created in the **test account's** Drive the first time that account sends a photo. The default name is `CUB³D Cam PREVIEW — TEST ONLY`. It is not created in the production company Drive.

Verify in the preview project's console: Testing, one test user, the one origin, the one redirect, and the same two scopes. Verify the production project was not edited.

## Path to a public sale

Selling this to many contractors will need two changes at Google:

1. Move from the full Drive scope to `drive.file`, or another scope Google will approve.
2. Complete Google's OAuth verification so the app can leave Testing.

`drive.file` cannot see an existing Jobs tree. That is why Newland stays on the full Drive scope for now. A public app needs a design that does not depend on browsing the whole Drive. That work is not started. See [ROADMAP.md](ROADMAP.md).
