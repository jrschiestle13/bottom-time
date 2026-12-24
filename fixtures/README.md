# Made-up dives

Everything here is invented. The dive sites are real, public and placed approximately; the dives, the
diver and the serial number are not. Never put a real export in this folder (see `CLAUDE.md`).

| File | What it is |
| --- | --- |
| `logbook.ts` | The source: an invented diver's log, from "somewhere, 2009" to full watch data |
| `suunto/*.json` | Some of those dives as the Suunto app would export them, and one run |
| `suunto-expected.json` | What an importer should read from each Suunto file |
| `ssi/export.json` | Some of those dives as our SSI export script would save them |

The Suunto and SSI files are written by `npm run fixtures`. Change `logbook.ts` or `build.ts`, not the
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

The Suunto files follow real Ocean exports as described in `docs/research.md`, including their mistakes:
swapped temperatures that also cover the time after the dive, mixed units, readings out of order, a tank that empties after
the dive. They are smaller: a real one also has heart rate zones, battery and more, and the route every second.

The SSI file has the fields an existing open-source tool reads. How SSI marks an empty field, and what its
depth series look like, are guesses until there is a real export.
