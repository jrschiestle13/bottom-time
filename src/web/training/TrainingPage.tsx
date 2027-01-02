import { useMemo, useState } from "react";
import { Link } from "wouter";
import { findCourse } from "../../core/courses";
import { dayOfClock, formatDate, formatDays, MONTHS } from "../../core/dates";
import { countDives, type Dive } from "../../core/dive";
import { bandOf } from "../../core/profile";
import {
  calendarOf,
  daysUntil,
  divesFor,
  endOf,
  linkOf,
  type Month,
  progressOf,
  sortTraining,
  type TrainingEntry,
  tickStep,
  unlistedCourses,
  type Year,
} from "../../core/training";
import { format, unitFor } from "../../core/units";
import { BackLink } from "../BackLink";
import { Table, titleClass } from "../DivePage";
import { known } from "../facts";
import { LoadProblem } from "../LoadProblem";
import { messageOf, useClearOnceBack, useLog } from "../log";
import { POURING, useColumns } from "../motion/pouring";
import { inColumns, Waterline } from "../motion/Waterline";
import { NotFound } from "../NotFound";
import { useUnits } from "../units";
import { WaterColumn, waterBeside } from "../WaterColumn";
import "./TrainingPage.css";

const pageOf = ({ id }: TrainingEntry) => `/training/${id}`;
const nameOf = ({ name }: TrainingEntry) => name ?? "Name not recorded";
const KINDS = { earned: "Earned", planned: "Planned", goal: "Goal" };

/** Such as "16 to 18 April 2027". */
function whenOf(entry: TrainingEntry, style: "short" | "long" = "long") {
  const end = endOf(entry);
  if (entry.date && end) return formatDays(entry.date, end);
  return entry.date ? formatDate(entry.date, style) : "No date";
}

/** Certifications, plans and goals, on a calendar of every year of diving. */
export function TrainingPage() {
  const { dives, training, problem } = useLog();
  const today = dayOfClock(new Date());
  const all = useMemo(() => dives ?? [], [dives]);
  const { earned, overdue, next, plans, goals } = useMemo(
    () => sortTraining(training, today),
    [training, today],
  );
  const years = useMemo(() => calendarOf(training, all, today), [training, all, today]);
  const unlisted = useMemo(() => unlistedCourses(training, all), [training, all]);
  const first = years.at(-1)?.year;

  return (
    <>
      <title>Training · Bottom Time</title>
      <h1 className="heading">
        {first !== undefined ? (
          `Since ${first}`
        ) : dives || problem ? (
          "Training"
        ) : (
          // As tall as it will be, so that nothing moves once the year is known.
          <>
            Since <span className="training-blank">{today.slice(0, 4)}</span>
          </>
        )}
      </h1>
      <LoadProblem />
      {(dives || !problem) && (
        <div className="training-add">
          {dives && training.length === 0 && (
            <p>
              Add a certification you have, or one you want. A date can be only a year, and nothing
              is required.
            </p>
          )}
          <Link href="/training/new" className="button">
            Add a certification or goal
          </Link>
        </div>
      )}
      {overdue.map((entry) => (
        <div key={entry.id} className="notice">
          <p>
            Did you finish {entry.name ?? "what you planned"}? It was planned for {whenOf(entry)}.
          </p>
          <Link href={`${pageOf(entry)}/edit?earned`} className="button">
            Yes, I have it
          </Link>
          <Link href={`${pageOf(entry)}/edit`} className="button">
            Change the plan
          </Link>
        </div>
      ))}
      {unlisted[0] && (
        <div className="notice">
          <p>You have training dives for {unlisted[0]}, which isn't here yet.</p>
          <Link
            href={`/training/new?${new URLSearchParams({ name: unlisted[0] })}`}
            className="button"
          >
            Add it
          </Link>
        </div>
      )}

      {years.length > 0 && <Calendar years={years} today={today} />}
      {next && <Next entry={next} today={today} />}
      {plans.length > 0 && (
        <section className="training-part">
          <h2>After that</h2>
          <ul className="training-list">
            {plans.map((entry) => (
              <Row key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}
      {goals.length > 0 && (
        <section className="training-part">
          <h2>{goals.length === 1 ? "Goal" : "Goals"}</h2>
          <ul className="goals">
            {goals.map((entry) => (
              <Goal key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}
      {earned.length > 0 && (
        <section className="training-part">
          <h2>{earned.length} earned</h2>
          <ul className="training-list">
            {earned.map((entry) => (
              <Row key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Calendar({ years, today }: { years: Year[]; today: string }) {
  const [units] = useUnits();
  const [year, month] = today.split("-").map(Number);
  const months = years.flatMap(({ months }) => months);
  return (
    <section className="calendar" aria-label="Calendar">
      <div className="calendar-year calendar-names" aria-hidden="true">
        <div className="calendar-months">
          {MONTHS.map((name) => (
            <span key={name}>{name[0]}</span>
          ))}
        </div>
      </div>
      <ol>
        {years.map((one) => (
          <li key={one.year} className="calendar-year">
            <b>{one.year}</b>
            <Months year={one} now={one.year === year ? month : undefined} />
            {/* The cells are for the eye. Their dives are in the list of dives. */}
            <ul className="calendar-entries">
              {one.entries.map((entry) => (
                <li key={entry.id}>
                  <Link href={pageOf(entry)}>{nameOf(entry)}</Link>{" "}
                  <span>
                    {entry.date?.split("-")[1]
                      ? formatDate(entry.date.slice(0, 7)).slice(0, 3)
                      : entry.kind === "earned"
                        ? "month not recorded"
                        : "no month yet"}
                    <span className="visually-hidden">, {KINDS[entry.kind].toLowerCase()}</span>
                  </span>
                </li>
              ))}
              {one.datelessDives > 0 && (
                <li className="calendar-dateless">
                  <span>{countDives(one.datelessDives)}, month not recorded</span>
                </li>
              )}
            </ul>
          </li>
        ))}
      </ol>
      <div className="calendar-key" aria-hidden="true">
        <span>
          <i className="calendar-now" />
          This month
        </span>
        {months.some(({ maxDepthMeters }) => maxDepthMeters !== undefined) && (
          <span>
            <i style={{ background: "var(--depth-3)" }} />
            Deepest dive that month, in {unitFor("depth", units).symbol}
          </span>
        )}
        {months.some(({ isCertified }) => isCertified) && (
          <span>
            <i className="is-certified" />
            Certified
          </span>
        )}
        {months.some(({ isPlanned }) => isPlanned) && (
          <span>
            <i className="is-planned" />
            Planned
          </span>
        )}
      </div>
    </section>
  );
}

function Months({ year, now }: { year: Year; now: number | undefined }) {
  const isKnown = ({ hasDives, isCertified, isPlanned }: Month) =>
    hasDives || isCertified || isPlanned;
  const isMonthKnown =
    year.months.some(isKnown) || year.entries.some(({ date }) => date?.includes("-"));
  const hasSome = year.datelessDives > 0 || year.entries.length > 0;
  if (hasSome && now === undefined && !isMonthKnown) {
    return (
      <div className="calendar-unknown" aria-hidden="true">
        {year.datelessDives > 0 || year.entries.some(({ kind }) => kind === "earned")
          ? "Month not recorded"
          : "No month yet"}
      </div>
    );
  }
  return (
    <div className="calendar-months" aria-hidden="true">
      {year.months.map((month, index) => (
        <Cell key={MONTHS[index]} month={month} isNow={index + 1 === now} />
      ))}
    </div>
  );
}

function Cell({ month, isNow }: { month: Month; isNow: boolean }) {
  const [units] = useUnits();
  const { maxDepthMeters: depth, hasDives, isCertified, isPlanned } = month;
  const band = depth === undefined ? undefined : bandOf(depth);
  const shown =
    depth === undefined ? undefined : Math.round(unitFor("depth", units).fromMetric(depth));
  const className = [
    "calendar-month",
    isNow && "calendar-now",
    shown !== undefined && shown >= 100 && "is-three-digits",
    isCertified && "is-certified",
    isPlanned && !isCertified && "is-planned",
    !hasDives && !isCertified && !isPlanned && "is-empty",
  ];
  return (
    <span
      className={className.filter(Boolean).join(" ")}
      style={
        band === undefined
          ? undefined
          : {
              background: `var(--depth-${band})`,
              color: band < 3 ? "var(--on-shallow)" : "var(--on-deep)",
            }
      }
    >
      {shown ?? (hasDives ? "–" : null)}
    </span>
  );
}

/** What comes first, with what to do before it. */
function Next({ entry, today }: { entry: TrainingEntry; today: string }) {
  const { dives = [] } = useLog();
  const days = daysUntil(entry.date, today);
  const training = divesFor(entry, dives).length;
  return (
    <section className="training-part training-next">
      <div>
        <h2>Next</h2>
        <p className="training-name">
          <Link href={pageOf(entry)}>{nameOf(entry)}</Link>
        </p>
        <p className="training-days">
          {days === undefined
            ? whenOf(entry)
            : days > 0
              ? `${days} ${days === 1 ? "day" : "days"}`
              : days === 0
                ? "Today"
                : "Now"}
        </p>
        <p className="training-about">
          {[days !== undefined && whenOf(entry), entry.place, entry.agency]
            .filter(Boolean)
            .join(", ")}
          {training > 0 && `. ${countDives(training)} done`}
        </p>
        <div className="training-buttons">
          <CourseLink entry={entry} isButton />
          <Link href={`${pageOf(entry)}/edit`} className="button">
            Change the plan
          </Link>
        </div>
      </div>
      {(entry.todo || entry.classwork) && (
        <div className="training-steps">
          <Steps entry={entry} of="todo" />
          <Steps entry={entry} of="classwork" />
        </div>
      )}
    </section>
  );
}

const STEPS = { todo: "To do first", classwork: "Classroom work" };

/** Ticked right here, without opening the form. */
function Steps({ entry, of }: { entry: TrainingEntry; of: keyof typeof STEPS }) {
  const { changeTraining } = useLog();
  const [problem, setProblem] = useState<string>();
  useClearOnceBack(setProblem);
  /** Those being saved, and what they will be. They show at once, and several can wait. */
  const [saving, setSaving] = useState<{ index: number; isDone: boolean }[]>([]);
  const steps = entry[of];
  if (!steps) return null;

  const tick = async (index: number, isDone: boolean) => {
    const mine = { shown: steps, index, isDone };
    setSaving((all) => [...all, mine]);
    setProblem(undefined);
    try {
      await changeTraining((all) => tickStep(all, entry.id, of, mine));
    } catch (error) {
      setProblem(`Not saved. ${messageOf(error)}`);
    }
    setSaving((all) => all.filter((one) => one !== mine));
  };

  return (
    <div>
      <h2>{STEPS[of]}</h2>
      <ul className="todo">
        {steps.map(({ text, isDone }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: texts can repeat, and nothing moves
          <li key={index}>
            <label>
              <input
                type="checkbox"
                checked={saving.findLast((one) => one.index === index)?.isDone ?? isDone}
                onChange={(event) => tick(index, event.target.checked)}
              />
              <span>{text}</span>
            </label>
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="training-problem">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Opens the page of the agency, or the one that was typed. */
function CourseLink({ entry, isButton = false }: { entry: TrainingEntry; isButton?: boolean }) {
  const link = linkOf(entry);
  if (!link) return null;
  const agency = !entry.link && findCourse(entry.name, entry.agency)?.agency;
  const [where, spoken] = agency ? [`At ${agency}`, `at ${agency}`] : ["Web page", "web page"];
  return (
    <a
      href={link}
      target="_blank"
      rel="noreferrer"
      className={isButton ? "button button-out" : "training-link"}
      aria-label={`${nameOf(entry)}: ${spoken}, opens in a new tab`}
    >
      {where} <span aria-hidden="true">↗</span>
    </a>
  );
}

function Row({ entry }: { entry: TrainingEntry }) {
  const { dives = [] } = useLog();
  const made = divesFor(entry, dives).length;
  const about = [
    entry.isDry && "Classroom only",
    made > 0 && `${made} training ${made === 1 ? "dive" : "dives"}`,
  ].filter(Boolean);
  return (
    <li className="training-row">
      <div>
        <p className="training-name">
          <Link href={pageOf(entry)}>{nameOf(entry)}</Link>
        </p>
        {about.length > 0 && <p className="training-made">{about.join(", ")}</p>}
      </div>
      <span className="training-who">{entry.agency}</span>
      <span className="training-where">{entry.place}</span>
      <span className="training-when">{whenOf(entry, "short")}</span>
      <CourseLink entry={entry} />
    </li>
  );
}

function Goal({ entry }: { entry: TrainingEntry }) {
  const about = [entry.date && `By ${whenOf(entry)}`, entry.place].filter(Boolean);
  return (
    <li>
      <p className="training-name">
        <Link href={pageOf(entry)}>{nameOf(entry)}</Link>
      </p>
      {about.length > 0 && <p className="training-about">{about.join(", ")}</p>}
      <Bars entry={entry} />
      <CourseLink entry={entry} />
    </li>
  );
}

/** How far a goal is. */
function Bars({ entry }: { entry: TrainingEntry }) {
  const { training, dives = [] } = useLog();
  return progressOf(entry, training, dives).map(({ what, have, need, counted = [] }) => (
    <div key={what} className="progress">
      <span>{what === "dives" ? "Dives" : "Specialties"}</span>
      <span>
        {have} of {need}
      </span>
      <div aria-hidden="true">
        <div style={{ width: `${Math.min(1, have / need) * 100}%` }} />
      </div>
      {counted.length > 0 && <small>{counted.join(", ")}</small>}
    </div>
  ));
}

/** One of them, with its dives. */
export function OneTraining({ id }: { id: string }) {
  const { dives, training, problem } = useLog();
  const entry = training.find((one) => one.id === id);
  if (!entry && dives) return <NotFound />;
  if (!entry) {
    return (
      <>
        <title>Training · Bottom Time</title>
        <h1 className="heading">Training</h1>
        {!problem && <div className="dive-line" />}
        <LoadProblem />
      </>
    );
  }
  const name = nameOf(entry);
  const made = divesFor(entry, dives ?? []);
  const isEarned = entry.kind === "earned";
  const facts = known([
    [isEarned ? "Certified" : "When", whenOf(entry)],
    ["Agency", entry.agency],
    ["Where", entry.place],
    ["Dive centre", entry.diveCenter],
    ["Instructor", entry.instructor],
    ["Certification number", entry.number],
    ["Taught with", entry.isDry && "Classroom work only"],
  ]);
  return (
    <>
      <title>{`${name} · Bottom Time`}</title>
      <BackLink about={entry.id} otherwise="/training" />
      <h1 className={`title ${titleClass(name)}`}>{name}</h1>
      <div className="dive-line">
        <span>{KINDS[entry.kind]}</span>
        <span className="dive-buttons">
          <CourseLink entry={entry} isButton />
          <Link href={`${pageOf(entry)}/edit`} className="button">
            Edit
          </Link>
        </span>
      </div>
      <LoadProblem />
      {made.length > 0 && <MadeFor dives={made} />}
      <div className="dive-sections">
        <section>
          <h2>Details</h2>
          <Table rows={facts} className="facts" />
          <Bars entry={entry} />
        </section>
        <Steps entry={entry} of="todo" />
        {isEarned && entry.classwork ? (
          <section>
            <h2>{STEPS.classwork}</h2>
            <ul className="plain-list">
              {entry.classwork.map(({ text }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: texts can repeat, and nothing moves
                <li key={index}>{text}</li>
              ))}
            </ul>
          </section>
        ) : (
          <Steps entry={entry} of="classwork" />
        )}
        {entry.notes && <p className="dive-notes training-notes">{entry.notes}</p>}
        {made.length === 0 && entry.name && !entry.isDry && entry.kind !== "goal" && (
          <section>
            <h2>Training dives</h2>
            <p>
              None yet. On a dive, choose Training and type {entry.name} as its course, and it shows
              up here.
            </p>
          </section>
        )}
      </div>
    </>
  );
}

/** The dives hanging from the surface, as in the list of dives. */
function MadeFor({ dives }: { dives: Dive[] }) {
  const [units] = useUnits();
  const { box, isPouring, onScroll, styleOf } = useColumns<HTMLUListElement>({
    count: dives.length,
  });
  const deepest = Math.max(30, ...dives.map(({ maxDepthMeters = 0 }) => maxDepthMeters));
  const pixelsPerMeter = 230 / deepest;
  return (
    <section>
      <h2 className="training-dives-title">
        {dives.length} training {dives.length === 1 ? "dive" : "dives"}
      </h2>
      <div className="surface">
        <ul className={`training-dives ${isPouring ? POURING : ""}`} ref={box} onScroll={onScroll}>
          {dives.map((dive, index) => (
            <li key={dive.id} style={styleOf(index, (dive.maxDepthMeters ?? 0) * pixelsPerMeter)}>
              {dive.maxDepthMeters === undefined ? (
                <div className="column-unknown" />
              ) : (
                <WaterColumn
                  depth={dive.maxDepthMeters}
                  pixelsPerMeter={pixelsPerMeter}
                  beside={waterBeside(dives, index)}
                />
              )}
              <div
                className={`training-dive ${dive.maxDepthMeters === undefined ? "" : "sinks-along"}`}
              >
                <span className="training-depth">
                  {dive.maxDepthMeters === undefined
                    ? "No depth"
                    : format(dive.maxDepthMeters, "depth", units)}
                </span>
                <Link href={`/dives/${dive.id}`} className="training-name">
                  {dive.siteName ?? "Site not recorded"}
                </Link>
                <span>{dive.date ? formatDate(dive.date) : "No date"}</span>
              </div>
            </li>
          ))}
        </ul>
        <Waterline box={box} surfaces={inColumns} />
      </div>
    </section>
  );
}
