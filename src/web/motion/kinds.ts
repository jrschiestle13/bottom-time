import type { Dive } from "../../core/dive";

type Pen = CanvasRenderingContext2D;

/** What can swim through a profile. Seen from the side, heading right. Its size is in pixels. */
export interface Kind {
  name: string;
  long: number;
  high: number;
  /** The middle of its drawing, if that isn't at 0. */
  middle?: [x: number, y: number];
  /** In pixels a second. */
  speed: number;
  /** The fewest and the most that come together. */
  group: [number, number];
  /** Where between the surface and the seabed it likes to be, from 0 to 1. */
  level: [number, number];
  /** Its outline. */
  body: string;
  /** What beats, such as a flipper, and the height where it is joined on. */
  wing?: { path: string; joint: number };
  /** Whether it looks the same from all sides, so that it has no need to turn. */
  isRound?: boolean;
  /** Beats a second of its tail or wings. A fast one is never large. */
  beat: number;
  /** What doesn't keep one shape. Instead of the body. */
  draw?: (pen: Pen, stroke: number) => void;
}

const fish = { beat: 1.3, group: [1, 2], level: [0.25, 0.65] } satisfies Partial<Kind>;

/** Plain small fish, which are there on any dive. */
export const SMALL: Kind = {
  ...fish,
  name: "small fish",
  long: 24,
  high: 10,
  speed: 46,
  group: [1, 6],
  level: [0.2, 0.6],
  body: "M10 0C6 -5 -2 -4.6 -7 -.8L-12 -5L-10.5 0L-12 5L-7 .8C-2 4.6 6 5 10 0Z",
};

/** An eel is a ribbon that bends. */
const eel = (pen: Pen, stroke: number) => {
  const bend = (at: number) => Math.sin(at * 8 - stroke) * (2 + at * 6);
  const wide = (at: number) => 4.6 * Math.min(1, at * 9 + 0.45) * (1 - at) ** 0.45;
  const steps = Array.from({ length: 31 }, (_, index) => index / 30);
  pen.beginPath();
  for (const at of steps) pen.lineTo(40 - at * 80, bend(at) - wide(at));
  for (const at of steps.toReversed()) pen.lineTo(40 - at * 80, bend(at) + wide(at));
  pen.fill();
};

const jellyfish = (pen: Pen, stroke: number) => {
  const open = 1 + Math.sin(stroke) * 0.12;
  pen.beginPath();
  pen.moveTo(-14 * open, 0);
  pen.bezierCurveTo(-14 * open, -11, -8, -17, 0, -17);
  pen.bezierCurveTo(8, -17, 14 * open, -11, 14 * open, 0);
  for (const x of [9, 3, -3, -9]) pen.quadraticCurveTo((x + 2.5) * open, 3, (x - 1) * open, 0);
  pen.fill();
  pen.lineWidth = 1.6;
  pen.lineCap = "round";
  for (const x of [-9, -3, 3, 9]) {
    pen.beginPath();
    pen.moveTo(x * open, 1);
    const sway = (down: number) => x * open + Math.sin(stroke - down * 0.16 + x) * down * 0.14;
    for (let down = 4; down <= 24 - Math.abs(x) * 0.6; down += 4) pen.lineTo(sway(down), down);
    pen.stroke();
  }
};

/**
 * What shows up because it was seen, by the words of the diver or the scientific name of the species that was chosen.
 * The first that fits counts, so a whale shark is a shark. What doesn't swim, such as a crab, isn't here.
 */
const SEEN: { words: RegExp; latin: RegExp; kind: Kind }[] = [
  {
    words: /sharks?\b|hammerhead|wobbegong/i,
    latin:
      /^(Carchar|Triaenodon|Ginglymostoma|Nebrius|Sphyrna|Rhincodon|Galeocerdo|Stegostoma|Negaprion|Prionace|Scyliorhinus|Triakis|Heterodontus|Squatina|Orectolobus|Eucrossorhinus|Notorynchus|Alopias|Isurus|Cetorhinus)/i,
    kind: {
      name: "shark",
      long: 120,
      high: 50,
      speed: 44,
      group: [1, 1],
      level: [0.35, 0.7],
      beat: 0.5,
      body: "M60 -1C52 -8 36 -11 18 -11L8 -24C4 -26 2 -25 2 -22L0 -10C-14 -9 -28 -6 -40 -3L-58 -20C-60 -20 -60 -18 -59 -16L-51 0L-56 9C-55 11 -53 10 -51 8L-41 2C-34 4 -26 6 -18 7L-24 13L-10 8C-2 9 8 9 16 9L4 22C4 24 7 24 10 22L30 8C42 7 54 4 60 -1Z",
    },
  },
  {
    words: /\bturtles?\b/i,
    latin: /^(Chelonia|Eretmochelys|Caretta|Lepidochelys|Dermochelys|Natator)\b/i,
    kind: {
      name: "turtle",
      long: 72,
      high: 50,
      middle: [0, 3],
      speed: 26,
      group: [1, 1],
      level: [0.25, 0.6],
      beat: 0.35,
      body: "M22 -4C16 -14 2 -18 -10 -14C-20 -11 -27 -4 -30 2C-22 7 8 9 20 5C24 8 32 8 36 3C38 -2 34 -7 29 -7C26 -7 24 -6 22 -4ZM-22 3L-35 11C-31 14 -24 12 -15 6Z",
      wing: { path: "M15 3C13 12 5 22 -8 28C-11 26 -8 21 -5 17C-1 12 2 7 4 3Z", joint: 3 },
    },
  },
  {
    words: /\b(mantas?|mobulas?|devil ?rays?)\b/i,
    latin: /^(Mobula|Manta)\b/i,
    kind: {
      name: "manta",
      long: 86,
      high: 64,
      middle: [-3, 0],
      speed: 34,
      group: [1, 2],
      level: [0.3, 0.65],
      beat: 0.3,
      body: "M34 1C26 -7 8 -8 -8 -4L-20 -1.5L-46 2L-20 3C-6 9 16 10 28 5L40 8L39 4Z",
      wing: { path: "M24 0C18 -14 4 -27 -14 -32C-9 -20 -9 -9 -14 0Z", joint: 0 },
    },
  },
  {
    words: /\b(stingrays?|rays?|skates?)\b/i,
    latin:
      /^(Aetobatus|Dasyatis|Hypanus|Neotrygon|Taeniur|Urobatis|Urolophus|Rhinoptera|Myliobatis|Torpedo|Bathytoshia|Pateobatis|Himantura|Raja)/i,
    kind: {
      name: "ray",
      long: 112,
      high: 60,
      middle: [-22, 0],
      speed: 34,
      group: [1, 2],
      level: [0.4, 0.75],
      beat: 0.35,
      body: "M34 2C26 -6 8 -7 -8 -3L-30 -1L-78 3L-30 3C-12 8 20 9 34 2Z",
      wing: { path: "M22 0C15 -14 2 -26 -13 -30C-10 -18 -12 -8 -18 0Z", joint: 0 },
    },
  },
  {
    words: /\b(dolphins?|porpoises?)\b/i,
    latin: /^(Tursiops|Stenella|Delphinus|Lagenorhynchus|Phocoena|Grampus|Steno)\b/i,
    kind: {
      name: "dolphin",
      long: 116,
      high: 45,
      speed: 78,
      group: [1, 2],
      level: [0.2, 0.5],
      beat: 0.7,
      body: "M58 3L46 0C38 -9 24 -12 10 -12L-2 -23C-4 -20 -4 -15 -4 -11C-18 -8 -32 -3 -42 2L-58 -3C-56 3 -53 6 -50 7C-54 10 -55 14 -54 18L-40 8C-26 10 -10 12 6 11L0 22C8 20 15 15 18 10C30 9 40 8 47 6Z",
    },
  },
  {
    words: /\b(whales?|orcas?)\b/i,
    latin: /^(Megaptera|Balaenoptera|Physeter|Orcinus|Eschrichtius|Eubalaena|Globicephala)\b/i,
    kind: {
      name: "whale",
      long: 188,
      high: 60,
      middle: [0, 12],
      speed: 26,
      group: [1, 1],
      level: [0.35, 0.6],
      beat: 0.2,
      body: "M90 4C84 -8 60 -18 30 -18C8 -18 -20 -14 -34 -10L-40 -15L-44 -8C-58 -4 -70 -1 -78 0L-98 -9C-96 0 -92 4 -86 5C-92 9 -94 14 -94 19L-74 8C-50 14 -10 20 20 20L0 42C14 40 30 32 40 19C64 19 86 14 90 4Z",
    },
  },
  {
    words: /\b(seals?|sea ?lions?)\b/i,
    latin: /^(Zalophus|Phoca|Halichoerus|Arctocephalus|Otaria|Neophoca|Eumetopias|Mirounga)\b/i,
    kind: {
      name: "seal",
      long: 100,
      high: 34,
      middle: [0, 5],
      speed: 60,
      group: [1, 2],
      level: [0.2, 0.6],
      beat: 0.6,
      body: "M46 -4C42 -11 34 -12 29 -8C16 -12 0 -12 -14 -7C-24 -4 -32 0 -38 1L-54 -6C-52 0 -50 2 -46 4C-51 7 -53 10 -53 13L-36 7C-24 10 -10 12 4 10L-4 22C6 22 14 16 18 9C28 7 42 6 46 -4Z",
    },
  },
  {
    words: /\b(morays?|eels?)\b/i,
    latin: /^(Gymnothorax|Echidna|Muraena|Conger|Myrichthys|Enchelycore|Rhinomuraena|Anguilla)\b/i,
    kind: {
      name: "eel",
      long: 80,
      high: 24,
      speed: 24,
      group: [1, 1],
      level: [0.6, 0.85],
      beat: 0.7,
      body: "",
      draw: eel,
    },
  },
  {
    words: /\b(octopus(es)?|octopi)\b/i,
    latin: /^(Octopus|Callistoctopus|Amphioctopus|Hapalochlaena|Enteroctopus|Thaumoctopus)\b/i,
    kind: {
      name: "octopus",
      long: 68,
      high: 30,
      speed: 28,
      group: [1, 1],
      level: [0.6, 0.85],
      beat: 0.5,
      body: "M26 -2C26 -12 14 -16 4 -12C0 -10 -4 -7 -6 -6C-16 -12 -28 -12 -38 -8C-30 -8 -22 -6 -16 -2C-26 -4 -34 -2 -42 2C-32 0 -24 1 -17 3C-26 5 -32 9 -36 14C-28 9 -18 8 -8 7C0 12 10 12 17 9C23 7 26 3 26 -2Z",
    },
  },
  {
    words: /\b(squids?|cuttle ?fish)\b/i,
    latin: /^(Sepi|Loligo|Doryteuthis|Dosidicus|Metasepia)/i,
    kind: {
      name: "squid",
      long: 76,
      high: 24,
      speed: 36,
      group: [1, 4],
      level: [0.2, 0.55],
      beat: 0.8,
      body: "M34 0C28 -5 24 -8 18 -12C12 -12 8 -9 2 -8L-10 -6C-16 -6 -18 -4 -20 -3L-40 -7L-26 -1L-42 1L-26 2L-38 8L-20 4C-17 5 -14 6 -10 6L2 8C8 9 12 12 18 12C24 8 28 5 34 0Z",
    },
  },
  {
    words: /jelly|\bmedusas?\b/i,
    latin: /^(Aurelia|Cassiopea|Pelagia|Cyanea|Chrysaora|Mastigias|Rhizostoma|Cotylorhiza)\b/i,
    kind: {
      name: "jellyfish",
      isRound: true,
      long: 32,
      high: 42,
      middle: [0, 4],
      speed: 13,
      group: [1, 4],
      level: [0.2, 0.6],
      beat: 0.45,
      body: "",
      draw: jellyfish,
    },
  },
  {
    words: /\bsea ?horses?\b/i,
    latin: /^Hippocampus\b/i,
    kind: {
      name: "seahorse",
      long: 26,
      high: 56,
      speed: 11,
      group: [1, 2],
      level: [0.55, 0.8],
      beat: 0.4,
      body: "M8 -19L18 -16L18 -13L8 -13C10 -7 12 -2 9 5C6 11 1 14 1 19C1 23 5 24 6 21C9 23 7 28 2 28C-5 28 -7 21 -4 14C-3 10 -5 8 -8 6C-10 3 -9 0 -6 -1C-6 -6 -4 -10 -2 -14C-5 -17 -4 -22 -1 -24L0 -28L3 -25C7 -25 9 -22 8 -19Z",
    },
  },
  {
    words: /\b(barracudas?|needle ?fish|trumpet ?fish|cornet ?fish|wahoo)(es)?\b/i,
    latin: /^(Sphyraena|Aulostomus|Fistularia|Tylosurus|Acanthocybium)\b/i,
    kind: {
      ...fish,
      name: "barracuda",
      long: 88,
      high: 20,
      speed: 50,
      group: [1, 3],
      level: [0.15, 0.5],
      beat: 0.8,
      body: "M44 1L30 -4C16 -6 4 -5 -6 -5L-10 -10L-14 -4.5C-22 -4 -28 -3 -33 -1.5L-44 -9L-40 0L-44 9L-33 1.5C-28 3 -22 4 -14 4.5L-11 9L-6 5C8 6 20 6 30 5Z",
    },
  },
  {
    words: /\blion ?fish(es)?\b/i,
    latin: /^(Pterois|Dendrochirus)\b/i,
    kind: {
      ...fish,
      name: "lionfish",
      long: 52,
      high: 46,
      speed: 18,
      level: [0.5, 0.8],
      beat: 0.5,
      body: "M24 2C20 -4 15 -7 10 -8L9 -22L6 -9L2 -24L0 -9L-5 -23L-6 -8L-12 -19L-11 -6L-16 -3L-26 -8L-24 1L-26 9L-16 4L-12 7L-20 17L-7 9L-13 21L-1 10L-4 22L5 10L5 20L10 9C16 8 21 6 24 2Z",
    },
  },
  {
    words: /puffer|porcupine ?fish|balloon ?fish|burr ?fish|box ?fish|cow ?fish|trunk ?fish/i,
    latin:
      /^(Diodon|Arothron|Canthigaster|Sphoeroides|Ostracion|Lactophrys|Chilomycterus|Lactoria)\b/i,
    kind: {
      ...fish,
      name: "pufferfish",
      long: 41,
      high: 26,
      speed: 24,
      beat: 1.6,
      body: "M18 1C16 -8 8 -13 -1 -12C-9 -11 -13 -6 -15 -2L-23 -6L-22 1L-23 7L-15 4C-11 11 -4 14 3 12C11 11 16 7 18 1Z",
    },
  },
  {
    words: /\bangel ?fish/i,
    latin:
      /^(Pomacanthus|Holacanthus|Pygoplites|Centropyge|Chaetodontoplus|Genicanthus|Apolemichthys)\b/i,
    kind: {
      ...fish,
      name: "angelfish",
      long: 34,
      high: 46,
      speed: 32,
      body: "M13 1C10 -7 3 -11 -4 -12C-8 -15 -14 -20 -20 -21C-16 -15 -13 -9 -12 -4L-18 -6L-17 1L-18 8L-12 6C-13 11 -16 17 -20 23C-14 22 -8 17 -4 14C3 13 10 9 13 1Z",
    },
  },
  {
    words: /\b(butterfly ?fish|banner ?fish|moorish idols?)/i,
    latin: /^(Chaetodon|Heniochus|Forcipiger|Zanclus|Hemitaurichthys|Prognathodes)\b/i,
    kind: {
      ...fish,
      name: "butterflyfish",
      long: 30,
      high: 26,
      speed: 34,
      group: [2, 3],
      body: "M15 1L9 -2C7 -9 4 -12 -1 -12C-6 -13 -9 -9 -10 -4L-15 -6L-14 1L-15 7L-10 5C-8 10 -5 13 0 12C5 11 8 7 9 3Z",
    },
  },
  {
    words: /\b(jacks?|trevally|tunas?|mackerel|amberjacks?|snappers?|fusiliers?)\b/i,
    latin: /^(Caranx|Seriola|Thunnus|Carangoides|Scomber|Lutjanus|Caesio|Gnathanodon|Ocyurus)\b/i,
    kind: {
      ...fish,
      name: "jack",
      long: 52,
      high: 24,
      speed: 62,
      group: [3, 6],
      level: [0.2, 0.5],
      body: "M24 0C17 -7 6 -9 0 -8L-3 -12L-5 -7C-11 -5 -15 -2 -18 -1L-28 -11L-24 0L-28 11L-18 1C-14 3 -9 5 -5 7L-3 11L1 8C8 9 17 7 24 0Z",
    },
  },
  {
    words: /\b(groupers?|sea ?bass|(rock ?)?cod|sweetlips|humphead|napoleon)\b/i,
    latin:
      /^(Epinephelus|Mycteroperca|Cephalopholis|Cheilinus|Plectropomus|Plectorhinchus|Gadus)\b/i,
    kind: {
      ...fish,
      name: "grouper",
      long: 61,
      high: 34,
      speed: 28,
      group: [1, 1],
      level: [0.45, 0.8],
      beat: 0.7,
      body: "M30 2C24 -6 14 -11 4 -12L0 -17C-6 -17 -12 -14 -16 -9L-20 -5L-29 -8C-31 -3 -31 4 -29 9L-20 5C-14 9 -8 11 -3 12L-6 17L3 13C14 12 24 9 30 2Z",
    },
  },
  {
    words: /\b(parrot ?fish|trigger ?fish|surgeon ?fish|tangs?|sergeant|hogfish)(es)?\b/i,
    latin: /^(Scarus\b|Sparisoma|Chlorurus|Bolbometopon|Balist|Acanthurus|Zebrasoma|Naso|Odonus)/i,
    kind: {
      ...fish,
      name: "parrotfish",
      long: 50,
      high: 21,
      speed: 40,
      group: [1, 3],
      body: "M24 1C20 -7 11 -10 2 -10C-6 -11 -12 -8 -17 -3L-26 -9L-23 0L-26 9L-17 4C-11 8 -4 10 4 9C12 9 20 6 24 1Z",
    },
  },
];

/** The last word says what it is: "turtle grass" is no turtle, and "coral grouper" is a grouper. */
const OTHER =
  /\b(crabs?|shrimps?|gob(y|ies)|blenn(y|ies)|grass(es)?|weeds?|eggs?|cases?|sponges?|corals?|anemones?|slugs?|nudibranchs?|suckers?|jack ?-?knife ?-?(fish(es)?)?)\W*$/i;
/** What stands between two animals in one line. */
const BETWEEN = /[,;&+/()]|\b(?:and|with|near|on|in|under|by|at)\b/i;

const named = (name: string) =>
  name
    .split(BETWEEN)
    .flatMap((part) =>
      OTHER.test(part) ? [] : (SEEN.find(({ words }) => words.test(part)) ?? []),
    );

/** What was seen on a dive that can swim through its water, each kind once. */
export function kindsIn(wildlife: Dive["wildlife"] = []): Kind[] {
  const kinds = wildlife.flatMap(({ name, species }) => {
    // What the species is called counts for more than a diver's own word for it. Few species are listed above, so for the
    // others that word still tells.
    const latin = species?.latin;
    const found = latin && SEEN.find((one) => one.latin.test(latin));
    return (found ? [found] : named(name)).map(({ kind }) => kind);
  });
  return [...new Set(kinds)];
}

/** Outlines are made once, when they are first drawn. */
const made = new Map<string, Path2D>();
const outline = (path: string) => {
  const found = made.get(path) ?? new Path2D(path);
  made.set(path, found);
  return found;
};

/** Draws one around 0, and may leave the pen moved. A stroke is a whole beat every 2 pi. */
export function drawKind(pen: Pen, { body, wing, draw, middle = [0, 0] }: Kind, stroke: number) {
  pen.translate(-middle[0], -middle[1]);
  if (draw) return draw(pen, stroke);
  const beat = Math.sin(stroke);
  pen.save();
  // The tail swings towards us and away.
  if (!wing) pen.scale(1 + beat * 0.05, 1);
  pen.fill(outline(body));
  pen.restore();
  if (!wing) return;
  pen.save();
  pen.translate(0, wing.joint);
  pen.scale(1, 0.15 + 0.85 * beat);
  pen.translate(0, -wing.joint);
  pen.fill(outline(wing.path));
  pen.restore();
}
