# Required job type in the folder name

Date: 2026-11-28

## Context

Jobs were hard to tell apart when the folder was only a client and a street.

## Decision

A job folder name includes the month, the client, the street, and a type. The type is required. The shape is `2026-11 Example Client - 100 Main St - Kitchen`. Types today are Bathroom, Kitchen, Addition, ADU, and Remodel, in `src/lib/jobName.ts`. Commit `b1b68ee`.

The app also checks Drive for a similar name before saving, and notes stay inside that job.

## Why

The type is part of how the office finds the job. Making it optional produced names the field and the office could not match later.
