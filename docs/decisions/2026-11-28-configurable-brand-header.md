# Configurable brand header

Date: 2026-11-28

## Context

Camera, Jobs, and Uploads opened with a small text title. Newland's mark and a photo of framing belong in that spot, and the next company will need its own mark and photo. The approved header is a compact dark bar: the photo on the right, the logo and the name in front.

## Decision

The header is one layered component, `BrandHeader`, on Camera, Jobs, and Uploads.

The back layer is a background-only photo. It is cropped to the right edge and is not stretched. A vertical fade, plus a lighter fade from the left, covers that photo and runs into the app background color `--nc-bg`. That variable already comes from `colors.background` in `src/config/brand.ts`. `headerGradientStrength` sets `--nc-header-gradient`, so the fade can be turned up or down without editing the component.

The front layer is the logo and the words, at full opacity, with no filters. The name is `appName`, shown in lowercase. The subtitle sits under it, letter-spaced. Jobs, Uploads, and the other screen titles stay under the header.

A company sets `logo`, `appName`, `subtitle`, `headerImage`, `headerImageFallback`, `backgroundColor`, `accentPrimary`, `accentSecondary`, `headerGradientStrength`, and `headerHeight` in `src/config/brand.ts`. Files go in `public/brand/`. A missing photo is a plain plate. A missing logo is the name alone. The component fills those blanks. There is no second copy of the repo.

This is a visual change. It does not change photos, the queue, Google Drive, voice notes, jobsites, archive, hide, or the delete safeguard.

## Why

The company look should be data in `brand.ts`, same as the colors and the Drive folder names. Keeping the photo behind the type means the words stay readable when the picture changes. Nataly approved this header. Ryan may still want to look at it on a phone. It does not change how a jobsite works, so it does not need his sign-off before merge.
