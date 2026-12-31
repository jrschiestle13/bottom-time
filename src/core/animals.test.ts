import { describe, expect, it } from "vitest";
import {
  animalsIn,
  animalsOn,
  finishLast,
  knownAnimals,
  photosByAnimal,
  readSuggestions,
  withFavourite,
  withSpecies,
} from "./animals";
import { type Dive, type DiveFields, diveFieldsSchema, type Species } from "./dive";
import type { Photo } from "./photos";

const dive = (id: string, date: string, wildlife?: DiveFields["wildlife"]): Dive => {
  const fields: DiveFields = { date, ...(wildlife && { wildlife }) };
  return { id, version: 1, stored: { id, version: 1, fields, sources: [] }, ...fields };
};
const turtle: Species = {
  taxonId: 39665,
  latin: "Chelonia mydas",
  photo: {
    url: "https://inaturalist-open-data.s3.amazonaws.com/photos/1/medium.jpg",
    by: "Someone",
    licence: "CC BY",
  },
};

describe("animals", () => {
  const dives = [
    dive("a", "2020", [{ name: "Green turtle", species: turtle }, { name: "Some kind of ray" }]),
    dive("b", "2022", [{ name: "green  Turtle" }, { name: "Green turtle" }]),
    dive("c", "2021"),
  ];

  it("collects what was seen by name, with the dives it was seen on", () => {
    expect(animalsIn(dives).map(({ name, dives }) => [name, dives.map(({ id }) => id)])).toEqual([
      ["green  Turtle", ["b", "a"]],
      ["Some kind of ray", ["a"]],
    ]);
  });

  it("have the photos they are tagged in, those of the latest dive first", () => {
    const photo = (id: string, of: string, ...animals: string[]): Photo => ({
      id,
      dive: of,
      width: 1,
      height: 1,
      animals,
    });
    const photos = [
      photo("1", "a", "green turtle", "Some kind of ray"),
      photo("2", "b", "Green turtle"),
      // Not seen on that dive.
      photo("3", "b", "Some kind of ray"),
      photo("4", "gone", "Green turtle"),
    ];
    const found = [...photosByAnimal(dives, photos)];
    expect(found.map(([key, own]) => [key, own.map(({ id }) => id)])).toEqual([
      ["green turtle", ["2", "1"]],
      ["some kind of ray", ["1"]],
    ]);
    const order = (all: Photo[]) =>
      photosByAnimal(dives, all)
        .get("green turtle")
        ?.map(({ id }) => id);
    const chosen = withFavourite(photos, "green turtle", "1");
    expect(order(chosen)).toEqual(["1", "2"]);
    expect(order(withFavourite(chosen, "green turtle", "2"))).toEqual(["2", "1"]);
    expect(withFavourite(chosen, "green turtle")).toEqual(photos);
    // It isn't tagged with that one.
    expect(order(withFavourite(photos, "green turtle", "3"))).toEqual(["2", "1"]);
    expect(animalsOn(photo("1", "a", "SOME kind of ray"), dives[0] as Dive)).toEqual([
      "Some kind of ray",
    ]);
  });

  it("knows a species for every sighting once it was chosen for one", () => {
    expect(animalsIn(dives)[0]?.species).toEqual(turtle);
    expect(animalsIn(dives)[1]?.species).toBeUndefined();
  });

  it("sets and clears a species without touching the name or other animals", () => {
    const wildlife = [{ name: "GREEN turtle" }, { name: "Ray", species: turtle }];
    const set = withSpecies(wildlife, "green turtle", turtle);
    expect(set).toEqual([{ name: "GREEN turtle", species: turtle }, wildlife[1]]);
    expect(diveFieldsSchema.safeParse({ wildlife: set }).success).toBe(true);
    expect(withSpecies(set, "green turtle", undefined)).toEqual(wildlife);
  });

  it("finishes a name from any of its words", () => {
    const animals = animalsIn(dives);
    expect(knownAnimals(animals, "tur")).toEqual(["green  Turtle"]);
    expect(knownAnimals(animals, "ray")).toEqual(["Some kind of ray"]);
    expect(knownAnimals(animals, "urt")).toEqual([]);
    expect(knownAnimals(animals, "Green Turtle")).toEqual([]);
    expect(knownAnimals(animals, "Seahorse\ntur")).toEqual(["green  Turtle"]);
    expect(knownAnimals(animals, "Green turtle\ntur")).toEqual([]);
    expect(finishLast("Seahorse\ntur", "Green turtle")).toBe("Seahorse\nGreen turtle\n");
  });
});

describe("species suggestions", () => {
  const photo = (
    license_code: string | null,
    attribution = "(c) A. Diver, some rights reserved",
  ) => ({
    license_code,
    attribution,
    medium_url: "https://inaturalist-open-data.s3.amazonaws.com/photos/12/medium.jpeg",
  });
  const read = (default_photo: unknown) =>
    readSuggestions({
      results: [{ id: 7, name: "Pterois", iconic_taxon_name: "Animalia", default_photo }],
    })[0];

  it("reads names, credit and licence", () => {
    const answer = {
      results: [
        {
          id: 47280,
          name: "Pterois volitans",
          preferred_common_name: "Common Lionfish",
          iconic_taxon_name: "Actinopterygii",
          default_photo: photo("cc-by-nc-sa"),
        },
        { id: 1, name: "Some virus", iconic_taxon_name: null },
      ],
    };
    expect(readSuggestions(answer)).toEqual([
      {
        taxonId: 47280,
        name: "Common Lionfish",
        latin: "Pterois volitans",
        photo: { url: photo("").medium_url, by: "A. Diver", licence: "CC BY-NC-SA" },
      },
    ]);
  });

  it("names whoever a picture is by, also when it is given away", () => {
    const by = (credit: string) => read(photo("cc0", credit))?.photo?.by;
    expect(by("no rights reserved, uploaded by A. Diver")).toBe("A. Diver");
    expect(by("(c) A. Diver, no rights reserved (CC0), uploaded by Someone")).toBe("A. Diver");
    expect(by("A. Diver")).toBe("A. Diver");
    expect(by("(c)\n A. Diver, some rights reserved (CC BY)")).toBe("A. Diver");
    expect(by("(c) A. Diver, osa oikeuksista pidätetään (CC BY)")).toBe("A. Diver");
    expect(by("(c) Diver, A., osa oikeuksista pidätetään (CC BY), lähettänyt B")).toBe("Diver, A.");
    expect(by("(c) A. Diver，保留部分权利（CC BY-NC）, 由 A. Diver 上传")).toBe("A. Diver");
    expect(by("(c) A. Diver，保留部分权利（CC BY）")).toBe("A. Diver");
    expect(by("(c) A. Diver，保留部份權利CC BY")).toBe("A. Diver");
    expect(by("(c) CC Diver，保留部分权利（CC BY）, 由 CC Diver 上传")).toBe("CC Diver");
  });

  it("leaves out pictures that may not be shown, but keeps the species", () => {
    for (const licence of [null, "", "cc-by-nd", "cc-by-nc-nd", "c"]) {
      expect(read(photo(licence))).toEqual({ taxonId: 7, name: "Pterois", latin: "Pterois" });
    }
    expect(
      read({ ...photo("cc-by"), medium_url: "https://example.com/1.jpg" })?.photo,
    ).toBeUndefined();
    expect(read(photo("cc-by", ""))?.photo).toBeUndefined();
    expect(read(null)?.photo).toBeUndefined();
    expect(read(photo("cc0", "no rights reserved"))?.photo?.licence).toBe("CC0");
  });

  it("makes nothing of an answer in another form", () => {
    for (const answer of [null, [], "x", {}, { results: 1 }, { results: [null, {}, { id: 1 }] }]) {
      expect(readSuggestions(answer)).toEqual([]);
    }
  });
});
