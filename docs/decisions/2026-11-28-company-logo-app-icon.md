# Company logo on the Home Screen icon

Date: 2026-11-28

## Context

The Home Screen icon was a gold camera drawn from the brand colors. Newland's transparent logo is already the mark in the header. Nataly picked concept 1 for the icon: that same logo, centered on a flat charcoal square. The file is not pre-rounded. The phone adds its own mask. Another company needs its own mark, or the camera if it has no logo.

## Decision

`appIcon` and `iconBackgroundColor` in `src/config/brand.ts` choose the icon. Newland's `appIcon` is `public/brand/newland/logo.png`. The background is `#11161c`.

`npm run icons` runs `scripts/make-icons.mjs`. It trims the logo to its visible pixels, scales that box to 560px on the 1024 icon (about 55% of the width), and centers it. The maskable icon uses about 45% so the mark stays in the safe zone. Resampling is Lanczos. The logo's colors and shape stay as they are. The square is full bleed: no gradient, shadow, gloss, or rounded corners.

The script writes the 1024 master, the 512 and 192 manifest icons, the maskable 512, the 180px Apple touch icon, and the favicons. A blank `appIcon` draws the gold camera instead, on `colors.background`.

The service worker cache name is `newland-cam-icons-2`, so an updated phone drops the old precache. iPhones still remember the Home Screen picture on their own. Delete the app from the Home Screen and add it again from Safari.

## Why

The icon should be the company, and the next company should change a setting, not a drawing. Concept 1 is the one Nataly picked. Drawing the rounded corners into the file would round them twice on the phone. This does not change photos, the queue, Google Drive, voice notes, jobsites, archive, hide, or the delete safeguard.
