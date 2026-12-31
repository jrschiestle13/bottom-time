# Made-up dives

Everything here is invented. The dive sites are real, public and placed approximately; the dives, the
diver and the serial number are not. Never put a real export in this folder (see `CLAUDE.md`).

| File | What it is |
| --- | --- |
| `logbook.ts` | The source: an invented diver's log, from "somewhere, 2009" to full watch data |
| `training.ts` | Certifications, plans and goals to go with it, for looking at the app |
| `suunto/bonaire-1-tank-and-route.json` | As large as a real export, with readings every second, a tank and a route |
| `suunto/bonaire-2-hour-later.json` | The next dive that day. Like all below, with readings every 10 seconds, to keep it small |
| `suunto/kona-night-tomorrow-in-utc.json` | A dive on another day in UTC than at the site |
| `suunto/silfra-no-tank-no-route.json` | No position at the start and so no route, no tank, and water near freezing |
| `suunto/yongala-south-of-the-equator.json` | A route, but no tank, and negative latitudes |
| `suunto/not-a-dive.json` | A run from the same watch |
| `suunto-expected.json` | What an importer should read from each Suunto file |
| `ssi/export.json` | Some of those dives as our SSI export script would save them |

The Suunto and SSI files are written by `npm run fixtures`. Change `logbook.ts`, `suunto.ts`, `ssi.ts` or `build.ts`, not the
files; a test checks that they match.

Three dives are in both the Suunto and SSI files, for testing that they end up as one dive. In two of
them the times differ by a few minutes.

## See them in the app

With `npm run dev` running, in a second terminal:

```bash
npm run sample
```

It only fills an empty log, and only at the local address written in `load.ts`, so it can't touch the live
one.

## How true to life they are

The Suunto files have every field and kind of reading that three real Ocean exports had, in the same order, with the same
mistakes: swapped temperatures that also cover the time after the dive, mixed units, readings out of
order, a route that ends some metres from the satellite fixes. The first one also has them as far apart in time. Every value is made up.
No real file had a tank sensor, so the tank pressure,
and how it falls when the regulator is purged after the dive, follow other people's notes in `docs/research.md`. What the
watch works out by itself, such as the time left without a decompression stop, is only roughly right. **Never plan a dive with it.**

With a real export in `private/`, this shows where the made-up files, taken together, differ from it in shape. It also looks for
anything copied from it into the made-up files: long numbers, ids and phone numbers, series of readings (the same eight changes in a row on both sides), and
a position less than a kilometre away. Days (as `2026-01-31`) and texts with a number in them, such as a serial number, it looks for in every
file of the repository but the public list of dive sites. It lists the fields with the same text on both sides, for you to look through: a name or a note must not be there.

It can't tell that:

- a single short number, such as the greatest depth, a time of day or a row of two-digit codes is the same
- a curve looks alike, or is a copy with readings left out or with fewer than eight changes
- a series was copied that only goes up and down by the same step, such as a number of satellites
- a real position, name or note is somewhere else in the repository

```bash
npm run fixtures:compare -- suunto private/*.json
```

The SSI file has every field of a real export, in the same order, empty in the same ways: `null`, an empty text or 0, depending on
the field. It also has its oddities: the word "undefined" for a place, country names in capitals, codes for what was chosen from a list, and
an address book. A few dives leave out more than the real one did, and it has six animals instead of more than 200. The field names in
`ssi-fields.ts` are SSI's. Everything else is made up.

```bash
npm run fixtures:compare -- ssi private/ssi-export.json
```

It names a text that both files have, which is fine for a country, a species or a word of the format.
