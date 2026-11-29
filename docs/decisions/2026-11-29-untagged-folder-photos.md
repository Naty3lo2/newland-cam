# Untagged photos use a Photos folder

Date: 2026-11-29

## Context

Newland's photos with no Before, Progress, or After tag were saved in a folder named Uncategorized, inside each job folder. That name reads like a leftover. Jobs already in Drive have that folder, and phones may still have photos queued with that tag. Nataly approved calling the folder Photos.

There is no new setting. The folder name is `defaultTag` in `src/config/brand.ts`, and the tag list in that file uses the same name. Another company changes those fields. If their `defaultTag` is still Uncategorized, nothing is renamed.

## Decision

For Newland, `defaultTag` is Photos. A photo with no tag, or an older queued photo tagged Uncategorized, is filed in Photos.

The first time the app uploads to a job, or lists that job's files, it looks at the folders directly inside the job. A name matches Uncategorized when it is the same word aside from capital letters and surrounding spaces. If that folder is there and a folder for the current default name is not, the app renames it in place. The photos stay in the folder. The rename uses the existing folder rename (`files.update` on the name).

If both folders are already there, the app leaves both. It does not merge them, move files, or trash either one. New untagged photos go to Photos.

If the rename fails, new untagged photos keep going into the existing Uncategorized folder, and Photos is not created.

The check runs again later, so a failed try can succeed next time, and a folder that is already renamed is left alone. A folder named Uncategorized that sits inside Before, Progress, After, or another folder is not renamed.

The delete safeguard is unchanged. `trashFile` still refuses folders, unstamped files, and failed reads, and it only moves a file to trash.

## Why

Photos is the folder people expect for pictures that were not tagged. Renaming the existing folder keeps those pictures together. Leaving both folders alone, when a job already has the two, avoids mixing two piles. A failed rename must not leave the pictures in Uncategorized and an empty Photos folder beside them.

## Cutover for the office bots

Ryan's Front Desk bot and Estimator bot read job folders. During cutover they should look for Photos first, and if that folder is missing, use Uncategorized. They should not assume the two folders were merged. If both are present, photos may be in either one.

Unverified: those bots are not in this repository.
