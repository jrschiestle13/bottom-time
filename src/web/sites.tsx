import { useEffect, useState } from "react";
import sitesAddress from "../../data/dive-sites/sites.tsv?url";
import wrecksAddress from "../../data/noaa-wrecks/wrecks.tsv?url";
import { type KnownSite, readSites } from "../core/sites";

/** Kept for the next time, unless it failed. */
let database: Promise<KnownSite[]> | undefined;
const forget = (): KnownSite[] => {
  database = undefined;
  return [];
};
const loadSites = () => {
  // Two tables, because they are under different licences. The small one is an extra.
  database ??= Promise.all([loadTable(sitesAddress), loadTable(wrecksAddress).catch(forget)])
    .then((tables) => tables.flat())
    .catch((error) => {
      forget();
      throw error;
    });
  return database;
};

async function loadTable(address: string): Promise<KnownSite[]> {
  const response = await fetch(address);
  if (!response.ok) throw new Error("The dive sites didn't load.");
  return readSites(await response.text());
}

/** The database of dive sites, once `wanted`. Empty if it can't be had, since everything works without it. */
export function useSites(wanted: boolean): KnownSite[] | undefined {
  const [sites, setSites] = useState<KnownSite[]>();
  useEffect(() => {
    if (wanted) loadSites().then(setSites, () => setSites([]));
  }, [wanted]);
  return sites;
}

/** Goes wherever sites from the database are shown: their licence asks for it. */
export const SiteCredits = () => (
  <a
    href="https://github.com/jrschiestle13/bottom-time/blob/main/data/dive-sites/README.md"
    target="_blank"
    rel="noreferrer"
  >
    © OpenDiving Commons, OpenStreetMap contributors (ODbL), wrecks from NOAA
  </a>
);
