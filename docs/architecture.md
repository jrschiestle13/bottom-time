# Architecture

Status: **agreed** December 2026, and how it is built today. Hosting is Cloudflare, within what it gives for free. Only storage for
photos could cost money, so the app has [a limit of its own](#photos) for that, below the free amount.

## Stack

| Part             | Choice                         | Why                                                                                            |
| ---------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Language         | TypeScript throughout          | One language for parsing, UI and server                                                        |
| UI               | React + Vite                   | Best library support for the map                                                               |
| Pages            | wouter                         | Addresses for a handful of pages, in 2 KB                                                      |
| QR codes         | uqr                            | Draws the code for the SSI app. Small, and depends on nothing else                             |
| Validation       | Zod                            | One schema gives types and import checks                                                       |
| Globe and map    | MapLibre GL JS                 | Has a globe that turns into a flat map as you zoom: exactly the feature wanted, in one library |
| Dive route in 3D | Plain SVG, `src/core/route.ts` | Turning a line is a few lines of maths; a 3D library would be over 100 times that              |
| Depth charts     | Plain SVG, `src/web/profile/`  | Water coloured by depth, drawn our own way; a chart library would be mostly unused             |
| Living things    | Canvas, `src/web/motion/`      | A few moving shapes need a loop that stops when out of sight, not an animation library         |
| Quality          | Biome, Vitest, GitHub Actions  | One fast tool each                                                                             |

The pages are tested in jsdom with Testing Library, not in a real browser: it takes seconds and needs nothing
extra on GitHub. It can't judge how things look, so every visible change is also looked at.

Libraries are added by the issue that first uses them, not before.

`overrides` in `package.json` holds `ws` at a version without known security problems. Cloudflare's tools for
development ask for one exact, older version. Remove the override once they ask for 8.23.4 or later.

## One deployment for one person

Everyone who uses Bottom Time has a copy of their own, on their own Cloudflare account: see
[deploying](deploying.md). The app has no users, no sign-up and no owner of a dive, and nothing should be built
that assumes several people in one log. That keeps it simple, and keeps each person's dives with them.

So **nothing in this repository belongs to one deployment**. Which database and which login it is comes from
three settings, in `.env.local` or in the environment of a fork. `cloudflare.config.ts` reads them, and without
all three it builds something that has no public address and answers nobody.

**The server checks the login itself**, in `src/server/login.ts`, on every request for dives: Cloudflare Access
signs a token for each request it lets through, and only one meant for this login counts. So a login that was never switched on, or
was switched off by mistake, shows no dives to anyone. Cloudflare's shortcut for this, `ctx.access`, isn't
there for a Worker that also serves files. `jose` does the checking, because that is no place for our own code.
The files of the app itself are public anyway, being in this repository.

## Hosting: Cloudflare

One Worker serves the app and a small API, D1 (SQLite) stores dives, and Cloudflare Access puts a login
in front of everything. Original import files are compressed and kept in D1 too, split across rows if
one passes the 2 MB row limit. Photos go in R2, Cloudflare's storage for files, where the account has it: see [Photos](#photos).

A server is worth having because the log must be reachable from both a computer and a phone, and
must survive a cleared browser.

| Option               | Verdict                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloudflare**       | One account covers app, database, files and login. The D1 free plan allows 500 MB per database, far more than a personal log needs            |
| Supabase             | Good product, but free projects are paused after about a week without activity, which is normal between dive trips. 1 GB of files, 50 MB each |
| Browser storage only | No account needed, but no sync, and data is lost with the browser profile                                                                     |

### Free limits that matter

From Cloudflare's documentation, January 2027:

| Part | Free | For this app |
| --- | --- | --- |
| Workers | 100,000 requests a day, 10 ms of processing each | Plenty. Parse files in the browser, not the Worker |
| D1 | 500 MB per database, 2 MB per row, 7 days of restore points | Compress time series. Keep our own backups |
| R2 | 10 GB, no charge for downloads, then $0.0185 per GB a month (for R2 from before 2027, $0.015 until 15 March 2027) | The only part that can cost money |
| Access | Up to 50 people | One needed. Asks for payment details even for the free plan, without charging them |

### Photos

The owner chose this in December 2026. A Worker can't be deployed with storage that isn't there, and not everyone with a copy
has R2, which has a checkout of its own. So every deploy first looks for the bucket and makes it if needed
(`tools/photo-storage.ts`). Without R2, or without the right to use it, the app goes online without photos, and says so.
If it can't tell, it stops, so that a passing fault never takes photos offline. The app must work without `env.PHOTOS`.

- **Smaller copies in R2.** The browser makes them before anything is sent: at most 2,048 pixels on the long side, and one of 640
  for the dive page (`src/web/pictures.ts`). The originals stay where they are, such as on the phone. No video.
- **What the camera wrote into the file isn't kept**, such as its position. Only the time it was taken is kept, in the database.
- **Both pictures come in one request**, after a line of JSON, so that there is never one without the other.
- **No browser stores them**, like the rest of the log, and the copy for reading offline only knows which there are.
- **Only through the Worker**, so behind the login. The storage itself is never public.
- **A limit of our own.** R2 bills beyond its free amount, with no hard cap; Cloudflare's alerts only send a message.
  So the Worker adds up what is stored, and refuses uploads that would go past 9 GB. Writing costs money too, beyond a million
  a month, which only a fault could reach. So it also takes at most 5,000 photos a day, of 5 MB each
  (`src/server/photos.ts`).
- **Reference photos of dive sites** can't be added any more (see [research.md](research.md#reference-images)). Those that were
  are kept in the same way, shown with their credit, and part of backups.
- **Backups** of photos are files of their own: see [data-model.md](data-model.md#photos-1).

### Deploying

By hand, `npm run deploy` looks for the storage for photos, builds, updates the database and uploads, in that order.

This repository's `main` goes to the maintainer's own copy, and only there. Someone who wants that for
their copy makes a fork. The job `deploy` in `.github/workflows/ci.yml` runs the same command after the checks, and does nothing
where there are no secrets. It deploys with `cf`, Cloudflare's command-line tool, which replaces Wrangler for projects
built with Vite. Cloudflare's own GitHub integration isn't used: this keeps
deploys behind our CI, and avoids depending on its support for SHA-256 repositories (see below).
The API token is a secret of a GitHub environment, `production`, that only `main` can use, so neither a
branch nor a fork can read it. Claude sessions never hold it; they run the app locally on synthetic
data. For that reason there are no per-PR previews for now: PRs carry screenshots, and the live app
updates on merge.

## Phone

An installable web app (PWA). On Android an installed PWA appears in the system share sheet and accepts
files, so the flow is: Suunto app → share the dive's JSON → Bottom Time. That may be all the phone app
that's needed. If not, the same code can be wrapped for Android. Sharing from the real Suunto app hasn't been tried yet.

- **The service worker** (`src/web/worker.ts`) is our own and small, and only an installed app has one. `tools/service-worker.ts` builds it with the
  list of the app's files. Pages come from the network first, so that the login can ask, and from the
  device after 3 seconds or without a connection. It never touches `/api` or the login's `/cdn-cgi`. A new version
  takes over once no page uses the old one. `npm run dev` has none, since it would show old code.
- **A page that stays open** keeps running the version it was opened with, in any browser. So it asks for `/version.txt` when it
  opens, comes back into view or gets its connection back, and every half hour, and offers to reload if that differs from its
  own (`src/web/version.ts`). It waits 10 seconds for an answer.
- **Waiting for the log** (`src/web/api.ts`), in every browser: loading gives up after 30 seconds in which nothing came, and
  a change after 20 seconds or more, depending on how much is sent. Changes to training that wait behind one without an answer fail with it, unsent.
- **What a device keeps.** Only an installed app keeps anything: every file of the app, the log as it last was, and the
  readings of the newest 20 dives and of any others it has loaded, such as by opening one or by exporting them all
  (`src/web/offline.ts`). So a borrowed computer keeps no dives. The copy isn't encrypted by us, and stays until the app's data is cleared.
- **Offline is for reading.** The app says how old the copy is, and refuses to save. Edits aren't queued:
  they could clash with changes made elsewhere, and a dive waiting on a phone is easily lost.
- **A login that has run out** is told apart from no connection, because the login redirects and our server never does.
  It asks to log in again, in a window of its own so that nothing typed is lost, and doesn't bring up the copy. A copy
  that is already on the screen stays.
- **Shared files** arrive as a POST to `/share`, which only the service worker answers. It holds them on the device until
  they are added or left out, also through a login. One that the app left out with a question waits for the answer. Another website could send files there too, so nothing is added
  before the owner says so, any of them can be left out, and at most 50 files and 20 MB wait, the newest ones. One larger than 5 MB
  isn't taken this way, nor an SSI export, since a small one can unfold into more than a browser can hold. One that the page didn't get through isn't tried again. After a day they are
  dropped the next time the app opens.

## Shape of the code

`src/server` is the Worker: a small API in JSON, which also has the pictures of photos, and nothing else. `cloudflare.config.ts` describes it, and
`migrations/` holds the database changes, applied in order and never edited once live. `tools/` holds what
is run by hand or by the build, apart from the app, and `data/` what ships with it but isn't ours.

| Request | Does |
| --- | --- |
| `GET /api/dives` | Every dive: what was typed, and what each of its imports says |
| `POST /api/dives/add` | Adds whole dives with their imports and files, from the form, a file or a backup. Skips what is already here, so that it can be sent again after a lost answer |
| `POST /api/dives/regroup` | Makes one dive of two, or two of one, moving their imports along. Body: `{ from, to }` |
| `PUT /api/dives/:id` | Replaces everything typed. Body: `{ version, fields }` |
| `DELETE /api/dives/:id` | Deletes the dive, its imports and its photos. Body: `{ version }` |
| `GET /api/places` | The names that the diver gave places, and their version |
| `PUT /api/places` | Replaces all of those. Body: `{ version, groups }`, where `0` stands for none saved yet |
| `GET /api/training`, `PUT /api/training` | The same for certifications, plans and goals. Body: `{ version, entries }` |
| `GET /api/photos` | What is known of every photo, whether there is storage for them, and Google's client ID if there is one |
| `PUT /api/photos/:id` | Saves a photo. Body: a line of JSON, the small picture and the large one. Does nothing if it is there |
| `PUT /api/photos/:id/animals` | Replaces the animals that a photo is tagged with. Body: `{ animals }`, a list of names |
| `PUT /api/photos/:id/favourite` | Makes a photo the favourite of an animal in place of any other, or leaves the animal without one. Body: `{ animal, isFavourite }` |
| `DELETE /api/photos/:id` | Deletes a photo for good. Body: `{}` |
| `GET /api/photos/:id/small`, `…/large` | One of its pictures |
| `POST /api/google-photos/key` | Turns Google's answer into a key for about an hour. Body: `{ code, verifier }` |
| `POST /api/google-photos` | One photo that was picked there, as Google sends it. Body: `{ url, token }` |
| `GET /api/sources/:id` | The files of one import: the original and its readings over time |
| `PUT /api/sources/:id` | Puts what a file says now in place of what that import said. Body: `{ id, key, fields, files }`, with a new id, so that no device takes readings that it kept for the new ones, and an old copy of the log finds nothing to change. If another dive at the same time has the key, because their order in the file changed, the two swap keys |

Each dive has a version that goes up on every save. A change made from an old copy, such as a phone that
was offline, is refused with a 409 instead of overwriting the newer one. Unknown fields are refused
too, so nothing is dropped silently. Writes must be sent as JSON, or a photo as `application/octet-stream`. A browser
asks us before it lets another website send either, and we don't allow it, so none can change the log through the owner's login. `public/_headers` keeps other websites from showing the app in a frame, where they
could trick someone into pressing a button.

The app loads every dive once and keeps them in memory, since a whole log without its time series is small.

`npm run dev` runs the app, the Worker and a local database together, with no account. Its data is in
`.cloudflare/`, which git ignores; delete that folder to start again. `npm run sample` fills an empty one
with made-up dives: see [fixtures](../fixtures/README.md).

`src/core` is pure TypeScript and knows nothing about React, the browser or Cloudflare. Importers
are functions from file contents to a common "imported dive" shape. Parsing runs in the browser, so
an import can be previewed before anything is saved.

### The globe page

- **Where dives are** comes from `src/core/places.ts`: dives at one place are one pin, and each site gets its
  own from zoom 7, or when its place is chosen. The diver's own names for places
  ([data model](data-model.md#places-with-names-of-the-divers-own)) go on top of that. A dive without a position counts for its place, but has no
  pin of its own.
- **The map is extra.** Its code is by far the largest part of the app, so it loads after the page, and
  everything can be reached from the list beside it when it can't be drawn.
- **Routes** of the dives at a chosen site are fetched after the map, for the newest 8 with an import.
  `/?dive=` with a dive's id chooses its site and draws only its own route.
- **Map pictures come from others** (`tiles.maps.eox.at` and `tiles.openfreemap.org`), who can see which
  part of the world is looked at. Choosing a place goes to its dives, so they can tell roughly where someone
  dived (within a few kilometres once a route is shown or a dive is placed by hand; neither is sent itself),
  but not when, nor anything else about the dive. The browser also tells them the app's address (as
  `Origin`). Their credits are on the map.

### Going back

- **Every page in the browser's history carries its trail** (`src/web/trail.ts`): which pages came before it. The browser doesn't say. So
  the back button of a page goes back for real, to where it was opened from and as that was left, instead of opening another copy.
- **Nobody comes back to a form that is done.** Saving goes back to the page that the form was opened from, or puts the dive in the form's
  place. Use `useReturn` for this, not `navigate`. Pages of a dive or training that is no longer in the log, such as after joining two dives, are skipped. So is a place without dives. Nothing is skipped while only a copy is there, which may be too old to have it.
- **The browser's back button asks too** when something typed would be lost. The address has changed by then, so `Trail` changes it back if the answer is no.
- **On the globe each step further in is a page**: a place, a site, its name being changed, the larger map. Another place on the same level takes
  the page of the last one, so that going back zooms out instead of going through every place looked at.
- How far the columns of dives were scrolled and what the map showed are kept in memory for each page in the history, until the app is closed.

### Dive sites

- **The database of dive sites ships with the app**, as a table of 240 KB and a small one of wrecks, that load the first
  time the form or "Place them" needs them. They are searched in the browser, so nobody hears what is typed.
- **It only suggests.** Choosing a site copies its name, place, country and position into the dive, which then
  stands on its own: a newer table never changes a dive.
- Where it comes from, its licence and how it is renewed, if it can be: [data/dive-sites](../data/dive-sites/README.md)
  and [data/noaa-wrecks](../data/noaa-wrecks/README.md).

### Searching for a place

- **"Go to a place"** on the page that puts dives on the map asks Nominatim, OpenStreetMap's own search
  (`nominatim.openstreetmap.org`). It is free for light use: at most one question a second, never while typing, and with
  credit. So it is sent what is in the field, which starts as the dive's own place, but only when the button is pressed.
- Its rules want to know which app asks, so here the browser does send the app's address (as `Referer` and `Origin`).
- **An answer moves the map, and no more.** The pin only counts at once if the answer is a single spot, not an area.

### Google Photos

- **Only what is picked.** Since 2025, Google lets no other app read someone's albums. Its
  [Picker API](https://developers.google.com/photos/picker/guides/get-started-picker) shows Google's own window, and the app gets what was picked there.
- **Optional.** Each deployment has a client of its own at Google (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), made in Google's Personal mode, which works only
  for the account that made it and needs no review. Without both, there is no button.
- **The permission** is asked for with OAuth's code flow and PKCE, as Google recommends. The Worker adds the secret. The key that comes back works for an hour, stays in the
  memory of the page, and is never stored. There is no lasting one (refresh token), so nothing can reach the photos while nobody is there.
- **Two windows.** Google's pages can't be in a frame. Its answer comes to `/google-photos`, which shows no log and passes it on through a `BroadcastChannel`, since
  Google's pages may cut the tie between the windows. For the same reason the app can't tell that the window was closed, so there is a button to stop waiting.
- **The pictures come by way of the Worker**, because Google doesn't promise that a page may read them. It sends the key only to `lh<number>.googleusercontent.com`,
  follows no redirects and keeps nothing.
- **The original is fetched**, which has the time by the camera's clock. Google's own time for a photo is in UTC, and doesn't say what the clock at the dive site
  showed, so it isn't used. If the browser can't open the original, such as HEIC from an iPhone, the picture is Google's JPEG and the time still the original's.

### Wildlife

- **Looking up a species** sends what is in the search field to `api.inaturalist.org`, and the app's address
  with it (as `Origin`). That happens only when the button is pressed.
- **Reference photos come from iNaturalist's store at Amazon** (`inaturalist-open-data.s3.amazonaws.com`)
  each time they are shown. The app keeps no copies, since not every copy of it has storage for photos. So Amazon can tell which species
  someone looks at, but nothing about the dives.

## This repository uses SHA-256

Its commit ids are 64 characters, not the usual 40. Tools that assume SHA-1 fail with errors like
"couldn't find remote ref": `actions/checkout` needs a version with SHA-256 support (v7 has it).
Check any new service that clones the repository.
