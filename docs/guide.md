# User guide

What Bottom Time does, page by page. Everything in the pictures is made up. To get your own, see
[Your own Bottom Time](deploying.md).

**Nothing has to be filled in.** "Somewhere warm, 2009" is a dive too. What you don't know stays empty, and shows as
empty.

- [The globe](#the-globe)
- [Your dives](#your-dives)
- [One dive](#one-dive)
- [Add a dive](#add-a-dive)
- [Import from Suunto and SSI](#import-from-suunto-and-ssi)
- [Put old dives on the map](#put-old-dives-on-the-map)
- [Wildlife](#wildlife)
- [Send a dive to SSI](#send-a-dive-to-ssi)
- [Backup](#backup)

## The globe

Every place you dived is a dot, and the list beside it says how often and how deep. Choose one to fly there. Closer in, the
globe turns into a map with satellite pictures.

![The globe with dots where dives were](guide/globe.webp)

On a phone, the same pages are one column:

<p>
  <img src="guide/phone-globe.webp" alt="The globe on a phone, with the list below it" width="250" />
  <img src="guide/phone-dives.webp" alt="The list of dives on a phone" width="250" />
  <img src="guide/phone-dive.webp" alt="One dive on a phone" width="250" />
</p>

## Your dives

Each column is a dive, as deep as you went. The list below has them all, newest first. Search looks through sites, places,
dates, notes, people and wildlife, and the names above the columns show one place only. **Metric** and **Imperial** switch the units.

![All dives as columns of depth, and as a list](guide/dives.webp)

## One dive

With a file from a dive computer you get the whole dive. Drag the line, or press **Play the dive**, to see the depth,
temperature and tank pressure at each moment.

![The depth of a dive over time, with temperature and tank pressure](guide/dive.webp)

If the watch recorded your route, it is drawn inside a ring of depths. Drag it to turn it, or look at it from the
side. The watch estimates the route from how you moved, so it can be well off.

![The route seen from above, inside a ring of depths](guide/dive-route.webp)

**See the route on the map** puts it where it was:

![The route on a satellite map](guide/map.webp)

## Add a dive

Type what you remember. While you type the site, your own sites come up, and known ones from a database of more than
4,000 dive sites around the world. Choosing one also fills in the place, the country and the position.
**Same trip as the last one** copies what is usually the same for a whole trip, such as the place, the buddies and the weights.

![Adding a dive, with suggestions for the site](guide/add.webp)

The database is [OpenDiving Commons](https://github.com/opendiving/opendiving-commons), with sites from OpenStreetMap.
Is yours missing? Type its name anyway, and it comes up next time.

## Import from Suunto and SSI

**Import**, at the bottom of every page, takes several files at once and shows what is in them before it adds
anything. Choosing the same file twice does no harm.

- **Suunto:** in the Suunto app, export a dive as JSON. That file has the depth, temperature, tank pressure and route.
- **SSI:** a script gets your logbook out of SSI. [How to run it](../tools/README.md) says what to know first.

Neither has been tried with a real file yet.

![Thirteen dives from SSI, ready to add](guide/import.webp)

If a dive is in both, Bottom Time asks whether they are the same one. Then you get the route from the watch and
the notes from SSI in one dive, and nothing is lost: you can always take them apart again.

![Two records of one dive, side by side](guide/compare.webp)

## Put old dives on the map

Older dives often have a name but no position. **Place them**, next to the globe, goes through them one site at a time.
Choose a known site, or move the map until the pin is right.

![Placing a dive on the map](guide/place.webp)

## Wildlife

Write what you saw in a dive's **Seen** box. The **Wildlife** page collects it: every animal, and the dives you saw it on.
You can look up which species it is at [iNaturalist](https://www.inaturalist.org), which adds a reference photo.

![French angelfish, with a reference photo and the dives it was seen on](guide/wildlife-one.webp)

## Send a dive to SSI

**Send to SSI**, on a dive, shows a code. Scan it with the SSI app on another phone, and the dive is in that logbook: yours
or a buddy's. It holds the date, times, depth and temperature, and no names, position or notes.

This hasn't been tried with today's SSI app yet.

![A QR code of a dive](guide/code.webp)

## Backup

**Download everything** saves all dives and everything recorded about them in one file. **Choose a backup file** puts back what is
missing, and changes nothing that is there. The UDDF file is for other dive programs, and leaves some things out.

![The backup page](guide/backup.webp)

## Credits for the pictures

- Satellite pictures: Sentinel-2 cloudless by [EOX](https://cloudless.eox.at) (contains modified Copernicus Sentinel data
  2024), for non-commercial use. Maps: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap.
- French angelfish: LASZLO ILYES, [CC BY](https://creativecommons.org/licenses/by/4.0/), via
  [iNaturalist](https://www.inaturalist.org/photos/92794858).
