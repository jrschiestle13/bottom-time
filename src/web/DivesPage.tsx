import { Link } from "wouter";
import { useLog } from "./log";

/** A plain list for now. Issue #6 builds the real one. */
export function DivesPage() {
  const { dives, problem } = useLog();
  if (problem && !dives) return <h1 className="heading">Dives</h1>;
  return (
    <>
      <h1 className="heading">
        {dives ? `${dives.length} ${dives.length === 1 ? "dive" : "dives"}` : "Dives"}
      </h1>
      {dives?.length === 0 && (
        <p className="notice">
          Add your first dive. Nothing is required, so start with an old one.
        </p>
      )}
      <ul className="rows">
        {dives?.toReversed().map((dive) => (
          <li key={dive.id}>
            <Link href={`/dives/${dive.id}/edit`} className="row">
              <span className="row-name">{dive.siteName ?? "Site not recorded"}</span>
              <span className="row-detail">{dive.date ?? "No date"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
