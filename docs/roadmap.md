# Roadmap

All six milestones are built, apart from what [needs the owner](#what-needs-the-owner). New ideas are
[issues](https://github.com/jrschiestle13/bottom-time/issues). This is the order it was built in, and why.

1. **Foundations**: hosting, login, database, and synthetic dives to build with.
2. **Log**: add, edit and browse dives by hand. Full export and backup.
3. **Import**: Suunto JSON, SSI, and matching the two.
4. **See**: globe, depth charts, 3D route.
5. **Share and enrich**: SSI QR codes, photos, also from Google Photos, and reference photos of wildlife.
6. **Phone**: install on Android and share dives straight from the Suunto app.

Import came before the globe so that the globe had real dives on it. Added since, without a milestone: training and
certifications, names for places, a switch for light and dark, and things that move in the water.

## What needs the owner

This is about the maintainer's own deployment. Everyone else makes [their own](deploying.md).

| What                                            | Blocks                  |
| ----------------------------------------------- | ----------------------- |
| A Suunto export of a dive with a tank pod       | Checking tank pressure ([#80](https://github.com/jrschiestle13/bottom-time/issues/80)) |
| A dive shared from the real Suunto app on a phone | Knowing that it works |

## Not planned

Decompression or gas planning (safety-critical, and the watch does it), direct Bluetooth download from
the watch, social features, and accounts for other people: each person has a deployment of their own.
