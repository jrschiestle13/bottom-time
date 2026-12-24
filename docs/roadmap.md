# Roadmap

Each milestone leaves something usable. Issues hold the detail; this holds the order and why.

1. **Foundations**: hosting, login, database, and synthetic dives to build with.
2. **Log**: add, edit and browse dives by hand. Full export and backup.
3. **Import**: Suunto JSON, SSI, and matching the two.
4. **See**: globe, depth charts, 3D route.
5. **Share and enrich**: SSI QR codes, photos and videos, reference images.
6. **Phone**: install on Android and share dives straight from the Suunto app.

Import comes before the globe so the globe has real dives on it. The QR code needs only a date,
depth and duration, so it can move up if there's a trip coming.

## What needs the owner

This is about the maintainer's own deployment. Everyone else makes [their own](deploying.md).

| What                                            | Blocks                  |
| ----------------------------------------------- | ----------------------- |
| Set up the Cloudflare account                   | Foundations             |
| Two or three JSON exports from the Suunto app   | Confirming the import   |
| Run the SSI export script on their own computer | Confirming the import   |
| Scan a test QR code with the current SSI app    | QR sharing              |

## Not planned

Decompression or gas planning (safety-critical, and the watch does it), direct Bluetooth download from
the watch, social features, and accounts for other people: each person has a deployment of their own.
