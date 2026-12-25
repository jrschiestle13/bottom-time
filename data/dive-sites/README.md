# Dive sites

`sites.tsv` holds the dive sites that Bottom Time suggests while you type: 4,265 of them, with their names,
where they are and their positions. **None of it is for navigation.**

They come from [OpenDiving Commons](https://github.com/opendiving/opendiving-commons), as of 20 December 2026
(commit `1794e893`). Changed here: one line for each site, five decimals, some names shortened, countries named as divers
name them, and five sites left out: four that were there twice, and one
that is among the wrecks. Depths, the type of water, and the source and licence of each
single site are left out too, so look those up there.

More wrecks in the United States come from a table of their own: see [noaa-wrecks](../noaa-wrecks/README.md).

## Licence

**This folder is not under the MIT licence of the rest.** The table is a database under the
[Open Database License 1.0](LICENSE). You may use, share and change it, if you give the credit below and
share your version of the database under the same licence.

## Credit

© OpenDiving Commons contributors, [© OpenStreetMap contributors](https://osm.org/copyright). With data from:

- [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing), CC0 1.0
- [NOAA Florida Keys National Marine Sanctuary](https://floridakeys.noaa.gov/mbuoy/) and
  [NOAA Thunder Bay National Marine Sanctuary](https://thunderbay.noaa.gov/), public domain
- [Florida Fish and Wildlife Conservation Commission (FWC-FWRI)](https://github.com/opendiving/opendiving-commons/tree/main/sources/fwc-artificial-reefs),
  public domain, with [its metadata](fwc-metadata.xml), which has to go along with it

## A newer copy, or a missing site

Sites are added and corrected in [OpenDiving Commons](https://opendiving.app). To bring in what is new:

```bash
git clone --depth 1 https://github.com/opendiving/opendiving-commons ../opendiving-commons
```

```bash
node tools/dive-sites.ts ../opendiving-commons
```

Then change the date, commit and number above.
