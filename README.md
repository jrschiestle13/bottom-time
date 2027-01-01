<img src="public/logo.svg" alt="" width="96" height="96" />

# Bottom Time

A personal scuba dive log: a globe of everywhere you've dived, depth profiles and
underwater routes from a dive computer, your photos and certifications, and QR codes for sharing dives
with buddies.

![The globe, with a list of places dived](docs/guide/globe.webp)

| Every dive, by depth | Where the watch thinks you went |
| :-- | :-- |
| ![A list of dives under a row of columns, each as deep as the dive](docs/guide/dives.webp) | ![A route drawn on a satellite map of the coast](docs/guide/map.webp) |
| **A dive, second by second** | **The watch and SSI, as one dive** |
| ![The depth of one dive over time, with temperature and tank pressure](docs/guide/dive.webp) | ![Two records of a dive side by side, and buttons to say whether they are the same](docs/guide/compare.webp) |
| **The route you swam** | **What you saw** |
| ![A route inside a ring of marks, one for each moment and longer where it was deeper](docs/guide/dive-route.webp) | ![French angelfish, with a reference photo and the dive it was seen on](docs/guide/wildlife-one.webp) |

<p>
  <img src="docs/guide/phone-globe.webp" alt="The globe on a phone, with the list of places below it" width="32%" />
  <img src="docs/guide/phone-dives.webp" alt="The columns and the list of dives on a phone" width="32%" />
  <img src="docs/guide/phone-dive.webp" alt="One dive on a phone, with its depth over time" width="32%" />
</p>

The [user guide](docs/guide.md) shows everything it does. All the dives in the
pictures are made up.

**Status:** early. Importing works with real files from a Suunto Ocean and a real SSI logbook, and the SSI app reads the QR codes. What is still open is in the [roadmap](docs/roadmap.md) and the
[issues](https://github.com/jrschiestle13/bottom-time/issues).

## Use it yourself

**One deployment is for one person.** There is no shared site to sign up for. You put a copy on a Cloudflare account
of your own, with your own login and your own database, and nobody else's copy has anything to do with yours.

- **[Your own Bottom Time](docs/deploying.md)** takes you through it, from making the account to updating later. The maintainer's
  own copy is online, deployed by GitHub. Deploying from your own computer hasn't been tried yet.
- **Just looking?** Follow [Development](#development) below, which also fills it with made-up dives.
- **Changes here never reach your copy by themselves.** You update it when you like. A fork
  can [deploy by itself](docs/deploying.md#deploying-automatically) whenever you bring it up to date.

## Principles

- **Every field is optional.** "Belize, 2014" is a valid log entry.
- **Imports never lose data.** The original file is kept, so dives can be re-read as the
  importers improve.
- **Your data stays yours.** Everything can be exported in full.

## Development

Needs Node 22.22.2 or later. Everything runs on your own computer, with no account.

```bash
git clone https://github.com/jrschiestle13/bottom-time.git
```

```bash
cd bottom-time
```

```bash
npm ci
```

```bash
npm run dev
```

It starts empty. For some made-up dives, run this in a second terminal while that one keeps running:

```bash
npm run sample
```

Cloudflare's tools, which the app is built with, report usage to Cloudflare under a random id. To stop that, set
`DO_NOT_TRACK=1`.

`npm run check` runs everything CI does: lint, typecheck, tests and build.

## Docs

- [User guide](docs/guide.md): what it does, with pictures
- [Your own Bottom Time](docs/deploying.md): putting it online for yourself
- [Architecture](docs/architecture.md): stack and the reasons for it
- [Data model](docs/data-model.md): dives, sources and how imports merge
- [Research](docs/research.md): Suunto and SSI formats, maps, reference images
- [Roadmap](docs/roadmap.md): what was built in which order, and what needs a human
- [Style](docs/style.md): how it should look and sound
- [CLAUDE.md](CLAUDE.md): how work gets done here

## Contributing

Forks are very welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Thanks

- [OpenDiving Commons](https://github.com/opendiving/opendiving-commons), for an open database of dive sites
- [suunto-to-ssi-qr](https://github.com/shaevitz/suunto-to-ssi-qr), for working out what SSI's app reads
  from a code
- [divessi-export](https://github.com/gerardpuig/divessi-export), for how to ask SSI for a logbook

## License

[MIT](LICENSE), for the code. The [dive sites](data/dive-sites/README.md) that are suggested are
© OpenDiving Commons contributors and © OpenStreetMap contributors, under the Open Database License, and [more wrecks](data/noaa-wrecks/README.md) are from NOAA, which puts its own data in the public domain. The satellite pictures on the map come from
[EOX](https://cloudless.eox.at) and are free for non-commercial use only. The [pictures](docs/guide) here show those maps and a photo of a
fish, which keep [licences of their own](docs/guide.md#credits-for-the-pictures).
