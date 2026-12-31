import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import "./Lookup.css";

/** When each service was last asked, by any form. Nominatim wants no more than one question a second. */
const askedAt = new Map<string, number>();

async function waitForTurn(service: string) {
  const left = () => (askedAt.get(service) ?? 0) + 1000 - Date.now();
  while (left() > 0) await new Promise((resolve) => setTimeout(resolve, left()));
}

/** Asks another service for something by name, and only when told to. */
export function Lookup<Answer>({
  label,
  service,
  start = "",
  action,
  ask,
  hint,
  nothing = "Nothing by that name. Try another one.",
  onLook,
  autoFocus,
  busy = false,
  buttons,
  children,
}: {
  label: string;
  /** Who is asked, for when they can't be reached. */
  service: string;
  /** What the field says at first. */
  start?: string | undefined;
  action: string;
  ask: (query: string) => Promise<Answer[]>;
  /** What to do with the answers. */
  hint: string;
  /** What to say when there are none. */
  nothing?: string;
  onLook?: () => void;
  autoFocus?: boolean;
  /** While one of the answers is being used, nothing else can be looked up. */
  busy?: boolean;
  buttons?: ReactNode;
  children: (found: Answer[]) => ReactNode;
}) {
  const [query, setQuery] = useState(start);
  const [found, setFound] = useState<Answer[]>();
  const [status, setStatus] = useState<string>();
  // Only the last search counts, whichever answer comes last.
  const latest = useRef(0);
  useEffect(
    () => () => {
      latest.current++;
    },
    [],
  );

  const look = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !query.trim()) return;
    const turn = ++latest.current;
    onLook?.();
    setStatus("Looking…");
    await waitForTurn(service);
    if (turn !== latest.current) return;
    askedAt.set(service, Date.now());
    let answer: Answer[] | undefined;
    let said = `${service} can't be reached. Try again in a moment.`;
    try {
      answer = await ask(query.trim());
      said = answer.length > 0 ? hint : nothing;
    } catch {}
    if (turn !== latest.current) return;
    setFound(answer);
    setStatus(said);
  };

  return (
    <form className="lookup" onSubmit={look}>
      <label>
        {label}
        <input
          type="search"
          value={query}
          // biome-ignore lint/a11y/noAutofocus: only where it takes the place of the button just pressed
          autoFocus={autoFocus}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="lookup-buttons">
        <button type="submit" className="button" aria-disabled={busy}>
          {action}
        </button>
        {buttons}
      </div>
      <p role="status">{status}</p>
      {found && found.length > 0 && children(found)}
    </form>
  );
}

/** The answer of another service. It isn't told the page this comes from, unless `options` say so. */
export async function askFor(address: string, options?: RequestInit): Promise<unknown> {
  const response = await fetch(address, {
    signal: AbortSignal.timeout(15_000),
    referrerPolicy: "no-referrer",
    ...options,
  });
  if (!response.ok) throw new Error(`Answered ${response.status}`);
  return response.json();
}
