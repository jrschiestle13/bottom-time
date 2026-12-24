# Data model

`src/core/dive.ts` has the fields that can be saved today. This is where it is heading.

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
never overwrites an edit.

### Matching

An imported dive that overlaps an existing one in time is offered as the same dive, for
confirmation. Without a time, same date and similar depth and duration is a suggestion only. Nothing
merges silently.

## In the database

Three tables: `dives`, `sources` and `sites`. The descriptive fields of each are one JSON column, so
adding an optional field needs no migration. A schema in `src/core` checks them before they are written.
Only dives have one so far; sites and sources get theirs with the features that write them.
`dives` holds only what was typed in Bottom Time; what an import said stays in `sources`. A source's kind
and its key are unique together, so importing it twice can't make two. The key is the dive's id in the
other app if it has one. Suunto's files don't, and SSI isn't known to, so there the
importer has to work one out.

## Backup file

One JSON file, made and read by `src/core/backup.ts`:

| Key | What it holds |
| --- | --- |
| `format` | `bottom-time-backup` |
| `version` | `1`. Goes up when an older app couldn't read the file |
| `exportedAt` | When it was made, in UTC |
| `dives` | Every dive, in the order they were added: its `id`, its `version`, and `fields`: the ones below that have a value |

Restoring adds the dives whose id isn't in the log yet and never changes one that is, so it can be repeated
safely. **Whatever a feature adds to the database, it adds to this file in the same PR.** Once the app is in
use, that also raises `version`, since an older app would refuse the file. A check on a field can't get
stricter without a way to still read old backups: one dive that fails makes the whole file unreadable.

UDDF, the exchange format other dive programs read, was considered for this. It has no place for much of
what is kept here, so it can only be an extra: see the issues.

## Fields

All optional except the id.

| Group        | Fields                                                                                  |
| ------------ | --------------------------------------------------------------------------------------- |
| When         | date (may be only a year, or year and month), local entry time, UTC offset, dive number |
| Where        | site, place and country as text, and a position. Later a site is its own record         |
| Measurements | duration, max and average depth, min and max water temperature, air temperature         |
| Conditions   | visibility, current, waves, weather, water type, entry type                             |
| Gear         | tanks (size, material, gas mix, start and end pressure), weight, suit, notes            |
| People       | buddies, guide, dive centre                                                             |
| Subjective   | rating, notes, tags                                                                     |
| Wildlife     | names today. Later a count, notes and a link to a reference record                      |
| Media        | photos and videos, or credited reference images                                         |
| Time series  | depth, temperature, tank pressure, no-deco time, ascent rate                            |
| Route        | points in metres east, north and down from an origin position                           |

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
- **Time series are stored as one compressed blob** per source, not a row per sample. They are only
  ever read whole.
