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

/** How far the clocks at the dive site are from UTC: "UTC−4", "UTC+5:45". */
export function formatOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  return `UTC${minutes < 0 ? "−" : "+"}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}
