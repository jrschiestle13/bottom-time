# Bottom Time

Personal scuba dive log, web app first. Built almost entirely in Claude Code cloud sessions.
One deployment is for one person: no user accounts, and nothing in the repository that belongs to one deployment.
The owner gives high-level feedback (UI comments, feature requests); make the technical
decisions yourself and record the ones that matter in `docs/`.

## Commands

- `npm ci`: install (fresh cloud containers have no `node_modules`)
- `npm run check`: lint, typecheck, test, build. Same as CI; must pass before every push
- `npm run format`: fix formatting and import order
- `npm run dev`: dev server

## Layout

- `src/core/`: domain logic (dive model, importers, merging, QR payloads). Pure TypeScript with
  no React, DOM or network, so it can be tested directly and reused in a phone app
- `src/web/`: the React app
- `src/server/`: the Worker, with the login check and the database; `migrations/` is its schema
- `fixtures/`: made-up dives, for tests and for looking at the app (`npm run sample`)
- `tools/`: scripts to run by hand. `data/`: the dive sites, under a licence of their own
- `docs/`: read `architecture.md` and `data-model.md` before changing either;
  `research.md` before touching an importer or the QR format, `style.md` before anything visible.
  `guide.md` (with pictures) and `deploying.md` are for people who use the app: keep them true

## Rules

- **Every descriptive dive field is optional.** Never make one required, in the schema or in the
  UI. Show missing data as missing; never fill in 0 or a guess.
- **Metric in storage, always.** Convert only for display.
- **Dive times are local to the dive site.** Never use the viewer's current time zone.
- **This repo is public.** Never commit real dive exports, credentials, or names of dive buddies.
  Real files go in `/private/` (gitignored). Fixtures are synthetic or scrubbed: position, serial
  number, notes, names.
- **Licences.** This is MIT. Subsurface and Submersion are GPL: learn file formats from them, but
  don't copy or translate their code.

## Workflow

1. One issue, one PR. Start each from the latest `main`.
2. Keep PRs small enough to describe in a few sentences. Spotted something unrelated? Open an issue.
3. Test importers and merging against fixtures. For UI changes, run the app in the
   pre-installed Chromium, look at it at phone and desktop widths, and give the owner screenshots.
4. Take it from there with the `ship` skill: PR, reviewers, fixes, re-review, merge. Every PR is
   reviewed by agents that didn't write it, and every blocking finding is resolved, before it merges.
5. Fill in the PR template. "How to look at it" is written for someone who won't read the code.
6. If a decision changed, update `docs/` in the same PR.

Issues labelled `needs-owner` wait on something only the owner can do (an account, a real export,
a phone). Don't work around them with invented data.
