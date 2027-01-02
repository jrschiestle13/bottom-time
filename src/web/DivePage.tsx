import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useSearch } from "wouter";
import { ALL_TRAITS, offersOf } from "../core/around";
import { formatDate, formatOffset } from "../core/dates";
import type { Dive } from "../core/dive";
import { photosDuring } from "../core/photo-times";
import { photosOf } from "../core/photos";
import { positionOf } from "../core/places";
import { format } from "../core/units";
import { Around, askAround, traitsIn } from "./Around";
import { withReadings } from "./api";
import { BackLink } from "./BackLink";
import type { PageProps } from "./DiveForm";
import "./DivePage.css";
import { DivePhotos } from "./DivePhotos";
import { known, purposeOf, type Rows, sectionsOf } from "./facts";
import { LoadProblem } from "./LoadProblem";
import { useLog } from "./log";
import { FishInWater } from "./motion/FishInWater";
import { Tally } from "./motion/Tally";
import { inColumns, Waterline } from "./motion/Waterline";
import { NotFound } from "./NotFound";
import { Origins } from "./Origins";
import { PlaceSuggestion } from "./PlaceSuggestion";
import { Dial } from "./profile/Dial";
import { Instruments, useSeries } from "./profile/Instruments";
import { Section } from "./Section";
import { SitePhoto } from "./SitePhoto";
import { useUnits } from "./units";
import { WaterColumn } from "./WaterColumn";
import { animalLink } from "./wildlife/WildlifePage";

export function DivePage({ id, setUnsaved }: PageProps & { id: string }) {
  const { dives, problem } = useLog();
  const dive = dives?.find((other) => other.id === id);
  if (dive) return <Details key={dive.id} dive={dive} setUnsaved={setUnsaved} />;
  if (dives) return <NotFound />;
  return (
    <>
      <BackLink about={id} otherwise="/dives" />
      <h1 className="title">Dive</h1>
      {!problem && <div className="dive-line" />}
      <LoadProblem />
    </>
  );
}

/** Steps a long name down, so that it wraps between words and never inside one. */
export function titleClass(name: string) {
  const longestWord = Math.max(...name.split(/\s+/).map((word) => word.length));
  if (name.length > 12 || longestWord > 9) return "title-long";
  return longestWord > 6 ? "title-long-on-phone" : "";
}

/** Tallest the water is drawn, and how tall a metre is until then. */
const TALLEST = 420;
const METER = 12;

function Details({ dive, setUnsaved }: PageProps & { dive: Dive }) {
  const [units] = useUnits();
  const { dives = [], photos } = useLog();
  const [, navigate] = useLocation();
  const asked = traitsIn(useSearch());
  const canAsk =
    offersOf(dive, dives, asked).length === 0 && offersOf(dive, dives, ALL_TRAITS).length > 0;
  /** What was filled in elsewhere, in words. */
  const [done, setDone] = useState<string>();
  const status = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { maxDepthMeters, durationSeconds, minWaterTempCelsius, notes, wildlife = [] } = dive;
  const [tank, ...otherTanks] = dive.tanks ?? [];
  const { startBar, endBar } = tank ?? {};
  const name = dive.siteName ?? "Site not recorded";

  const stats = known([
    ["Deepest", maxDepthMeters !== undefined && format(maxDepthMeters, "depth", units)],
    ["Dive time", durationSeconds !== undefined && format(durationSeconds, "duration", units)],
    [
      "Coldest",
      minWaterTempCelsius !== undefined && format(minWaterTempCelsius, "temperature", units),
    ],
    [
      "Gas used",
      // Bar can't be added up over tanks of different sizes, so with more they are listed below.
      otherTanks.length === 0 &&
        startBar !== undefined &&
        endBar !== undefined &&
        startBar >= endBar &&
        format(startBar - endBar, "pressure", units),
    ],
  ]);
  const loading = useSeries(dive);
  const own = photosOf(dive, photos);
  // Two imports from a watch are never combined, so the readings are from this one.
  const [source] = withReadings(dive.stored);
  const placed =
    source && loading.series !== null
      ? photosDuring(dive, source, own, loading.series?.depthMeters)
      : [];
  const [shownPhoto, setShownPhoto] = useState<string>();
  /** The rest of the page goes along to the moment it was taken. */
  const showPhoto = (id: string | undefined) => {
    setShownPhoto(id);
    const found = placed.find(({ photo }) => photo.id === id);
    if (found) loading.onMove(found.second);
  };
  const sections = sectionsOf(dive, units);
  const nothing =
    stats.length === 0 &&
    !notes &&
    wildlife.length === 0 &&
    sections.length === 0 &&
    !dive.albumLink &&
    own.length === 0;

  return (
    <>
      <title>{`${name} · Bottom Time`}</title>
      <BackLink about={dive.id} otherwise="/dives" />
      <h1 className={`title ${titleClass(name)}`} ref={heading} tabIndex={-1}>
        {name}
      </h1>
      <div className="dive-line">
        {dive.diveNumber !== undefined && <span>Dive {dive.diveNumber}</span>}
        {(dive.place || dive.country) && (
          <span>{[dive.place, dive.country].filter(Boolean).join(", ")}</span>
        )}
        <span>
          {dive.date ? formatDate(dive.date, "long") : "No date"}
          {dive.entryTime && `, ${dive.entryTime}`}
          {dive.utcOffsetMinutes !== undefined && ` (${formatOffset(dive.utcOffsetMinutes)})`}
        </span>
        {purposeOf(dive) && <span>{purposeOf(dive)}</span>}
        <span className="dive-buttons">
          <Link href={`/dives/${dive.id}/code`} className="button">
            Send to SSI
          </Link>
          <Link href={`/dives/${dive.id}/edit`} className="button">
            Edit
          </Link>
        </span>
      </div>

      <Tally key={`tally ${dive.id}`} />
      <LoadProblem />
      {asked.length > 0 && (
        <Around
          key={asked.join()}
          dive={dive}
          traits={asked}
          setUnsaved={setUnsaved}
          onClose={(message) => {
            flushSync(() => {
              setDone(message);
              navigate(`/dives/${dive.id}`, { replace: true });
            });
            // The button that was pressed is gone.
            (status.current ?? heading.current)?.focus();
          }}
        />
      )}
      {done && asked.length === 0 && (
        <p className="around-done" role="status" ref={status} tabIndex={-1}>
          {done}
        </p>
      )}
      <PlaceSuggestion of={[dive.id]} />
      {nothing && loading.series === null && (
        <p className="dive-nothing">Nothing else recorded. Edit it if more comes back to you.</p>
      )}

      <Instruments dive={dive} photos={placed} onShowPhoto={showPhoto} {...loading} />
      <div className="dive-main">
        {loading.series === null && maxDepthMeters !== undefined && (
          <OpenWater depth={maxDepthMeters} wildlife={dive.wildlife} />
        )}
        {loading.series !== null && !loading.problem && (
          <Dial
            {...loading}
            series={loading.series}
            isHeld={own.some(({ id }) => id === shownPhoto)}
          />
        )}
        <div className="dive-facts">
          {stats.length > 0 && <Table rows={stats} className="stats" />}
          {notes && <p className="dive-notes">{notes}</p>}
        </div>
      </div>

      <DivePhotos
        dive={dive}
        setUnsaved={setUnsaved}
        shown={shownPhoto}
        onShow={showPhoto}
        placed={placed}
      />
      <SitePhoto key={dive.id} dive={dive} />
      <div className="dive-sections">
        {wildlife.length > 0 && (
          <Section title="Seen">
            <ul className="plain-list animal-links">
              {wildlife.map(({ name: animal }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat, and nothing moves
                <li key={index}>
                  <Link href={animalLink(animal)}>{animal}</Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {sections.map(([title, rows]) => (
          <Section key={title} title={title}>
            <Table rows={rows} className="facts" />
          </Section>
        ))}
        <Section title="On the map">
          <div className="dive-buttons">
            {positionOf(dive) && (
              <Link href={`/?dive=${dive.id}`} className="button">
                {loading.series?.route ? "See the route on the map" : "See it on the map"}
              </Link>
            )}
            <Link href={`/dives/place?dive=${dive.id}`} className="button">
              {positionOf(dive) ? "Move it on the map" : "Put it on the map"}
            </Link>
          </div>
        </Section>
        {canAsk && (
          <Section title="The same trip">
            <Link href={askAround(dive.id, ALL_TRAITS)} className="button" replace>
              Fill in the dives around it
            </Link>
          </Section>
        )}
        <Origins dive={dive} />
      </div>
    </>
  );
}

export function Table({ rows, className }: { rows: Rows; className: string }) {
  return (
    <dl className={className}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Nothing is written on the water here. */
const NO_WORDS: [] = [];

/** The water of a dive of which only the greatest depth is known. */
function OpenWater({ depth, wildlife }: { depth: number; wildlife: Dive["wildlife"] }) {
  const box = useRef<HTMLDivElement>(null);
  // As deep all along, for what swims in it.
  const readings = useMemo(() => ({ seconds: [0, 1], values: [depth, depth] }), [depth]);
  return (
    <div className="dive-water surface" aria-hidden="true">
      {/* One column, in a box like those of other columns. */}
      <div ref={box}>
        <div>
          <WaterColumn depth={depth} pixelsPerMeter={Math.min(METER, TALLEST / depth)} />
        </div>
      </div>
      <Waterline box={box} surfaces={inColumns} />
      <FishInWater
        readings={readings}
        end={1}
        deepest={depth}
        words={NO_WORDS}
        wildlife={wildlife}
      />
    </div>
  );
}
