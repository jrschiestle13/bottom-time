import { useEffect, useState } from "react";
import sitesAddress from "../../data/dive-sites/sites.tsv?url";
import type { Dive, DiveFields } from "../core/dive";
import { knownSites, labelOf, positionOf, type SiteFields } from "../core/places";
import { isAmong, type KnownSite, readSites, searchSites, sitesNear } from "../core/sites";
import { Suggestions } from "./Suggestions";

const CREDITS = "https://github.com/jrschiestle13/bottom-time/blob/main/data/dive-sites/README.md";

/** Kept for the next time, unless it failed. */
let database: Promise<KnownSite[]> | undefined;
const loadSites = () => {
  database ??= fetch(sitesAddress)
    .then((response) => {
      if (!response.ok) throw new Error("The dive sites didn't load.");
      return response.text();
    })
    .then(readSites)
    .catch((error) => {
      database = undefined;
      throw error;
    });
  return database;
};

/** The database of dive sites, once `wanted`. Without it the form is of use all the same. */
function useSites(wanted: boolean): KnownSite[] {
  const [sites, setSites] = useState<KnownSite[]>([]);
  useEffect(() => {
    if (wanted) loadSites().then(setSites, () => {});
  }, [wanted]);
  return sites;
}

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
  onPick: (site: SiteFields, isFromDatabase: boolean) => void;
}) {
  const typed = fields.siteName ?? "";
  const at = typed ? undefined : positionOf(fields);
  const database = useSites(typing || at !== undefined);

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
  const pick = (site: SiteFields | undefined, isFromDatabase: boolean) => {
    if (site) onPick(site, isFromDatabase);
  };
  return (
    <>
      {own.length > 0 && (
        <Suggestions
          title={at ? "Dived near here:" : "Dived before:"}
          labels={own.map((site) => labelOf(site, own))}
          onPick={(index) => pick(own[index], false)}
        />
      )}
      {others.length > 0 && (
        <Suggestions
          title={at ? "Sites near here:" : "Known sites:"}
          labels={others.map((site) =>
            [site.siteName, site.place, site.country].filter(Boolean).join(", "),
          )}
          onPick={(index) => pick(others[index], true)}
        >
          <a href={CREDITS} target="_blank" rel="noreferrer">
            © OpenDiving Commons, OpenStreetMap contributors
          </a>
        </Suggestions>
      )}
    </>
  );
}
