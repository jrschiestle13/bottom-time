import { type Dive, type DiveFields, LICENCES, PHOTO_ADDRESS, type Species } from "./dive";
import { oldestFirst, plain } from "./logbook";
import { type Photo, photosOf } from "./photos";

/** An animal seen on one or more dives, going by its name. */
export interface Animal {
  key: string;
  name: string;
  /** What was chosen for any of its sightings. */
  species: Species | undefined;
  /** The latest first. */
  dives: Dive[];
}

/** The same animal, however it was capitalised. */
export const animalKey = (name: string) => plain(name).replace(/\s+/g, " ");

/** Everything ever seen, the most recently seen first. */
export function animalsIn(dives: Dive[]): Animal[] {
  const animals = new Map<string, Animal>();
  for (const dive of oldestFirst(dives).toReversed()) {
    for (const { name, species } of dive.wildlife ?? []) {
      const key = animalKey(name);
      const animal = animals.get(key);
      if (!animal) {
        animals.set(key, { key, name, species, dives: [dive] });
        continue;
      }
      animal.species ??= species;
      if (!animal.dives.includes(dive)) animal.dives.push(dive);
    }
  }
  return [...animals.values()];
}

/**
 * The animals in a photo, by the names its dive has for them. One that the dive doesn't list, or no longer, doesn't
 * count: what was seen is up to the dive.
 */
export function animalsOn({ animals = [] }: Photo, { wildlife = [] }: Dive): string[] {
  const tagged = new Set(animals.map(animalKey));
  return namesIn(wildlife).filter((name) => tagged.has(animalKey(name)));
}

/** The names of animals, each of them once. */
export const namesIn = (wildlife: DiveFields["wildlife"] = []): string[] => [
  ...new Map(wildlife.map(({ name }) => [animalKey(name), name])).values(),
];

/** The diver's own photos of each animal, by its key. The favourite comes first, and then those of the latest dive. */
export function photosByAnimal(dives: Dive[], photos: Photo[]): Map<string, Photo[]> {
  const tagged = photos.filter(({ animals }) => animals);
  const found = new Map<string, Photo[]>();
  for (const dive of oldestFirst(dives).toReversed()) {
    for (const photo of photosOf(dive, tagged)) {
      for (const key of animalsOn(photo, dive).map(animalKey)) {
        const others = found.get(key) ?? [];
        // A dive can be here by itself and as a part of another.
        if (!others.includes(photo)) found.set(key, [...others, photo]);
      }
    }
  }
  for (const [key, own] of found) {
    found.set(
      key,
      own.toSorted((a, b) => Number(isFavourite(b, key)) - Number(isFavourite(a, key))),
    );
  }
  return found;
}

export const isFavourite = ({ favouriteOf = [] }: Photo, key: string) => favouriteOf.includes(key);

/** The photos with this one as the favourite of an animal instead of any other, or with none if it isn't given. */
export const withFavourite = (photos: Photo[], key: string, id?: string): Photo[] =>
  photos.map((photo) => {
    if (photo.id !== id && !isFavourite(photo, key)) return photo;
    const { favouriteOf = [], ...rest } = photo;
    const now = [...favouriteOf.filter((one) => one !== key), ...(photo.id === id ? [key] : [])];
    return { ...rest, ...(now.length > 0 && { favouriteOf: now }) };
  });

/** The animals of a dive with a species chosen for one of them, or taken away. */
export function withSpecies(
  wildlife: DiveFields["wildlife"] = [],
  key: string,
  species: Species | undefined,
): NonNullable<DiveFields["wildlife"]> {
  return wildlife.map((animal) =>
    animalKey(animal.name) === key ? { name: animal.name, ...(species && { species }) } : animal,
  );
}

/** Animals seen before with a word that starts like this, for finishing the last line of a list. */
export function knownAnimals(animals: Animal[], list: string): string[] {
  const listed = list.split("\n").map(animalKey);
  const typed = listed.pop() ?? "";
  const query = typed.trim();
  if (query.length < 2) return [];
  return animals
    .filter(({ key }) => key !== query && !listed.includes(key) && ` ${key}`.includes(` ${query}`))
    .slice(0, 4)
    .map(({ name }) => name);
}

/** The list with its last line, the one being typed, replaced by a name, and room for the next. */
export const finishLast = (list: string, name: string) =>
  `${[...list.split("\n").slice(0, -1), name].join("\n")}\n`;

/** A species that iNaturalist suggests for a name. */
export interface Suggestion extends Species {
  /** Its common name, or the Latin one if it has none. */
  name: string;
}

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose =>
  typeof value === "object" && value !== null ? (value as Loose) : {};
const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Reads the answer of iNaturalist's species search. Pictures that may not be shown are left out. */
export function readSuggestions(answer: unknown): Suggestion[] {
  const { results } = object(answer);
  if (!Array.isArray(results)) return [];
  return results.flatMap((result): Suggestion[] => {
    const taxon = object(result);
    const latin = words(taxon.name);
    // Viruses are the ones without a group of their own.
    if (typeof taxon.id !== "number" || !latin || !words(taxon.iconic_taxon_name)) return [];
    const photo = readPhoto(object(taxon.default_photo));
    return [
      {
        taxonId: taxon.id,
        name: words(taxon.preferred_common_name) || latin,
        latin,
        ...(photo && { photo }),
      },
    ];
  });
}

function readPhoto(photo: Loose): Species["photo"] {
  const code = words(photo.license_code).toUpperCase().replace("-", " ");
  const licence = LICENCES.find((known) => known === code);
  const url = words(photo.medium_url);
  // "(c) Someone, some rights reserved (CC BY), uploaded by Someone", or without the first name.
  const credit = words(photo.attribution).replace(/\s+/g, " ");
  const [, author, sender] =
    /^(?:\(c\) (.+?), )?(?:some|no) rights reserved(?:.*?, uploaded by (.+))?/.exec(credit) ?? [];
  // Some come in the uploader's own language: the name, and then the rights up to the licence.
  const [, other] = /^\(c\) (.+)[,，][^,，(（]*[(（]?CC(?: BY|0)/.exec(credit) ?? [];
  const by = author ?? sender ?? other ?? credit;
  return licence && PHOTO_ADDRESS.test(url) && by ? { url, by, licence } : undefined;
}
