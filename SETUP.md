# Set up Newland Cam

The map of the project is in the [README](README.md). This page is the Google and iPhone setup. The picture of what is already configured is in [docs/GOOGLE_CLOUD.md](docs/GOOGLE_CLOUD.md).

This is the path from an empty Google Cloud project to a phone sending real jobsite photos into that company's Drive. Do the steps in order. The app will not pretend a photo was uploaded before this is done.

You need:

- Nataly's Google account. She owns the one Google Cloud project, the one OAuth client, and the hosting.
- The Google accounts that will sign in. Each person uses their own account. Their files stay in their own Drive.
- Ryan's iPhone, and yours, for the last check.

The live site is already on GitHub Pages. There is no client secret. Do not download one, and do not put one in `.env` or in the code.

## 1. Create the Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project. Name it **Newland Cam**.
3. Make sure that project is selected in the top bar.

## 2. Turn on the Drive API

1. Go to **APIs & Services → Library**.
2. Search for **Google Drive API**.
3. Open it and click **Enable**.

## 3. Configure the OAuth consent screen

This screen is the real lock on who can sign in. The email list inside the app is a second check. Google’s test-user list is the one a stranger cannot bypass by editing the JavaScript.

The current decision is to stay in **Testing**. The Internal steps below are only if the company is on Google Workspace and you choose that on purpose. Verify in the Google console which one is actually selected. See [docs/GOOGLE_CLOUD.md](docs/GOOGLE_CLOUD.md).

**If Newland uses Google Workspace**

1. **APIs & Services → OAuth consent screen**.
2. User type: **Internal**.
3. App name: **Newland Cam**.
4. Support email: yours.
5. Save.

Internal apps only work for people in that Workspace. They do not show the “unverified app” warning, and access does not expire every 7 days.

**If Ryan or Nataly uses a regular Gmail address**

1. User type: **External**.
2. App name: **Newland Cam**. Support email: yours.
3. Leave the app in **Testing**. Do not click Publish.
4. Add Ryan and Nataly as **Test users**, using the exact Gmail addresses they will use in the app.
5. While the app stays in Testing, only those test users can complete sign-in. Google will show a warning that the app is unverified. That is expected. The steps are below.
6. Testing grants expire after 7 days. Ryan will need to tap **Reconnect Google Drive** about once a week until you move to Workspace Internal or complete Google’s restricted-scope verification. Verification for the full Drive scope is a heavy review. For a private contractor tool, Testing or Workspace Internal is the practical choice.

## 4. Create the OAuth Web client ID

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type: **Web application**.
3. Name: **Newland Cam Web**.
4. **Authorized JavaScript origins** — one per line, no path:
   - `http://localhost:4731` for local testing
   - `https://naty3lo2.github.io` for the live site (no `/newland-cam` on an origin)
5. **Authorized redirect URIs** — the full address the browser returns to, including the trailing slash:
   - `http://localhost:4731/`
   - `https://naty3lo2.github.io/newland-cam/`
6. Create the client.
7. Copy the **Client ID**. It looks like `something.apps.googleusercontent.com`.
8. Ignore the client secret. This app never uses it. A secret in the frontend would be visible to anyone who can load the site.

The desktop browser uses Google Identity Services (a popup). The iPhone Home Screen app uses a full-page redirect, because iOS standalone mode blocks that popup. Both paths use the same client ID. That is why both the JavaScript origin and the redirect URI have to be listed.

## 5. Which Drive permission, and why

Newland Cam asks for two scopes:

- `https://www.googleapis.com/auth/drive`
- `https://www.googleapis.com/auth/userinfo.email`

`drive.file` is narrower, and it is the wrong scope for this job. It can only see files the app itself created, or files someone picked one at a time. It cannot look through an existing `Newland General Construction / Jobs / …` tree that Nataly or Ryan already made, so it would create a second copy of those folders.

`drive` is the narrowest scope that can both:

- list and match the folders that are already in Drive (case and dash differences do not create a duplicate)
- upload the original photo bytes into the matching `Before`, `Progress`, `After`, `Photos`, or `Jobsite Notes` folder

The app never changes sharing. It does not call the permissions API, and it does not create “anyone with the link” access. A new file stays as private as the folder it lands in. If that folder is already shared with the office, the new photo inherits that sharing. That is Drive’s normal behavior, not a public link.

The email scope is only used to read the signed-in address and compare it to the allowlist.

## 6. Set the environment variables

Copy `.env.example` to `.env.local` for local use:

```bash
cp .env.example .env.local
```

Fill in:

```bash
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_ALLOWED_EMAILS=ryan@example.com,nataly@example.com
```

Use the real addresses in `.env.local` only. Separate them with commas. Spaces around the commas are fine. The check ignores capitalization. A semicolon or a new line also separates addresses. Anything without an `@` is ignored.

`.env.local` stays on your computer. It is listed in `.gitignore`, so those addresses are not committed. `npm run dev` does not read `.env.production`, and it runs fine when no emails are set: the app stays in preview mode and keeps photos on the phone.

The live website does not read `.env.local`. Its allowlist is the GitHub Actions repository variable `VITE_ALLOWED_EMAILS`, described in the deploy section. The committed `.env.production` holds only the public client ID.

`VITE_DRIVE_ROOT_NAME` is optional. Leave it blank to use **Newland General Construction** from `src/config/brand.ts`.

These `VITE_` values are copied into the website at **build** time. Changing them on a server after the site is built does nothing until you build again. They are not secret server passwords. The client ID is meant to be public. The allowlist is a courtesy check; keep the OAuth app in Testing (or Internal) so Google enforces the same people.

If the client ID is missing, the app shows **Google Drive is not connected yet** and keeps photos on the phone. It will not mark them as sent.

If the client ID is set but `VITE_ALLOWED_EMAILS` is empty, nobody can connect. An empty list allows no one.

## 7. Try it on your computer

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:4731`.

1. The gold **Connect Google Drive** button appears once the client ID and at least one email are set.
2. Sign in as a test user.
3. If Google says the app isn’t verified: click **Advanced**, then **Go to Newland Cam (unsafe)**. That wording is Google’s, and it is normal in Testing.
4. If the consent screen lists Drive and email separately, leave **Drive** checked. Unchecking it blocks folder matching and uploads.
5. If the account is not on the allowlist, the app signs back out and does not upload anything.

Add a jobsite, pin it with **Pin where I’m standing**, take or dump a photo, and send it. In Drive you should see:

```text
Newland General Construction
  Jobs
    Your project name
      Before | Progress | After | Photos
      Jobsite Notes
```

The first upload creates any of those folders that are missing. It will not create a second folder when one already matches, including differences like `before` vs `Before`.

Photos is the folder for a picture that was not tagged Before, Progress, or After. The first time the app sends a file to a job, or opens that job's file list, it renames a folder directly inside the job named Uncategorized to Photos, when Photos is not already there. Capital letters and extra spaces do not matter. The photos stay in the folder. If the job already has both folders, both stay: nothing is merged or deleted. If the rename does not succeed, untagged photos keep going into Uncategorized and Photos is not created.

Ryan's Front Desk and Estimator bots read these job folders. They should look for Photos first, and if it is missing, use Uncategorized. They should not assume the two folders were merged. If both are present, photos may be in either one.

Confirm the file is not shared as “Anyone with the link”. The filename starts with the camera clock, then a short content hash, for example `20240615-083045_ab12cd34.jpg`. The description on the Drive file repeats the capture time, jobsite, tag, GPS source, and full SHA-256.

Dumping the same photo again to the same jobsite should land as **Already in this jobsite**, not a second file.

## 8. Deploy

The live site is GitHub Pages: https://naty3lo2.github.io/newland-cam/

`npm run build` reads the public client ID from the committed `.env.production` and writes `dist/` with every asset under `/newland-cam/`. It does not read an allowlist from that file.

The live allowlist is a GitHub Actions **repository variable** named `VITE_ALLOWED_EMAILS`. The deploy workflow passes that variable into the build. If the variable is missing, blank, or has no `@` in it, the build stops and the site is not published. That is on purpose: an empty list would lock everyone out.

Add the variable before the next deploy:

1. Open this repository on GitHub.
2. Click **Settings**.
3. In the left sidebar, click **Secrets and variables**, then **Actions**.
4. Open the **Variables** tab. Do not put this on the Secrets tab. The build reads it by name, and it is not a password.
5. Click **New repository variable**.
6. Name: `VITE_ALLOWED_EMAILS`
7. Value: the Google accounts that may use the app, on one line, separated by commas. Example: `ryan@example.com,nataly@example.com`. Spaces around the commas are fine. Capital letters are treated the same as lowercase.

Pushing `main` runs `.github/workflows/deploy.yml`, which publishes the built folder. In the GitHub repo, set **Settings → Pages → Source** to **GitHub Actions**.

On the OAuth client, add these two values and no others for the live site:

- Authorized JavaScript origin: `https://naty3lo2.github.io`
- Authorized redirect URI: `https://naty3lo2.github.io/newland-cam/`

The iPhone redirect flow sends that redirect URI exactly. The desktop popup is checked against the JavaScript origin, which has no path.

`npm run dev` still serves http://localhost:4731/ at the site root and does not load `.env.production`. Copy the public client ID into `.env.local`, and put `VITE_ALLOWED_EMAILS` there too, when you want to sign in on your computer. Opening 127.0.0.1 still sends Google back to `http://localhost:4731/`.

The preview site is not this deploy. It is a separate Cloudflare project and a separate Google project. See [Preview site](#preview-site).

Serve the site over HTTPS. The phone will not offer install, camera, or location on a plain `http://` address other than localhost.

## 9. Add it to the iPhone Home Screen

Do this in **Safari**, not Chrome, and do it on Ryan’s phone and on yours.

1. Open the live site.
2. Tap the **Share** button.
3. Tap **Add to Home Screen**.
4. Name it **Newland Cam**.
5. Tap Add.
6. Open the icon. It should be full screen, dark, with the camera, the gold **Take Photos** button, and **Upload Photos**.

The icon picture is the company logo on a charcoal square. iPhone remembers the old picture. After the icon changes, delete Newland Cam from the Home Screen (touch and hold the icon, then remove it). Then add the site again from Safari. Deleting that icon does not delete photos in Drive. Opening the old icon does not refresh the picture.

Sign in from that Home Screen icon, not only from the Safari tab. iOS keeps the Home Screen app’s storage separate from Safari, and the sign-in popup is blocked there, so the app redirects to Google and comes back. The redirect URI must match the live site exactly.

## 10. A real photo test with Ryan

1. On the iPhone: **Settings → Privacy & Security → Location Services → Camera → While Using the App**. If this is off, dumped photos will not contain a location and Ryan will have to pick the jobsite himself.
2. Also allow Location for Safari / the Home Screen app when it asks. That pin is only for photos he takes **right then**, and for suggesting a jobsite he has already pinned.
3. Pin the project while standing on the site (**Jobs → Edit → Pin where I’m standing**).
4. Take two photos with **Take Photos**. Tag one **Before**.
5. Put the phone in airplane mode and take one more. It should stay in **Uploads** as waiting, not as sent.
6. Turn the network back on. Reconnect if Google asks. The waiting photo should send.
7. From the camera roll, tap **Upload Photos** and select older pictures from more than one site if you have them. Each photo should suggest a jobsite from **its own** location. A photo with no location must say that where Ryan is standing was not used.
8. Add a voice note, or type one if the mic button is missing. It should show up as a text file in that jobsite’s **Jobsite Notes** folder.
9. Open the file in Drive and confirm it is still private.

## iPhone, EXIF, and Drive notes worth knowing

- **Original bytes.** The app uploads the file the phone handed it. It does not recompress the photo through a canvas.
- **Older photos.** Dump reads EXIF GPS and the camera clock with `exifr`. It does not assume the phone’s current location is where that photo was taken. If the photo has no GPS, Ryan picks the jobsite. The jobsite he already selected on the camera screen is offered as a starting point, and the screen says so.
- **iOS sometimes strips location** when a photo is edited or sent through another app. The camera roll file from the system picker usually still has it when Camera location is on.
- **HEIC.** The original HEIC file is what gets uploaded. A desktop browser may not show a preview. The file is still the original.
- **Capture time.** The filename and the Drive description use the camera clock. Drive’s own “created” time is when the upload finished. When the photo includes a timezone offset, the app also tries to set Drive’s modified time to the capture time. If Drive rejects that field, the upload is retried without it. The filename still has the clock time.
- **Duplicates.** The same bytes are not uploaded twice to the same jobsite. The check is a SHA-256 stored on the phone and in the file’s private Drive app properties, so a new phone signed into the same Drive still skips a photo that is already there. The same photo can be sent to two different jobsites on purpose.
- **Offline.** The queue is in IndexedDB. Closing the app or losing signal does not drop a photo that was already queued. Failed items stay in **Uploads** with a retry button. Drafts that were never sent stay there too.
- **Sign-in length.** The Google access token lasts about an hour. There is no refresh token, because a refresh token would require a client secret. About five minutes before it expires, the app tries to renew it quietly with the saved Google account. It waits if a recording or an unsaved note is open. If the quiet try fails, the person taps reconnect. Queued photos stay on the phone until that succeeds. In Testing mode, Google still asks for a fresh grant about once a week. That weekly step is separate from the hourly token.
- **Shared drives.** Listing and upload include shared-drive support. The signed-in account still needs permission to see the company folder and add files to it.
- **Two company folders.** If Drive has two folders with the same company name, the app uses the one that already contains `Jobs` and says so on the Jobs tab. It does not create a third.
- **Secure context.** Hashing and the camera need HTTPS or localhost. A random `http://192.168…` address will not do.

## Preview site

Use this when you want a phone build that is not the live site. Do these once. Later pull requests only run **Deploy preview**.

The preview is not a second GitHub Pages site. Those sites share `naty3lo2.github.io` with production, so they would share the phone's saved queue and the service worker. The preview host is Cloudflare Pages. The URL stays the same for every pull request, so Google's redirect does not change each time. Per-branch Pages aliases are not used for sign-in.

If the project name `cubd-cam-preview` is already taken, pick another lowercase name and use it everywhere this page says that name. The workflow reads `CLOUDFLARE_PROJECT_NAME`. It does not contain the name.

### 1. Test Google account

1. Open [https://accounts.google.com/signup](https://accounts.google.com/signup).
2. Create an account that is only for this preview. Do not use Ryan's account or the account that owns the real company Drive.
3. Keep the address out of the repository. It goes in a GitHub variable in step 4.

### 2. Cloudflare Pages

1. Sign up at [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Open **Workers & Pages**. The label may be **Compute** or **Workers & Pages**.
3. **Create** → **Pages** → **Direct Upload**. The last step may say **Upload assets** or **Direct Upload**.
4. Project name: `cubd-cam-preview`.
5. If Cloudflare asks for a first upload, any small file will do. The workflow replaces it.
6. Create an API token. **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**. The profile control is the person icon, sometimes labeled **My Profile** or **API Tokens**.
   - Permission: **Account** → **Cloudflare Pages** → **Edit**. Do not add other permissions.
   - Account resources: the account that owns this project.
   - Create the token and copy it once. It is the secret `CLOUDFLARE_API_TOKEN`. It does not go in the repo, in a log, or in the pull request.
7. Copy the **Account ID**. On the Workers & Pages overview it is on the right. The label is **Account ID**. It is the variable `CLOUDFLARE_ACCOUNT_ID`.

The site URL is `https://cubd-cam-preview.pages.dev/` after the first deploy. No path.

### 3. A new Google Cloud project

Do this in a new project. Do not edit the production project. The full click path is also in [docs/GOOGLE_CLOUD.md](docs/GOOGLE_CLOUD.md).

1. Open [https://console.cloud.google.com/projectcreate](https://console.cloud.google.com/projectcreate). Name it **CUB3D Cam Preview**.
2. Select that project in the top bar.
3. Open [https://console.cloud.google.com/apis/library/drive.googleapis.com](https://console.cloud.google.com/apis/library/drive.googleapis.com) and click **Enable**.
4. Set up the consent screen. Google may call this **Google Auth Platform** or **OAuth consent screen**.
   - Audience: [https://console.cloud.google.com/auth/audience](https://console.cloud.google.com/auth/audience). **External**. **Testing**. Do not publish.
   - App name **CUB³D Cam Preview**. Branding is [https://console.cloud.google.com/auth/branding](https://console.cloud.google.com/auth/branding). The field may be **App name**.
   - Scopes, on [https://console.cloud.google.com/auth/scopes](https://console.cloud.google.com/auth/scopes): `https://www.googleapis.com/auth/drive` and `https://www.googleapis.com/auth/userinfo.email`. Same as production. The labels may describe full Drive access and the account email.
   - Test users, on the Audience page: only the account from step 1.
5. Create a Web client at [https://console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials) → **Create credentials** → **OAuth client ID**. A newer list is [https://console.cloud.google.com/auth/clients](https://console.cloud.google.com/auth/clients).
   - Type: **Web application**. Name: **CUB³D Cam Preview**.
   - Authorized JavaScript origins: `https://cubd-cam-preview.pages.dev` (no slash).
   - Authorized redirect URIs: `https://cubd-cam-preview.pages.dev/` (with slash).
   - No client secret. Do not download one.
6. Copy the client id. It looks like `something.apps.googleusercontent.com`.

### 4. GitHub preview environment

Open [https://github.com/Naty3lo2/newland-cam/settings/environments](https://github.com/Naty3lo2/newland-cam/settings/environments).

1. **New environment**. Name: `preview`.
2. **Deployment branches**: only `main`. The label may be **Deployment branches and tags**.
3. **Required reviewers**: the owner.
4. **Add secret**: `CLOUDFLARE_API_TOKEN` = the token from step 2.
5. **Add variables** (not secrets):
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_PROJECT_NAME` = `cubd-cam-preview`, or the other name you had to use
   - `VITE_GOOGLE_CLIENT_ID` = the preview client id
   - `VITE_PREVIEW_ALLOWED_EMAILS` = the test account only

Optional variables, when a future company needs different names:

- `VITE_PREVIEW_APP_NAME` (default `CUB³D Cam Preview`)
- `VITE_PREVIEW_DRIVE_ROOT_NAME` (default `CUB³D Cam PREVIEW — TEST ONLY`)
- `VITE_PREVIEW_STORAGE_KEY` (default the brand storage key plus `-preview`)

### 5. Run it, then install it on the iPhone

1. GitHub → **Actions** → **Deploy preview** → **Run workflow**.
2. **Use workflow from**: `main`.
3. **ref**: a branch name, or a pull request number.
4. Approve when GitHub asks. It may ask for the build and again for the deploy.
5. Open `https://cubd-cam-preview.pages.dev/` in Safari on the iPhone.
6. **Share** → **Add to Home Screen**. The name should be **CUB³D Cam Preview**.
7. Open that icon. The top bar says **PREVIEW — TEST ONLY**.
8. Sign in as the test account. Google's unverified-app warning is expected while the preview project stays in Testing. Use **Advanced**, then continue.
9. The first photo creates `CUB³D Cam PREVIEW — TEST ONLY` in that test account's Drive. It does not create a folder in the real company Drive.

On Uploads, **Test tools** can seed a stuck test photo or make the next send fail. Set **Next send** back to **Normal** when you are done. Those tools are not in the live app.

### Another company

Repeat this section with that company's Cloudflare account, a new Google project, and their own variable values. Change `src/config/brand.ts` for their live app. Do not fork the repository. Do not put their email addresses in the repo.

## Rebrand for another CUB³D client

Edit `src/config/brand.ts` for the name, colors, header, Home Screen icon, Drive root folder, tag names, and GPS match distance. Put that company’s allowed accounts in the `VITE_ALLOWED_EMAILS` repository variable for their deploy. Do not commit their addresses.

The Home Screen icon is `appIcon` (a transparent logo) and `iconBackgroundColor` (the solid square behind it). Leave `appIcon` blank to keep the gold camera. Put the logo file in `public/brand/`, then rebuild the icons:

```bash
npm run icons
```

`python3 scripts/generate-assets.py` only rebuilds the photo fixtures used by tests. It does not draw the Home Screen icon.

Nataly keeps the one Google Cloud project, the one OAuth client, and the hosting. A new company does not get its own Google Cloud project or its own copy of this repository. People at that company sign in with their own Google accounts, and their photos stay in their own Drive. You keep the code.

## If something fails

| What you see | What to do |
| --- | --- |
| Google Drive is not connected yet | The build has no `VITE_GOOGLE_CLIENT_ID`. Set it and build again. |
| No Google accounts are allowed yet | `VITE_ALLOWED_EMAILS` was empty at build time. On the live site, set the GitHub Actions repository variable and deploy again. |
| This Google account is not on the list | The address is not in `VITE_ALLOWED_EMAILS`, or it is a different Google account than you think. |
| Access blocked / app not verified | The consent screen is in Testing and this person is not a test user, or they did not click Advanced → Go to Newland Cam. |
| `redirect_uri_mismatch` | The live address, including `https` and the trailing slash, is not in Authorized redirect URIs. |
| `origin_mismatch` | The site’s origin is not in Authorized JavaScript origins. |
| Google blocked Drive access | Drive API is not enabled, Drive was unchecked on the consent screen, or the account cannot write to that folder. |
| Popup closes immediately on the Home Screen | Use the icon again. The app should redirect instead of popping up. Confirm the redirect URI. |
| Dumped photos all say they have no location | iPhone Camera location is off, or the photos were exported without EXIF. Pick the jobsite. Do not expect the phone’s current pin to fill that in. |
| A second Jobs folder appeared | Two existing folders did not match after normalizing case and dashes. Rename one in Drive, then use **Sync from Drive** on the Jobs tab. |
