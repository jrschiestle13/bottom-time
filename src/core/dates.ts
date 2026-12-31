/** January first. Written out, because a dive's date must never pass through a time zone. */
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** As precise as it was recorded: "2014", "Jun 2014", "3 Jun 2014". */
export function formatDate(date: string, style: "short" | "long" = "short"): string {
  const [year, month, day] = date.split("-");
  const name = MONTHS[Number(month) - 1];
  const shown = style === "long" ? name : name?.slice(0, 3);
  return [day && Number(day), shown, year].filter(Boolean).join(" ");
}

/** Such as "16 to 18 April 2027" or "30 April to 2 May 2027". Both are known to the day. */
export function formatDays(from: string, to: string): string {
  const [start, end] = [formatDate(from, "long"), formatDate(to, "long")];
  const same =
    from.slice(0, 7) === to.slice(0, 7) ? 7 : from.slice(0, 4) === to.slice(0, 4) ? 4 : 0;
  const words = start.split(" ");
  const kept = same === 7 ? words.slice(0, 1) : same === 4 ? words.slice(0, 2) : words;
  return `${kept.join(" ")} to ${end}`;
}

/** The day it is where the app is used, as YYYY-MM-DD. Not for dives, which have a clock of their own. */
export function dayOfClock(now: Date): string {
  const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  return parts.map((part) => String(part).padStart(2, "0")).join("-");
}

/** How far the clocks at the dive site are from UTC: "UTC−4", "UTC+5:45". */
export function formatOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  return `UTC${minutes < 0 ? "−" : "+"}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}
