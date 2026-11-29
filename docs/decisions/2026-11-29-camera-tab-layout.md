# Camera tab layout

Date: 2026-11-29

## Context

The Camera tab opened with Take Photos and Dump Photos, then the Before / Progress / After tags, then the voice note. A Drive warning sat at the top of Camera, Jobs, and Uploads. Nataly approved a reference screen: the jobsite, the photo category, Take Photos, Upload Photos, a voice-note row, and a quiet "Connected to Google Drive" line.

## Decision

The Camera tab follows that order. The camera-roll button says Upload Photos. It still opens the same multi-select, and the review sheet is unchanged. The tags stay optional. A photo with no tag still saves to `brand.defaultTag`. For Newland that folder is Photos. See [Untagged photos use a Photos folder](2026-11-29-untagged-folder-photos.md).

Signed in, Camera shows "Connected to Google Drive". Every other connection state still shows the existing warning card, with its title, its explanation, and Connect or Reconnect when that state has a button. On Camera that card sits at the bottom. Jobs and Uploads keep it at the top.

Colors, the logo, and the tag names still come from `src/config/brand.ts`. The header and the tabs are unchanged. Capture, the queue, voice recording, job picking, and Drive are unchanged. The delete safeguard is unchanged.

## Why

The approved screen puts the jobsite and the category above the shutter, and it makes Upload Photos a secondary button so it is not mistaken for the Uploads tab. The quiet line fills the spot when Drive is fine. The full warning stays when it is not. Ryan reviews this before merge because it is the jobsite screen he uses in the field.
