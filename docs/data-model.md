# Data model

`src/core/dive.ts` has the fields that can be saved today, and `src/core/source.ts` how imports fill them in. This is where it is heading.

## A dive and its sources

The same dive can come from several places: typed by hand, from SSI, and from the watch. So a dive
is not a copy of one import. It is:

- **Dive**: the thing you see and edit
- **Sources**: zero or more imports attached to it, each keeping its original file and the values
  read from it

A field's displayed value is the first one present in this order:

1. What you typed in Bottom Time
2. The watch, for measurements: time, depth, temperature, tank pressure, position
3. SSI, for everything else: site, notes, wildlife, buddies, conditions

Lower-priority values are kept, not discarded. Editing never changes a source, and re-importing
never overwrites an edit. So `dives` holds only what differs from the imports, with a list, `cleared`, of
the fields that were emptied on purpose. In a combined dive, what was typed stays typed even if an import
says the same, because that import may leave again. `src/core/source.ts` does this, in the app rather than the server.

Choosing a file again whose dive is in the log already offers to update that import, if the file now gives other
values or readings: because it was exported anew, or because the app has learned to read more of it. The new import
takes the place of the old one, file and all, under a new id. SSI dives had other keys before the app knew SSI's ids,
so `formerKey` finds those too (`src/core/reimport.ts`). Dives at the same time shared one, so if site, depth and dive
time don't tell which is which, the app asks: it leaves the dive out, says why, and offers to take it in anyway. It asks
the same of every new dive from SSI while such an old import is left that no dive in the file explains, since even the
date can have been corrected; of a match by time alone where the rest differs; of a file that lacks something the log
has; and if the readings couldn't be compared. If a match by time alone has a dive like it in the file, with the same
date, site, depth and dive time, it asks about both. What was typed stays, as always.

Some things are taken together: a date with its time and offset, a latitude with its longitude, and training with its course. Tanks
are matched by their order, and each detail of a tank is taken separately, because the watch knows the
pressure and SSI the size.

### Matching

Two dives are offered as one, side by side, when their times overlap, or when they have the same date and
what is known of depth (within 1.5 m or 10%) and dive time (within 5 minutes or 10%) agrees. If both have times
that don't overlap, depth and dive time both have to agree, which catches a clock left on home time. A dive
that overlaps with another is only offered with that one, unless their depth or dive time disagrees or the owner said that they are different.
Times are compared as clocks at the dive site, since SSI has no offset. Two dives from the same kind of
import are never offered, nor anything on a day that, with the next, has more than 50 dives. Nothing merges
by itself.

Combining moves the other dive's imports to the first, which keeps its id. What was typed for the first
wins, then what was typed for the other, then what the imports say. The other is kept whole under
`combined`, with the fields it filled, so it can be taken out again; edits made in between stay with the
first. If the other was a combined dive, taking it out gives that combined dive back.
If a restored backup has brought another dive with its id, it gets a new one. If it has brought one import
under two parts, that goes with the last of them to leave.

A tank typed for one of the two and imported for the other is put together one detail at a time, such as a
typed size and the watch's pressures. `tanksFrom` names the imports that may fill such gaps, and what they
fill leaves with them. If tanks were typed for both, the first dive's stay as they are.

A detail that an import has and someone removed is remembered under `removedFromTanks`, for each tank by its
order. No import fills it again, even after taking the dives apart and combining them once more, until it is
typed. The list goes with the typed tanks it is about, so it ends when nothing typed is left and the import
leaves.

**Filling in the dives around one** (`src/core/around.ts`) saves each of them as an edit would. They are at most three days
away and within 50 km, or at a place or site of the same name if a position is missing. Only what is empty is
filled in, and nothing on the `cleared` list. A typed value that
was emptied leaves no trace there, so it can be offered again. Training,
water, buddies, dive centre and country start out ticked for all of them, the rest for the same day only. Country doesn't for a dive
that names another place. One exception: training may replace a "fun" that only comes from an
import, because SSI says that of every dive by default. It starts out unticked. A "fun" like
that is never passed on either.

In a combined dive every field that is emptied goes on the `cleared` list, also without an import that has it, because
another part may have a value for it.

Pairs that were turned down are kept under `differentFrom`. A dive can name at most 100 others in each; of the
turned down ones the oldest makes room.

**The link to an album** (`albumLink`) is only ever opened, by the diver's browser. The app fetches nothing from it, so it can be any web
page, and it can't tell whether the album is still there. Only `http` and `https` are taken, since another kind of link could run something.
Often one album has the photos of a whole trip, so "Same trip" and filling in the dives around one take it along.
A link can give access to the album, so the code for SSI and UDDF leave it out. The backup has it.

## In the database

Seven tables: `dives`, `sources`, `source_files`, `sites`, `documents`, `photos` and `photo_use`. The descriptive fields of the others are one JSON
column, so adding an optional field needs no migration. Schemas in `src/core` check dives and sources before
they are written.

**A site isn't a record of its own.** A dive says everything about itself, so an old log needs no tidying
first. On the map, dives less than 300 m apart are one site, unless their names differ. "Place them" goes by
name instead, because those dives have no position: the same site name at the same place, and not in different
countries. Without a place, each dive is placed alone even in one country, since many places have a "House
Reef". The `sites` table and `dives.site_id` were made for the other way, and are empty and unused.

A source's kind and its key are unique together, so importing it twice can't make two. The key is the dive's
id in the other app if it has one. Suunto's files don't, so theirs is the watch's serial number and the
moment the dive started. SSI's do. Should one lack it, its key is the date and time, or for
want of a time the date, site, depth and dive time, and a count if that still isn't unique. The dive number is no use:
adding an older dive may move it along.
What is corrected in the other app after importing comes through only when the new file is chosen and the update accepted.

`source_files` holds what is large: the file as it was imported, and the readings over time taken from it.
An SSI export holds the whole logbook, so each dive gets its own part of it.
Both are compressed with gzip in the browser and kept as base64 text, split across rows of 900,000
characters. Text, because D1 hands binary data to a Worker as a list of numbers, which would use up its
10 ms.

### Places with names of the diver's own

The list of places comes from what the dives say (`place` and `country`, or the position). A diver can combine some of those and
give them another name. That is kept apart from the dives, which never change by it (`src/core/place-groups.ts`):

| Field | |
| --- | --- |
| `id`, `name` | |
| `places` | The recorded places in it, by name and country. Later dives with the same ones are in it by themselves |
| `dives` | The ids of dives in it that name no place. One that was combined into another dive still counts |
| `apart` | Recorded places and dives that the diver kept out of it, so that they aren't suggested again |

- They are one JSON list, in the row `places` of `documents`. It is saved as a whole, with one version for all of them.
- What a group says of dives that aren't in the log stays, because they may come back from a backup.
- **A suggestion is never applied by itself.** One is made for a place within 50 km of a dive in the group, for one that is recorded
  under the group's own name, or for dives within 3 days of one there, unless both have a position and are over 300 km apart.
- Restoring a backup adds the groups that aren't here, without what is in another one already: recorded places and single dives. One
  with a name that is here already adds to that, except what was kept out of it, and brings along what was kept out there.
- A place that becomes wholly part of another brings along what was kept out of it, and its dives that aren't in the log.
- A no holds for that recorded place or that dive, not for the spot: another dive there without a place can still be listed with it.
- Whatever shows one dive, or sends it elsewhere, uses what is recorded: its page, the code for SSI, UDDF.

## Training

Certifications, plans and goals are entries of one list (`src/core/training.ts`), in the row `training` of `documents`. Like the
places, it is saved as a whole, with one version. Of each, only `id` and `kind` are always there:

| Field | |
| --- | --- |
| `kind` | `earned`, `planned` or `goal` |
| `name`, `agency`, `place`, `diveCenter`, `instructor`, `number`, `notes` | As typed |
| `date` | When it was earned, when a plan begins or by when a goal should be reached. As partial as the date of a dive |
| `days` | How many days a plan takes, if more than one |
| `link` | A web page, only `http` or `https`. Without one, a course in `src/core/courses.ts` has its agency's page |
| `todo` | What to do before a plan, each with `isDone` |
| `isDry` | It is taught without dives |
| `classwork` | Classroom work, each with `isDone`. All of it is done once it is earned |
| `dives`, `specialties` | How many a goal asks for |

- **Training dives aren't stored with it.** They are the dives with purpose training and the same course. Names are compared
  without what says nothing, such as "Diver" or "PADI", and with other names for the same course, so "Deep diving" is "Deep Diver".
  One with `isDry` never has any.
- **A goal's progress is counted, not typed.** Dives are those in the log, or the highest dive number if that is more. Specialties are the
  earned ones of the same agency that `courses.ts` knows as one, each once.
- **Two devices can change different entries at once:** the change is made again on the newer list. One to an entry that was itself changed
  elsewhere is refused, but ticks are kept from both. Steps are told apart by their text, and by their
  order if that repeats. One case isn't told apart: a tick made elsewhere on classroom work, just before the plan was saved as earned, that answer was
  lost, and it was made a plan again.
- **A plan whose last possible day is over** isn't changed by itself. The page asks whether it is finished.
- Restoring a backup adds the entries whose id isn't here, and changes none that is.

## Photos

`src/core/photos.ts` says what is known of a photo: its id, the dive it was added to, its size, and when it was taken, by the
clock of the camera. A correction for a camera on the time of another zone is made before
it is saved. When many are added at once, a photo goes to the dive during which it was taken, or else to the nearest one within 15 minutes of it, or to the
only dive of that day if that has no time. A correction is suggested if it puts at least two more on dives with a time, more than half of those that aren't on a dive without a time, and leaves no fewer on a dive in all (`src/core/photo-times.ts`). A photo without a time has none; the date of the file isn't used, because it is often the day it was
copied. Its two pictures are in R2.

- **It stays with the dive it was added to**, also when that is combined with another or taken out again. A dive shows the
  photos of every dive that is part of it.
- **Where in the dive it was taken** isn't stored, but worked out from its time and the readings (`src/core/photo-times.ts`). The dive has its
  time in minutes only, so the seconds come from the key of the import. If another time was typed for the dive, that moves the readings by whole
  or half hours if it is within 5 minutes of that, as for a watch on the time of another zone. Any other difference is taken for a guess, and
  the watch's time holds. So a photo can be put at the wrong moment if two zones are 15 or 45 minutes apart.
- **A reference photo of a site** is one too, with a `credit`. None can be added any more, but those that were stay, and backups with them can be put back. The credit is its page at Wikimedia Commons, its author and its licence. It belongs to the dive it was
  chosen on, and every dive at that site without photos of the diver's own shows it, while the dive it was chosen on always does. That site is
  the same if it has the same name and is less than 1 km away. If one of the positions is missing, it has to be in the same recorded place and not in another country; a
  country alone doesn't tell (`src/core/site-photo.ts`). 1 km is more than for one site on the map, because the name has to be the same here too. It goes with that dive, since a site isn't a record of its own, and stays with it when the site of
  that dive is changed.
- **The id comes from the content of the file**, so adding the same photo twice does nothing. A reference photo has a random one, since
  two sites can have the same. One from Google Photos has it from Google's own id for
  it, so that it is known again before it is fetched. Google leaves the position out of the file, so its content wouldn't match the original's anyway.
- **The pictures of a photo never change.** They can only be added and deleted. What can change is which animals it is tagged with, and of which it is the favourite.
- **`animals` has names, as the dive has them under Seen** (`src/core/animals.ts`). What was seen is up to the dive, so tagging another
  animal adds it there first, and a tag counts only while the dive that has the photo lists that animal. If its name is corrected there, the photo
  has to be tagged again. There is no version: the last change wins.
- **`favouriteOf` has the animals whose main picture it is**, by their name without capitals and accents (`animalKey`). Choosing one, or putting one
  back, takes the animal from any other photo. It counts only while the photo is tagged with that animal. Without a favourite, the first photo of the latest dive is the main picture.
- **Its row comes before its pictures and goes after them.** `gone` says when the pictures may be cleared away: an hour after
  saving began, unless that finished, and at once after deleting the photo or its dive. Until then it counts as stored, so that
  nothing is in R2 that the limit doesn't know of. The next change to photos clears away what is due.
- **Each try at saving a photo has a row and a place in R2 of its own** (`stored`), and at most one of them ends up in the log.
  So two at once, or one that comes while an older one is cleared away, can't undo each other.
- `photo_use` has what is stored and how many were sent each day, for the limits in
  [architecture.md](architecture.md#photos).

## Backup file

One JSON file, made and read by `src/core/backup.ts`:

| Key | What it holds |
| --- | --- |
| `format` | `bottom-time-backup` |
| `version` | `7`. Goes up when an older app couldn't read the file. `1` had no `removedFromTanks`, `2` no safety stops, no-deco time and length of the route, `3` no training or fun, `4` no `placeGroups`, `5` no `training`, and `6` no `albumLink`. All can still be read |
| `exportedAt` | When it was made, in UTC |
| `dives` | Every dive, in the order they were added: its `id`, its `version`, the `fields` typed for it, and its `sources`, each with its files |
| `placeGroups` | The names that the diver gave places. Missing in older files |
| `training` | Certifications, plans and goals. Missing in older files |

Restoring adds the dives that aren't in the log yet and never changes one that is, so it can be repeated
safely. A dive counts as being there if its id is, on its own or inside a combined dive, or if
all its imports are. An SSI dive without an id can count so because of another dive at the same time. The page then names
its date instead of adding it, since it can also be the same dive, read differently. **Whatever a feature adds to
the database, it adds to this file in the same PR**, except for [photos](#photos-1). That also raises `version`, now that the app is in use,
since an older app would refuse the file. A check on a field can't get stricter without a way to still read
old backups: one dive that fails makes the whole file unreadable.

### Photos

They are apart from the JSON file, because one file can't hold thousands: ZIP files of up to 300 MB, with the large pictures as
they are and a folder for each dive (`src/web/photo-backup.ts`, `src/core/zip.ts`). Any computer can open them without this app.

Everything about a photo is in its name, `2026-05-01T101230.DIVE.PHOTO.jpg`, or `no-time.DIVE.PHOTO.jpg`. So they can be put back
from a ZIP file of ours, from one that another program packed, or one by one. The folder says the date and site for people, and isn't
read. The small pictures are made again. A reference photo is called
`reference.DIVE.PHOTO.jpg`, and its credit is in `Reference photos.json` in the same ZIP file. Without that it isn't put back, because it may not be shown. It isn't either if its
site has one in the log, which was chosen later. The animals in the diver's own photos are in `Animals in photos.json`, also in the
same ZIP file. Without that, or put back one by one, photos come back without them. A photo that is in the log already keeps the ones it has.
Favourites are in `Favourite photos.json` in the same way. An animal that has a favourite in the log keeps that one.
A photo whose dive isn't in the log is left out, so dives go back first.

### UDDF

The backup page also makes a file in UDDF 3.2.3, the exchange format other dive programs read
(`src/core/uddf.ts`). It is an extra, not a backup. These aren't in it:

- **Buddies and guide:** UDDF wants first and last names apart. **Wildlife:** it wants each under a group of
  animals. We keep neither.
- **A tank without a starting pressure:** UDDF insists on one. **Readings of more than one tank:** telling them
  apart takes a list of the diver's own equipment, with the diver's name.
- **Left out so far because nobody has asked:** water type, boat or shore, training or fun and the course, tank
  material, suit and dive centre, and certifications. **No place for them:** highest water temperature and the route.
- **The link to an album**, on purpose: whoever has the file could open the album.
- **The exact position of some dives:** dives at a site of the same name share it if they started within 300 m,
  as UDDF gives a site one position. The first dive's is used.

UDDF insists on the day, time, greatest depth and duration, so a dive without one of them is left out, and
the page says how many were. Times are local to the site and without an offset.

There is no copy of the schema here, as it says nothing about a licence. After a change, check an export with
`xmllint --noout --schema uddf_3.2.3.xsd FILE`; the schema is at
<https://streit.cc/resources/UDDF/v3.2.3/schema/uddf_3.2.3.xsd>.

## Fields

All optional except the id.

| Group        | Fields                                                                                  |
| ------------ | --------------------------------------------------------------------------------------- |
| When         | date (may be only a year, or year and month), local entry time, UTC offset, dive number |
| Purpose      | training or fun, and the course. Open means that nobody said, which isn't fun           |
| Where        | site, place and country as text, and a position                                         |
| Measurements | duration, max and average depth, min and max water temperature, air temperature         |
| Conditions   | visibility, current, waves, weather, water type, entry type                             |
| Gear         | tanks (size, material, gas mix, start and end pressure), weight, suit, notes            |
| People       | buddies, guide, dive centre                                                             |
| Subjective   | rating, notes, tags                                                                     |
| Wildlife     | the diver's own name for it, and optionally the species with a credited reference photo |
| Media        | photos, or credited reference images, and a link to an album elsewhere                  |
| Time series  | depth, temperature, tank pressure, no-deco time, and when safety stops began and ended  |
| Route        | points in metres east and north of an origin position, and its length from the watch    |

A tank's size is its water volume in litres, whatever units are shown. American tanks are named by the gas
they hold, which can't be converted without knowing their working pressure.

## Rules

- **Metric**: metres, °C, bar, litres, kg, seconds. Converted only for display. A typed value is
  converted once, when it is typed; opening and saving a dive never rounds it.
- **Time** is the clock on the wall at the dive site, plus a UTC offset if known. Old logs often have
  no offset, and guessing one would shift the dive.
- **Missing is missing.** 0 °C and "unknown" are different.
- **Dive numbers are data, not ids.** They are added out of order and renumbered.
- **Duration** needs care: computers and logs disagree on whether it means total time underwater or
  time until the ascent begins. Store total time underwater, and label it that way.
- **Time series are stored as one compressed piece** per source, not a row per sample. They are only
  ever read whole.
