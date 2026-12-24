import { z } from "zod";
import {
  type Dive,
  type DiveFields,
  type DiveKey,
  diveFieldsSchema,
  FIELD_KEYS,
  tankSchema,
} from "./dive";

/** Where a dive can be imported from. */
export const sourceKindSchema = z.enum(["suunto", "ssi"]);
export type SourceKind = z.infer<typeof sourceKindSchema>;

/**
 * Ids are made by whoever adds something, so that adding it again after a lost answer is safe. The
 * words refused are addresses of their own: a dive with one of them for an id couldn't be reached.
 */
export const idSchema = z.string().regex(/^(?!(new|add|compare|place|regroup)$)[\w-]{1,64}$/);

/**
 * Limits what the fields take as text. A dive and its imports leave the database as one text, which D1
 * limits to 2 MB: one dive over that would keep the whole log from opening.
 */
export const shorterThan = (characters: number) =>
  [
    (fields: object) => JSON.stringify(fields).length <= characters,
    "There is too much text in this dive.",
  ] as const;

/** One import attached to a dive, without its files. */
export const sourceSchema = z.strictObject({
  id: idSchema,
  kind: sourceKindSchema,
  /** The same for the same dive every time it is imported. */
  key: z.string().min(1).max(200),
  fields: diveFieldsSchema.refine(...shorterThan(64_000)),
});
export type Source = z.infer<typeof sourceSchema>;
/** What an importer reads. It gets its id when it is added to the log. */
export type FoundSource = Omit<Source, "id">;

/** The same for the same dive from the same place, and for nothing else. */
export const sourceName = ({ kind, key }: Pick<Source, "kind" | "key">) => `${kind} ${key}`;

/** Compressed with gzip and written as base64, which is how the database keeps it. */
const packedSchema = z
  .string()
  .min(1)
  .max(6_000_000)
  .regex(/^[A-Za-z0-9+/]*={0,2}$/);

/** The larger parts of an import, which are only fetched when they are needed. */
export const sourceFilesSchema = z.strictObject({
  /** The file as it was imported, or the dive's part of one that holds many. */
  original: packedSchema,
  /** What `seriesSchema` describes, if there was any. */
  series: packedSchema.optional(),
});
export type SourceFiles = z.infer<typeof sourceFilesSchema>;

/** One a second for two days. More would be too much to draw. */
const MOST_READINGS = 200_000;

/**
 * A list of numbers. It stops at the first wrong one: Zod's own list keeps a complaint about each, which
 * takes all the memory there is when there are millions.
 */
const listOf = (accepts: (value: number) => boolean) =>
  z.custom<number[]>(
    (list) =>
      Array.isArray(list) &&
      list.length <= MOST_READINGS &&
      list.every((value) => Number.isFinite(value) && accepts(value)),
  );
const anyNumber = () => true;
const secondsSchema = listOf((second) => second >= 0).refine((seconds) =>
  seconds.every((second, index) => second >= (seconds[index - 1] ?? 0)),
);

const sameLength = (...lists: number[][]) => new Set(lists.map((list) => list.length)).size === 1;

/** Readings over time. Both lists are equally long; seconds count from the start of the dive. */
const readingsOf = (accepts: (value: number) => boolean) =>
  z
    .strictObject({ seconds: secondsSchema, values: listOf(accepts) })
    .refine(({ seconds, values }) => sameLength(seconds, values));
export type Readings = z.infer<ReturnType<typeof readingsOf>>;

/** Nobody has dived deeper than 332 m, and a sensor can read a little above the surface. */
export const isDepth = (meters: number) => meters >= -10 && meters <= 500;
/** Farther than anyone swims, or a scooter pulls. */
export const LONGEST_ROUTE = 20_000;
/** How far a route goes from where it started. */
export const isRoute = (meters: number) => Math.abs(meters) <= LONGEST_ROUTE;

/**
 * Every reading an import had, in the app's own units. Checked when it is shown, because it is stored
 * packed: a damaged backup mustn't take the page down.
 */
export const seriesSchema = z.strictObject({
  depthMeters: readingsOf(isDepth).optional(),
  temperatureCelsius: readingsOf(anyNumber).optional(),
  /** One for each tank with a transmitter, in the same order as the dive's tanks. */
  tankBar: z
    .custom<unknown[]>((tanks) => Array.isArray(tanks) && tanks.length <= 20)
    .pipe(z.array(readingsOf(anyNumber)))
    .optional(),
  /** Metres from the dive's position, as estimated by the watch. */
  route: z
    .strictObject({ seconds: secondsSchema, east: listOf(isRoute), north: listOf(isRoute) })
    .refine(({ seconds, east, north }) => sameLength(seconds, east, north))
    .optional()
    // The rest of the dive is still worth seeing.
    .catch(undefined),
  /** The length of the route, as the watch gives it. */
  routeMeters: z.number().positive().max(LONGEST_ROUTE).optional().catch(undefined),
  /** How much longer the diver could have stayed without having to stop on the way up. */
  noDecoSeconds: readingsOf((seconds) => seconds >= 0)
    .optional()
    .catch(undefined),
  /** When safety stops began and ended, in seconds from the start of the dive. */
  safetyStops: z
    .array(
      z
        .strictObject({ from: z.number().nonnegative(), to: z.number().nonnegative() })
        .refine(({ from, to }) => to > from),
    )
    .max(20)
    .optional()
    .catch(undefined),
});
export type Series = z.infer<typeof seriesSchema>;

/** A dive read from a file, before it is in the log. */
export interface Found {
  source: FoundSource;
  series: Series;
  /** The file, or everything in it that is about this dive. */
  original: string;
  /** What nothing reads, and no dive owns. The same for every dive in the file. */
  others?: string;
  /** The key that an earlier version of the app gave this dive. */
  formerKey?: string;
}

/**
 * The import in the log that is of the same dive, and whether its fields say the same. By a former key only if it
 * is as deep and as long too, because several dives can have had the same one, told apart only by their order.
 */
export function importOf(
  { source, formerKey }: Found,
  imports: Source[],
): { id: string; isCurrent: boolean; lacksSome: boolean } | undefined {
  const { kind, key, fields } = source;
  const ours = imports.filter((other) => other.kind === kind);
  const agrees = (other: Source) =>
    other.fields.maxDepthMeters === fields.maxDepthMeters &&
    other.fields.durationSeconds === fields.durationSeconds;
  const former = formerKey?.replace(REPEAT, "");
  const before =
    ours.find((other) => other.key === key) ??
    ours.find((other) => other.key === formerKey && agrees(other)) ??
    ours.find((other) => former && other.key.replace(REPEAT, "") === former && agrees(other));
  return (
    before && {
      id: before.id,
      isCurrent: before.key === key && same(before.fields, fields),
      lacksSome: Object.keys(before.fields).some((name) => !(name in fields)),
    }
  );
}
/** What tells dives apart that have the same key otherwise. */
const REPEAT = / again \d+$/;

/** The original to save, with what no dive owns. */
export const withOthers = ({ original, others }: Found): string =>
  others === undefined
    ? original
    : JSON.stringify({ ...JSON.parse(original), others: JSON.parse(others) });

/** Which dives to save that with, so that it is kept once: the smallest, since it has the most room. */
export function carriersOf<T extends Found>(adding: T[]): T[] {
  const carriers = new Map<string, T>();
  for (const found of adding) {
    if (found.others === undefined) continue;
    const other = carriers.get(found.others);
    if (!other || found.original.length < other.original.length) carriers.set(found.others, found);
  }
  return [...carriers.values()];
}

/** The dives in a file, or in words why it can't be used. */
export type ReadResult = { found: Found[] } | { problem: string };

/** Taken together from one source: half a time from each of two would be a time nobody recorded. */
export const TIME = ["date", "entryTime", "utcOffsetMinutes"] as const;
export const POSITION = ["latitude", "longitude"] as const;
export const PURPOSE = ["purpose", "course"] as const;
const MEASURED = [
  "durationSeconds",
  "maxDepthMeters",
  "avgDepthMeters",
  "minWaterTempCelsius",
  "maxWaterTempCelsius",
] as const satisfies DiveKey[];
export const isOneOf = (keys: readonly DiveKey[], key: DiveKey) => keys.includes(key);
const TOGETHER: DiveKey[][] = [[...TIME], [...POSITION], [...PURPOSE]];
const FROM_THE_WATCH = new Set<DiveKey>([...TIME, ...POSITION, ...MEASURED]);

/** What the imports say about a dive: measurements from the watch first, the rest from SSI first. */
export function importedFields(sources: Source[]): DiveFields {
  const watchFirst = [...sources].sort((a, b) => rank(a) - rank(b)).map(({ fields }) => fields);
  const ssiFirst = [...sources].sort((a, b) => rank(b) - rank(a)).map(({ fields }) => fields);
  const result: Partial<Record<DiveKey, unknown>> = {};
  for (const key of FIELD_KEYS) {
    const order = FROM_THE_WATCH.has(key) ? watchFirst : ssiFirst;
    const group = TOGETHER.find((keys) => keys.includes(key)) ?? [key];
    const from = order.find((fields) => group.some((other) => fields[other] !== undefined));
    if (from?.[key] !== undefined) result[key] = from[key];
  }
  // The watch knows a tank's pressure, and SSI its size and gas.
  const tanks = mergeTanks(watchFirst.map((fields) => fields.tanks));
  if (tanks.length > 0) result.tanks = tanks;
  return result as DiveFields;
}

type Tanks = NonNullable<DiveFields["tanks"]>;
type TankDetail = keyof Tanks[number];
const TANK_DETAILS = Object.keys(tankSchema.shape) as TankDetail[];

/** One detail at a time. The first list that has one wins. */
function mergeTanks(lists: (Tanks | undefined)[]): Tanks {
  const merged: Tanks = [];
  for (const list of lists) {
    list?.forEach((tank, index) => {
      merged[index] = { ...tank, ...merged[index] };
    });
  }
  return Array.from(merged, (tank) => tank ?? {});
}

const rank = ({ kind }: Source) => sourceKindSchema.options.indexOf(kind);

/** How many other dives one can name. Without a limit, a made-up backup could freeze the app. */
const MOST_DIVES = 100;

/** Adds one. When there is no room, the oldest goes, and is at worst suggested once more. */
export const alsoDifferent = (ids: string[] = [], id: string): string[] =>
  [...ids.filter((other) => other !== id), id].slice(-MOST_DIVES);

const editedSchema = diveFieldsSchema.extend({
  /** Fields emptied on purpose, so that an import's value doesn't come back. */
  cleared: z.array(z.enum(FIELD_KEYS)).optional(),
  /** Dives that look like this one, but were said not to be. */
  differentFrom: z.array(idSchema).max(MOST_DIVES).optional(),
  /** Imports whose tanks fill the gaps in the typed ones, since two dives were combined. */
  tanksFrom: z.array(idSchema).max(5).optional(),
  /** For each typed tank, the details of an import that were removed. None fills those again. */
  removedFromTanks: z.array(z.array(z.enum(TANK_DETAILS))).optional(),
});

/** A dive that turned out to be the same as another, kept so that this can be undone. */
const combinedSchema = z.strictObject({
  id: idSchema,
  /** What had been typed for it. It may have been combined with others itself. */
  get fields() {
    return typedSchema;
  },
  /** The imports it brought. */
  sources: z.array(idSchema),
  /** Which of its fields the other dive took over. */
  filled: z.array(z.enum(FIELD_KEYS)),
});
export type Combined = z.infer<typeof combinedSchema>;

const countParts = (parts: Combined[]): number =>
  parts.reduce((sum, { fields }) => sum + 1 + countParts(fields.combined ?? []), 0);

/** What was typed in Bottom Time, which is all that an edit ever changes. */
export const typedSchema = editedSchema.extend({
  get combined() {
    return z
      .array(combinedSchema)
      .refine((parts) => countParts(parts) <= MOST_DIVES)
      .optional();
  },
});
export type Typed = z.infer<typeof typedSchema>;

/** A dive as the database has it. */
export interface StoredDive {
  id: string;
  version: number;
  fields: Typed;
  sources: Source[];
}

export const toDive = (stored: StoredDive): Dive => ({
  ...shownFields(stored.fields, stored.sources),
  id: stored.id,
  version: stored.version,
  stored,
});

/** The dive as it is shown: what was typed, then what the imports say. */
export function shownFields(
  {
    cleared = [],
    differentFrom: _,
    combined: __,
    tanksFrom = [],
    removedFromTanks,
    ...typed
  }: Typed,
  sources: Source[],
): DiveFields {
  const imported = importedFields(sources);
  for (const key of cleared) delete imported[key];
  const filling = withoutRemoved(fillingTanks(tanksFrom, sources), removedFromTanks);
  const tanks = typed.tanks && mergeTanks([typed.tanks, filling]);
  return { ...imported, ...typed, ...(tanks && { tanks }) };
}

const fillingTanks = (tanksFrom: string[], sources: Source[]) =>
  importedFields(sources.filter(({ id }) => tanksFrom.includes(id))).tanks ?? [];

/** Without the details that were removed, or the empty tanks that leaves at the end. */
function withoutRemoved(tanks: Tanks, removed: Typed["removedFromTanks"] = []): Tanks {
  const left: Tanks = tanks.map((tank, index) =>
    Object.fromEntries(
      Object.entries(tank).filter(([detail]) => !removed[index]?.includes(detail as TankDetail)),
    ),
  );
  while (left.length > 0 && isEmptyTank(left.at(-1))) left.pop();
  return left;
}

export const isEmptyTank = (tank: object = {}) => Object.keys(tank).length === 0;

/** What to keep as typed about the tanks, for them to be shown like this. */
function typedTanks(
  tanks: Tanks,
  { fields, sources }: StoredDive,
): Pick<Typed, "tanks" | "tanksFrom" | "removedFromTanks"> {
  const { tanks: before, tanksFrom, removedFromTanks: known = [] } = fields;
  const imported = importedFields(sources).tanks ?? [];
  // Emptied as a whole earlier, so whatever isn't typed now was removed then.
  const wasEmptied = fields.cleared?.includes("tanks");
  const shown = wasEmptied ? imported : (shownFields(fields, sources).tanks ?? []);
  // What an import has, was there until now, and isn't any more. Also what was removed earlier.
  const removed = Array.from({ length: Math.max(shown.length, known.length) }, (_, index) =>
    TANK_DETAILS.filter(
      (detail) =>
        tanks[index]?.[detail] === undefined &&
        (known[index]?.includes(detail) ||
          (shown[index]?.[detail] !== undefined && imported[index]?.[detail] !== undefined)),
    ),
  );
  while (removed.length > 0 && removed.at(-1)?.length === 0) removed.pop();
  const removedFromTanks = removed.length > 0 && { removedFromTanks: removed };
  // Everything typed, unless something else is seen to be filled in.
  const all = { tanks, ...removedFromTanks };
  if (!before || !tanksFrom) return all;

  const filling = fillingTanks(tanksFrom, sources);
  const own: Tanks = tanks.map((tank, index) => {
    const [typed, filled] = [before[index] ?? {}, filling[index] ?? {}];
    return Object.fromEntries(
      Object.entries(tank).filter(
        ([key, value]) => key in typed || !same(value, filled[key as TankDetail]),
      ),
    );
  });
  while (own.length > before.length && isEmptyTank(own.at(-1))) own.pop();
  if (!same(mergeTanks([own, withoutRemoved(filling, removed)]), tanks)) return all;
  // With nothing typed left, the imports show by themselves. A combined dive keeps the empty tank, because
  // another part may have a typed one.
  if (!fields.combined && own.every(isEmptyTank) && same(imported, tanks)) return {};
  return { tanks: own, tanksFrom, ...removedFromTanks };
}

/** The other way round: what has to be kept as typed for the dive to be shown like this. */
export function typedFrom(fields: DiveFields, dive: StoredDive): Typed {
  const { sources, fields: before } = dive;
  const imported = importedFields(sources);
  const { differentFrom, combined, cleared: emptied = [] } = before;
  // The import may have come with another dive and leave with it again, so what was typed stays then.
  const stays = (key: DiveKey) =>
    combined !== undefined && (before[key] !== undefined || emptied.includes(key));
  // Another part may have a value too, which would show up once a further dive had come and gone.
  const shown = shownFields(before, sources);
  const wasRemoved = (key: DiveKey) =>
    combined !== undefined && (shown[key] !== undefined || emptied.includes(key));
  const { tanks: typed, ...withoutTanks }: DiveFields = Object.fromEntries(
    FIELD_KEYS.filter(
      (key) => fields[key] !== undefined && (stays(key) || !same(fields[key], imported[key])),
    ).map((key) => [key, fields[key]]),
  );
  const cleared = FIELD_KEYS.filter(
    (key) => fields[key] === undefined && (imported[key] !== undefined || wasRemoved(key)),
  );
  return {
    ...withoutTanks,
    ...(typed && typedTanks(typed, dive)),
    ...(cleared.length > 0 && { cleared }),
    ...(differentFrom && { differentFrom }),
    ...(combined && { combined }),
  };
}

/** Whether two values are equal, whatever order their keys are in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((key) => same(x[key], y[key]));
}
