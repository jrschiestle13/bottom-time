import { Link, useLocation, useSearch } from "wouter";
import "./BackLink.css";
import { origin, paramsOf, pathOf } from "./trail";

interface Props {
  /** The id or name of what this page is about. Other pages about that are skipped. */
  about?: string;
  /** Where it leads when the page was opened by itself, and what that is called. */
  otherwise: readonly [page: string, name: string];
}

/** Back to where this page was opened from, as that was left. */
export function BackLink({ about, otherwise }: Props) {
  // Only the history says where it was opened from, so this looks again when the address changes.
  useLocation();
  useSearch();
  const from = origin(about);
  const [page, name] = from ? [from.page, nameOf(from.page)] : otherwise;
  return (
    <div className="back">
      <Link
        href={page}
        className="button back-button"
        onClick={(event) => {
          if (!from) return;
          event.preventDefault();
          window.history.go(-from.steps);
        }}
      >
        <BackArrow />
        {name}
      </Link>
    </div>
  );
}

export function BackArrow() {
  return (
    <svg viewBox="0 0 10 16" className="back-arrow" aria-hidden="true">
      <path d="M8 2 2 8l6 6" />
    </svg>
  );
}

const NAMES: Record<string, string> = {
  "/": "Back to the map",
  "/dives": "All dives",
  "/dives/compare": "Back to comparing",
  "/dives/place": "Back to placing dives",
  "/wildlife": "All wildlife",
  "/training": "All training",
  "/photos": "All photos",
  "/import": "Back to the import",
  "/backup": "Back to the backup",
};

function nameOf(page: string): string {
  const path = pathOf(page);
  const params = paramsOf(page);
  const animal = params.get("animal");
  if (animal) return `Back to ${animal}`;
  // Searched or filtered, it isn't all of them.
  if (path === "/dives" && params.size > 0) return "Back to the list";
  const name = NAMES[path];
  if (name) return name;
  if (path.startsWith("/dives/")) return "Back to the dive";
  return path.startsWith("/training/") ? "Back to the training" : "Back";
}
