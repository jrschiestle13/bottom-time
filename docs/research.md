# Research

Checked December 2026. "Unverified" means nobody has confirmed it with a real file or account here.

## Suunto Ocean

**Import the Suunto app's JSON export, not FIT.** Users report that FIT exports leave out tank
pressure and location ([forum](https://forum.suunto.com/post/172886)), while the JSON has them and
the underwater route too. FIT can be a later fallback.

**The underwater track is not GPS.** GPS doesn't work underwater. The watch estimates movement from
its motion sensors, starting from a surface fix. One user of the related Nautic S estimates position
is good to about ±20 m, and that the shape is good. So the app should present it as an estimated
route.

Format, from [divejson-rs](https://github.com/michidk/divejson-rs/blob/main/docs/suunto-json-mapping.md)
(checked against 19 real Ocean exports),
[Subsurface](https://github.com/subsurface/subsurface/blob/master/core/import-suunto-json.cpp) and
[Submersion](https://github.com/submersion-app/submersion/blob/main/docs/design/specs/2026-10-05-suunto-dive-route-import-design.md):

- Top level is `DeviceLog` with `Header` and `Samples`. One file per activity;
  `Header.ActivityType` is 51 for scuba. Skip others.
- `Header.DateTime` includes the UTC offset at the dive site.
- Route: `Samples[].DiveRoute` `{X, Y, Z}`, metres from `DiveRouteOrigin`. X is east, Y north, Z up
  (worked out from Nautic S files). Take depth from `Depth`, not Z, which runs slightly off.

Traps:

| Value                              | Trap                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------- |
| Temperature                        | Kelvin. In the header, `Min` and `Max` are swapped, and count the time after surfacing |
| Pressure                           | Pascal                                                                      |
| `Samples[].Latitude` / `Longitude` | **Radians**                                                                 |
| `DiveRouteOrigin`                  | **Degrees**                                                                 |
| Tank pressure                      | Keeps reporting after surfacing, so the last reading isn't the end pressure |
| `DeviceInternalTemperature`        | The watch's temperature, not the water's                                    |

The [mapping notes in divejson-rs](https://github.com/michidk/divejson-rs/blob/main/docs/suunto-json-mapping.md)
add more, all seen in real Ocean files:

- Each sensor writes its own entries in `Samples`, up to a second out of order. Sort by `TimeISO8601`.
- `DiveTime` is time in the water. `Duration` runs from before the dive until recording stops.
- Tank pressures come as five numbered slots per entry, `null` where nothing is paired. The Ocean
  records no gas mix or tank size at all.
- The entry position is `DiveRouteOrigin`; `0, 0` means none. Satellite fixes come after surfacing, and
  the first can be 50 m or more out. Its error in metres, `EHPE`, is in a separate entry with the same
  time.
- The file holds no id for the dive.

`fixtures/` has made-up files with all of these, and with every field of the real exports described below.

Getting files out: per dive, from the app's export menu. Suunto's cloud API is
[not offered for personal use](https://apizone.suunto.com/faq). Unverified: whether the app's
account-wide data export includes the dive JSON, which would make the back catalogue one step.

**Checked against three real Ocean exports** (December 2026, watch software 2.51, no tank pod). They import as they are,
and everything above that they could show holds: the units, the swapped temperatures, `DiveRouteOrigin` in
degrees and satellite fixes in radians, five empty tank slots, no id. New from them:

- Depth comes every 10 seconds, temperature and route every second. A file is about 1.5 MB, and 0.35 MB once packed.
- `DepthAverage` and `Depth.Max` in the header can differ from the readings by up to 0.2 m, since the watch measures more
  often than it writes.
- The watch cools down after surfacing. In one file the header's lowest temperature was 0.7 °C below any reading from the dive,
  so the readings come first.
- `NoDecTime` is in seconds, stops at 6000, and is 0 at the surface. `DiveRouteDistance` is the way between all points of the
  route, up and down and the swim after surfacing included. A safety stop is `At Safety Stop` over and over, and ends with one active `Stop done`.
- Not read yet: time to surface with every depth, the fastest ascent, and `Feeling`, which may be the diver's own
  rating (#86).
- **No satellites before the dive** happens: such files have `0, 0` for the start, but fixes from 1 to 3 minutes after
  surfacing. The importer then goes back from the first fix by how far the route had come. In the files with both, that was within
  20 m of the start. Without a route there is no way back, so no position. Later
  fixes are more exact, but by then the diver has drifted and the route may have ended. One from more
  than 5 minutes after the route could be from a boat, and isn't used.
- `Z` is up to 2.6 m off `Depth`.

**Needed:** a real export with a tank pod. Until then tank pressure rests on the notes above.

Synthetic or trimmed Ocean samples exist in divejson-rs (MIT / Apache-2.0), but with the
`DiveRoute` samples removed.

## SSI: getting old dives out

| Route                                                                                            | Verdict                                                                                          |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| CSV download on the MySSI website                                                                | Official, but [reported to be missing most fields](https://github.com/gerardpuig/divessi-export) |
| **The app's own API**, as used by [divessi-export](https://github.com/gerardpuig/divessi-export) | **Recommended.** Gets everything the app has                                                     |
| Asking SSI for your data                                                                         | Slow; a fallback                                                                                 |
| Typing by hand                                                                                   | Always available                                                                                 |

The API is unofficial: SSI doesn't support it and may change it. Its terms couldn't be read from a cloud
session. The owner was told so and chose this route anyway.
It is one login and two or three read requests for your own data.

It takes the account password in the web address. So a [small script](../tools/README.md) that the
owner runs on their own computer saves the raw response to a file, for the app to import. The password
never goes to Bottom Time or into a Claude session. Saving the raw response matters because the
existing tool's CSV keeps only some of the fields.

The file is JSON: `format` (`bottom-time-ssi-export`), `version`, `exportedAt`, and `responses`, holding
each answer as it came under the name of its request, `get_divelog` and `get_wildlife_vars`. Only the
password and the sign-in token are taken out, should SSI repeat them.

Checked against a real export in December 2026. What `src/core/ssi.ts` does with it:

- **Every dive has an id,** `odin_user_log_id`, by which it is known again. Dates and times are local, and the time has no
  seconds.
- **Not given** is mostly `null`, an empty text or an empty list, but 0 for the rating, nitrox and the percentage of
  oxygen. So zero counts as not given everywhere, and so does a time of 00:00.
- **Numbers for what is chosen from a list.** The export also counts how often each was chosen, by name, in `logbook_stats`.
  Known from that: water is 4 for fresh and 5 for salt, entry 21 for shore and 22 for boat, current 6 for none, and dive type 24 for fun.
  The numbers for training dives haven't been seen.
  Current 7 for light and 8 for strong follow SSI's own order: both were chosen equally often, so the counts don't tell.
  There is also a "ripping" current, whose number hasn't been seen. Tanks are 19 for steel and 20 for aluminium, as learned elsewhere.
- **Not read, since the log has no place for it:** the surface (10 and 11, calm and moved), the body of water (13 ocean, 16 lake), and what was special
  (25 boat, 27 computer, 40 night; several with commas between).
- **A site** has a position, a country code, and two sets of names for where it is: SSI's own regions, and what a map
  said. Either can be empty, `null` or the word "undefined". The closest is taken, SSI's own first.
- **Buddies** come as a whole address book entry, with email, phone and date of birth. Only the names are kept.
- **Gear** is one free text. It counts as the suit if it sounds like one.
- The gas is only read when the dive is ticked as nitrox. Otherwise it may be air, or not filled in.
- Depth and temperature series stay unread, since none were filled in, but are kept: each dive keeps its own entry, its site,
  its animals and its buddies. Whatever nothing reads yet is kept once, with the smallest dive that is added
  from the file. Sites, animals and buddies that no dive mentions are left out.

## SSI: QR codes

A line of text, shown as a QR code. From
[suunto-to-ssi-qr](https://github.com/shaevitz/suunto-to-ssi-qr) (MIT, known to work):

```
dive;noid;dive_type:0;divetime:42;datetime:202605091435;depth_m:18.3;user_firstname:;user_lastname:;watertemp_c:26;watertemp_max_c:28
```

An [older code from 2019](https://groups.google.com/g/subsurface-divelog/c/VFrNahh8UAc) also carried
the dive site and conditions as SSI's own id numbers (`site:3314`, `var_weather_id:1`,
`var_entry_id:21`, `var_water_body_id:13`). The SSI export above includes site ids, so dives at sites
already in the owner's SSI log can share the site as well. In December 2026 the SSI app read the first form, and also with
`site:` added at the end, which filled in the dive site. Ours adds it when the dive, or another one at a site of that name nearby,
came from SSI. The number is read from the original that each import keeps, so it needs no field. The conditions haven't been tried.

- `datetime` is local time at the dive site. The reference tool uses the _viewer's_ time zone, which
  is wrong when a code is made at home after a trip. Ours must use the dive's own.
- The SSI app is reported to scan only with the live camera, not from a saved image, so a code has to
  be shown on a different screen from the phone scanning it.
- Depth and temperatures have one decimal, like the reference tool; whole temperatures have none.
- Temperatures that weren't recorded are left out, and the names stay empty, as in the working example. A code
  without temperatures hasn't been tried with the app yet.
- A code can't hold a depth profile.

## Maps

- **MapLibre GL JS** has had a globe since version 5; it becomes a flat map when zoomed in.
- **Street and coast map:** [OpenFreeMap](https://openfreemap.org), no key or usage limit.
- **Satellite:** [EOX Sentinel-2 cloudless](https://cloudless.eox.at/documentation/license), free for
  non-commercial use with credit. Recent years are CC BY-NC-SA. A pixel is 10 m, so it goes soft from
  about zoom 13. Sharper pictures of the whole world (Mapbox, MapTiler, Google) need an account and a
  key, and cost money past a free amount.
- **Land dots of the globe:** `src/web/globe/land-dots.json`, made from the 1:110m land of
  [Natural Earth](https://www.naturalearthdata.com) (public domain): rows 2.6 degrees apart
  from 58 south to 82 north, with a dot every 2.6 / cos(latitude) degrees, rounded so that a whole number goes
  round. They are about equally far apart everywhere, and kept where they fall on land.
- **Sea cells for the boat:** `src/web/globe/sea-cells.json`, which `tools/sea-cells.ts` makes from the 1:10m land of
  [Natural Earth](https://www.naturalearthdata.com) (public domain). Cells of half a degree whose middle is sea, for the way, and of a
  quarter of a degree with any sea in them, for getting in and out of bays. Narrow waters and canals are added in `sea.ts`. Checked
  against the coast lines between 40 places: land is touched at canals, at narrow waters and along coasts, nowhere else. Of the
  3,100 sites on a coast in our database of dive sites all but one, in Saint Petersburg, can be reached. So can 18 of the 1,165 inland.

## Dive sites

SSI's and PADI's lists of dive sites aren't open. What is, looked at in December 2026:

| Source | Sites | Verdict |
| --- | --- | --- |
| [OpenDiving Commons](https://github.com/opendiving/opendiving-commons) | 4,270 | **Used.** OpenStreetMap, Wikidata, US and Florida registers and divers' own. ODbL. Names and positions, each with its source. Refuses lists copied from agencies |
| OpenStreetMap and Wikidata directly | about 3,850 | The same sites, without places and countries |
| Other "open" lists on GitHub | up to 6,400 | Not opened. OpenDiving found one of that kind to be an agency's list under an open label |

It is thin in some well-known places: Sipadan and the German Channel in Palau are missing, and it says nothing
about which sites are well known. Anyone can add a site at [opendiving.app](https://opendiving.app).

Few wrecks and artificial reefs off most US states are in it. Where more could come from, looked at in December 2026:

| Source | What is in it | Verdict |
| --- | --- | --- |
| NOAA's list of wrecks (AWOIS), up to 2016 | 6,222 wrecks, 2,382 with a name. 444 of those have a position that the list calls good, such as the Andrea Doria and U-853, and only 14 of the 444 share a name with a site we have | **The best one, but withdrawn.** Coast Survey puts all data that it acquired itself [in the public domain](https://nauticalcharts.noaa.gov/data/data-licensing.html) (CC0). That page doesn't name this list, and says that what others gave it may have terms of its own. NOAA has [retired it](https://nauticalcharts.noaa.gov/data/wrecks-and-obstructions.html), and marks [a dataset of 2023](https://www.fisheries.noaa.gov/inport/item/70439) that joins it with the charts as retired too. We found no official download. The counts are from [a copy](https://services.arcgis.com/rD2ylXRs80UroD90/arcgis/rest/services/AWOIS_Wrecks_3D/FeatureServer/0) that a company put online without a word on its origin or terms. **Used** with the owner's say, for the 277 wrecks that NOAA's charts confirm: see [data/noaa-wrecks](../data/noaa-wrecks/README.md) |
| [NOAA's nautical charts](https://encdirect.noaa.gov/arcgis/rest/services/encdirect) (ENC Direct) | Nearly 18,000 entries for wrecks, some of them for the same one. 179 have a name, many of them fishing boats | Used only to check positions: hardly any names. NOAA points there instead of its list |
| [NOAA's artificial reefs](https://www.fisheries.noaa.gov/inport/item/54191) | Reefs from the states' lists | Not used. It names no licence, only "for coastal and ocean planning", and the lists belong to the states |
| The states' own lists | Reefs and wrecks with positions | Not used, except Florida's by way of OpenDiving Commons. North Carolina's credits a state office, and we found no licence to pass it on. The others weren't looked at |

The other names in NOAA's list would mislead: their positions are marked as less certain, or not at all.
The best place for the 277 is OpenDiving Commons, where others gain from them too.

## Reference images

- **Wildlife:** iNaturalist has species search and photos, each with its own licence. Many are
  all-rights-reserved, so filter to Creative Commons. Reported guideline is about 60 requests a minute.
- **Dive sites:** none. The app could look for one at Wikimedia Commons for a while, but the owner found next to nothing there, so that
  was dropped. No other source was both allowed and likely to know most sites (looked at in December 2026):
  - Openverse searches Flickr and Commons for open licences. Without a key it allows ten searches a day, and a key has to be kept secret
    on the server. We didn't see its answers.
  - Flickr gives keys only to paying members. PADI's terms forbid automated access without its consent. For SSI we found no way in.
    We know these from search results, not from reading their terms in full.
  - iNaturalist can be asked by position, but shows wildlife, mostly from the shore. Of 30 sites, 11 had nothing within 1 km.
- **How wildlife uses it** (`src/core/animals.ts`): the browser asks iNaturalist only when the owner looks an
  animal up, and the species they pick is kept on every dive that has that name then. Pictures are shown straight
  from iNaturalist's public store on Amazon, because keeping copies needs R2 (see architecture.md).
  Licences that forbid changes are left out, since small pictures are cropped.
- Always show the credit, and mark the image as a reference photo so it is never mistaken for one
  from the dive. Once there is somewhere to keep them, save a copy with author, licence and source link.
