# GitHub Pages web app

Date: 2026-11-27

## Context

Ryan's work starts on an iPhone. Photos and notes need to land in the company Google Drive. The app has no server of its own.

## Decision

Ship a progressive web app and publish it with GitHub Pages at https://naty3lo2.github.io/newland-cam/. The iPhone install is Add to Home Screen in Safari. Commit `687312e`. Local development stays at http://127.0.0.1:4731/.

## Why

A Home Screen icon is enough for the first company. The site updates when `main` changes. An App Store app can wait.
