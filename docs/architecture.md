# Architecture

Status: **proposed**. Hosting is the one choice that needs the owner's agreement, because it needs
an account. Nothing in the code depends on it yet.

## Stack

| Part             | Choice                         | Why                                                                                            |
| ---------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Language         | TypeScript throughout          | One language for parsing, UI and server                                                        |
| UI               | React + Vite                   | Best library support for the 3D and map pieces                                                 |
| Validation       | Zod                            | One schema gives types and import checks                                                       |
| Globe and map    | MapLibre GL JS                 | Has a globe that turns into a flat map as you zoom: exactly the feature wanted, in one library |
| Dive route in 3D | three.js via react-three-fiber | Mature; the route is a coloured line in space                                                  |
| Depth charts     | uPlot                          | Small, and fast with thousands of samples                                                      |
| Quality          | Biome, Vitest, GitHub Actions  | One fast tool each                                                                             |

Libraries are added by the issue that first uses them, not before.

## Hosting (proposed): Cloudflare

One Worker serves the app and a small API; D1 (SQLite) stores dives, R2 stores original import
files and photos, and Cloudflare Access puts a login in front of everything.

A server is worth having because the log must be reachable from both a computer and a phone, and
must survive a cleared browser.

| Option               | Verdict                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloudflare**       | One account covers app, database, files and login. The D1 free plan allows 500 MB per database, far more than a personal log needs            |
| Supabase             | Good product, but free projects are paused after about a week without activity, which is normal between dive trips. 1 GB of files, 50 MB each |
| Browser storage only | No account needed, but no sync, and data is lost with the browser profile                                                                     |

To confirm when setting up: R2's free allowance and whether it asks for a payment card, and the
number of free Access users.

## Phone

Start with an installable web app (PWA). On Android an installed PWA can appear in the system share
sheet and accept files, so the intended flow is: Suunto app → share the dive's JSON → Bottom Time.
That may be all the phone app that's needed. If not, the same code can be wrapped for Android.

## Shape of the code

`src/core` is pure TypeScript and knows nothing about React, the browser or Cloudflare. Importers
are functions from file contents to a common "imported dive" shape. Parsing runs in the browser, so
an import can be previewed before anything is saved.

## This repository uses SHA-256

Its commit ids are 64 characters, not the usual 40. Tools that assume SHA-1 fail with errors like
"couldn't find remote ref": `actions/checkout` needs a version with SHA-256 support (v7 has it).
Check any new service that clones the repository, including Cloudflare's GitHub integration.
