<img src="public/logo.svg" alt="" width="96" height="96" />

# Bottom Time

A personal scuba dive log: a globe of everywhere you've dived, depth profiles and
underwater routes from a dive computer, and QR codes for sharing dives with buddies.

**Status:** early. Dives can be added, edited, browsed and searched; the plan for the rest is in [docs/](docs/) and the
[issues](https://github.com/jrschiestle13/bottom-time/issues).

## Principles

- **Every field is optional.** "Belize, 2014" is a valid log entry.
- **Imports never lose data.** The original file is kept, so dives can be re-read as the
  importers improve.
- **Your data stays yours.** Everything can be exported in full.

## Development

Needs Node 22.22.2 or later. Everything runs on your own computer, with no account.

```bash
npm ci
```

```bash
npm run dev
```

Cloudflare's tools, which the app is built with, report usage to Cloudflare under a random id. To stop that, set
`DO_NOT_TRACK=1`.

`npm run check` runs everything CI does: lint, typecheck, tests and build.

## Docs

- [Your own Bottom Time](docs/deploying.md): putting it online for yourself. One deployment is for one person
- [Architecture](docs/architecture.md): stack and the reasons for it
- [Data model](docs/data-model.md): dives, sources and how imports merge
- [Research](docs/research.md): Suunto and SSI formats, maps, reference images
- [Roadmap](docs/roadmap.md): milestones and what needs a human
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
© OpenDiving Commons contributors and © OpenStreetMap contributors, under the Open Database License. The satellite pictures on the map come from
[EOX](https://cloudless.eox.at) and are free for non-commercial use only.
