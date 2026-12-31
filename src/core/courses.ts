import { plain } from "./logbook";

/** A course that an agency gives, with its own page about it. */
export interface Course {
  name: string;
  agency: "PADI" | "SSI";
  link: string;
  /** Counts towards goals such as PADI's Master Scuba Diver, which ask for a number of them. */
  isSpecialty: boolean;
  /** Taught without dives. */
  isDry?: true;
  /** What divers also call it. */
  also: string[];
}

const PADI = "https://www.padi.com/";
const PADI_SPECIALTIES = "education/specialty-courses";
const SSI = "https://www.divessi.com/en/";
const SSI_TRAINING = "advanced-training/scuba-diving";

const course =
  (agency: Course["agency"], isSpecialty: boolean) =>
  (name: string, path: string, ...also: string[]): Course => ({
    name,
    agency,
    link: `${agency === "PADI" ? PADI : SSI}${path}`,
    isSpecialty,
    also,
  });
const padi = course("PADI", false);
const padiSpecialty = course("PADI", true);
const ssi = course("SSI", false);
const ssiSpecialty = course("SSI", true);

const NITROX = ["Nitrox", "Enriched Air", "EANx"];
const BUOYANCY = ["Buoyancy"];
const NAVIGATION = ["Navigation", "Navigator"];

/**
 * The best known recreational courses. An agency's page for a course is only here if a search in December 2026 found it.
 * The others lead to the page that lists them. Any other course can be typed.
 */
export const COURSES: Course[] = [
  padi("Open Water Diver", "courses/open-water-diver", "OWD"),
  padi("Advanced Open Water Diver", "courses/advanced-open-water", "Advanced", "AOWD"),
  padi("Rescue Diver", "padi-courses/rescue-diver"),
  padi("Master Scuba Diver", "become-a-padi-master-scuba-diver", "MSD"),
  padi("Divemaster", "courses/divemaster"),
  {
    ...padi("Emergency First Response", "us/en/education/emergency-first-response", "EFR"),
    isDry: true,
  },
  padiSpecialty("Deep Diver", "courses/deep-diver"),
  padiSpecialty("Dry Suit Diver", "courses/dry-suit-diver", "Drysuit"),
  padiSpecialty("Enriched Air Diver", "courses/enriched-air-diver", ...NITROX),
  padiSpecialty("Night Diver", "courses/night-diver"),
  padiSpecialty("Peak Performance Buoyancy", PADI_SPECIALTIES, "PPB", ...BUOYANCY),
  padiSpecialty("Search and Recovery Diver", "courses/search-and-recovery-diver"),
  padiSpecialty("Underwater Navigator", PADI_SPECIALTIES, ...NAVIGATION),
  padiSpecialty("Wreck Diver", "courses/wreck-diver"),
  ssi("Open Water Diver", "get-certified/scuba-diving/open-water-diver", "OWD"),
  ssi("Advanced Adventurer", `${SSI_TRAINING}/advanced-adventurer`),
  ssi("Advanced Open Water Diver", `${SSI_TRAINING}/advanced-open-water-diver`, "Advanced", "AOWD"),
  ssi("Master Diver", "join-ssi/recognition/diver-recognition"),
  ssi("Dive Guide", "professional/scuba-diving/diveguide-divemaster"),
  ssi("Divemaster", "professional/scuba-diving/divemaster"),
  ssiSpecialty("Deep Diving", `${SSI_TRAINING}/deep-diving`),
  ssiSpecialty("Diver Stress and Rescue", `${SSI_TRAINING}/stress-and-rescue`, "Stress & Rescue"),
  ssiSpecialty("Dry Suit Diving", `${SSI_TRAINING}/dry-suit-diving`, "Drysuit"),
  ssiSpecialty("Enriched Air Nitrox", `${SSI_TRAINING}/enriched-air-nitrox-40`, ...NITROX),
  ssiSpecialty("Navigation", `${SSI_TRAINING}/navigation`, ...NAVIGATION),
  ssiSpecialty("Night Diving and Limited Visibility", SSI_TRAINING, "Night"),
  ssiSpecialty("Perfect Buoyancy", `${SSI_TRAINING}/perfect-buoyancy`, ...BUOYANCY),
  ssiSpecialty("Wreck Diving", `${SSI_TRAINING}/wreck-diving`),
];

const LEFT_OUT = new Set(["padi", "ssi", "diver", "diving", "course", "specialty", "the", "and"]);

/** The same for "Deep Diver", "Deep diving" and "PADI Deep Diver course". */
function keyOf(name: string): string {
  const words = plain(name).match(/[\p{L}\p{N}]+/gu) ?? [];
  const telling = words.filter((word) => !LEFT_OUT.has(word));
  return (telling.length > 0 ? telling : words).join(" ");
}

const KEYS = new Map(
  COURSES.map((one) => [one, new Set([one.name, ...one.also].map(keyOf))] as const),
);

/** Whether two names mean the same course, such as "Nitrox" and "Enriched Air Diver", whichever agency gives it. */
export function isSameCourse(one: string, other: string): boolean {
  const [a, b] = [keyOf(one), keyOf(other)];
  if (a === "" || b === "") return false;
  return a === b || COURSES.some((known) => KEYS.get(known)?.has(a) && KEYS.get(known)?.has(b));
}

/** The course of that agency with this name. Without an agency, only if a single one gives it. */
export function findCourse(name = "", agency?: string): Course | undefined {
  const key = keyOf(name);
  const named = COURSES.filter((one) => KEYS.get(one)?.has(key));
  const found = agency ? named.filter((one) => plain(one.agency) === plain(agency.trim())) : named;
  return found.length === 1 ? found[0] : undefined;
}

/** Courses to offer while a name is typed. */
export function suggestCourses(typed: string, most = 6): Course[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return COURSES.filter((one) => {
    const starts = plain([one.agency, one.name, ...one.also].join(" ")).split(/\s+/);
    return words.every((word) => starts.some((start) => start.startsWith(word)));
  }).slice(0, most);
}
