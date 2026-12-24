import type { Dive, DiveFields } from "../core/dive";
import { knownSites, labelOf, positionOf, type SiteFields } from "../core/places";
import { isAmong, type KnownSite, labelsFor, searchSites, sitesNear } from "../core/sites";
import { Suggestions } from "./Suggestions";
import { SiteCredits, useSites } from "./sites";

/** Sites to choose from: by the name that is being typed or, without one, by where the dive was. */
export function SiteSuggestions({
  fields,
  typing,
  dives,
  onPick,
}: {
  fields: DiveFields;
  typing: boolean;
  dives: Dive[];
  /** With all sites of the database, if it is one of those. */
  onPick: (site: SiteFields, database?: KnownSite[]) => void;
}) {
  const typed = fields.siteName ?? "";
  const at = typed ? undefined : positionOf(fields);
  const database = useSites(typing || at !== undefined) ?? [];

  const own = at
    ? sitesNear(
        dives.filter(({ siteName }) => siteName),
        at,
      )
    : typing
      ? knownSites(dives, typed)
      : [];
  const found = at ? sitesNear(database, at) : typing ? searchSites(database, typed, fields) : [];
  const others = found.filter((site) => !isAmong(site, own));
  const pick = (site: SiteFields | undefined, from?: KnownSite[]) => {
    if (site) onPick(site, from);
  };
  return (
    <>
      {own.length > 0 && (
        <Suggestions
          title={at ? "Dived near here:" : "Dived before:"}
          typing={!at}
          labels={own.map((site) => labelOf(site, own))}
          onPick={(index) => pick(own[index])}
        />
      )}
      {others.length > 0 && (
        <Suggestions
          title={at ? "Sites near here:" : "Known sites:"}
          typing={!at}
          labels={labelsFor(others, typed)}
          onPick={(index) => pick(others[index], database)}
        >
          <SiteCredits />
        </Suggestions>
      )}
    </>
  );
}
