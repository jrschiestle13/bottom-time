import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { suggestCourses } from "../../core/courses";
import { type TrainingEntry, type TrainingKind, withEntry } from "../../core/training";
import { type Errors, type TextKey, type Texts, textsOf, toEntry } from "../../core/training-draft";
import { Unreachable } from "../api";
import type { PageProps } from "../DiveForm";
import { MONTH_OPTIONS, SelectField, TextField, type TextProps } from "../Fields";
import { LoadProblem } from "../LoadProblem";
import { messageOf, useClearOnceBack, useLog } from "../log";
import { NotFound } from "../NotFound";
import { Suggestions } from "../Suggestions";

export function AddTrainingPage({ setUnsaved }: PageProps) {
  const [params] = useSearchParams();
  // It has an id before it is sent, so that trying again after a lost answer doesn't add it twice.
  const [entry] = useState((): TrainingEntry => {
    const name = params.get("name")?.trim();
    return { id: crypto.randomUUID(), kind: "earned", ...(name && { name }) };
  });
  return (
    <>
      <title>Add training · Bottom Time</title>
      <h1 className="heading">Add training</h1>
      <TrainingForm entry={entry} isNew setUnsaved={setUnsaved} />
    </>
  );
}

export function EditTrainingPage({ id, setUnsaved }: PageProps & { id: string }) {
  const { training, dives, problem } = useLog();
  const [params] = useSearchParams();
  const isDone = params.has("earned");
  // The copy being edited. Later changes elsewhere must not slip under it.
  const [entry, setEntry] = useState<TrainingEntry>();
  const loaded = training.find((one) => one.id === id);
  if (!entry && loaded) setEntry(loaded);
  if (!entry && dives) return <NotFound />;
  return (
    <>
      <title>Edit training · Bottom Time</title>
      <h1 className="heading">Edit training</h1>
      <LoadProblem />
      {entry ? (
        <TrainingForm
          entry={isDone ? { ...entry, kind: "earned" } : entry}
          status={isDone ? "Check the date, and add what you know now. Then save." : undefined}
          setUnsaved={setUnsaved}
        />
      ) : (
        !problem && <div className="form-top" />
      )}
    </>
  );
}

const KINDS: [TrainingKind, string][] = [
  ["earned", "I have it"],
  ["planned", "Planned"],
  ["goal", "Goal"],
];

/** Those that only make sense for some. One that has something in it is always shown. */
const ONLY_FOR: Partial<Record<TextKey, TrainingKind[]>> = {
  days: ["planned"],
  diveCenter: ["earned", "planned"],
  instructor: ["earned"],
  number: ["earned"],
  todo: ["planned", "goal"],
  classwork: [],
  dives: ["goal"],
  specialties: ["goal"],
};

function TrainingForm({
  entry,
  isNew = false,
  status = "Fill in what you know. Everything can be left empty.",
  setUnsaved,
}: PageProps & { entry: TrainingEntry; isNew?: boolean; status?: string | undefined }) {
  const { training, saveTraining, ready } = useLog();
  const [, navigate] = useLocation();
  const [kind, setKind] = useState(entry.kind);
  const [isDry, setIsDry] = useState(entry.isDry ?? false);
  const [texts, setTexts] = useState(() => textsOf(entry));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string>();
  useClearOnceBack(setProblem);
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const agencyBox = useRef<HTMLDivElement>(null);
  const running = useRef(false);
  const shown = useRef(true);

  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      // However the form is left, including with the browser's back button.
      setUnsaved(undefined);
    };
  }, [setUnsaved]);

  // Take the reader to the first mistake, once it is on the page.
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (!refusals) return;
    const mistake = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    mistake?.focus();
    mistake?.closest(".field")?.scrollIntoView({ block: "nearest" });
  }, [refusals]);

  const edit = (changed: Partial<Texts>) => {
    setTexts((now) => ({ ...now, ...changed }));
    setUnsaved("Leave without saving this?");
    setErrors((now) =>
      Object.fromEntries(Object.entries(now).filter(([key]) => !(key in changed))),
    );
  };

  /** Saves all of them, with this one changed or taken out. */
  const save = async (list: TrainingEntry[], what: "saved" | "deleted", next: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await ready();
      await saveTraining(list);
      if (!shown.current) return;
      setUnsaved(undefined);
      navigate(next);
    } catch (error) {
      setProblem(
        error instanceof Unreachable
          ? `Can't reach the log, so this may not be ${what} yet. Check your connection.`
          : `Not ${what} yet. ${messageOf(error)}`,
      );
      setBusy(false);
      running.current = false;
    }
  };

  const submit = () => {
    const result = toEntry(texts, { ...entry, kind, isDry: isDry || undefined });
    if ("errors" in result) {
      setErrors(result.errors);
      setRefusals((count) => count + 1);
      setProblem("Not saved yet. Fix the marked fields.");
      return;
    }
    setErrors({});
    save(withEntry(training, result.entry), "saved", "/training");
  };

  const text = (key: TextKey, label: string, props: Partial<TextProps> = {}) => {
    const kinds = key === "classwork" && isDry ? undefined : ONLY_FOR[key];
    if (kinds && !kinds.includes(kind) && !texts[key] && !errors[key]) return null;
    return (
      <TextField
        label={label}
        value={texts[key]}
        error={errors[key]}
        onChange={(value) => {
          setNaming(key === "name");
          edit({ [key]: value });
        }}
        {...props}
      />
    );
  };

  const courses = naming ? suggestCourses(texts.name) : [];

  return (
    <form
      ref={form}
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="form-top">
        <p role="status">{status}</p>
        <fieldset className="choices">
          <legend className="visually-hidden">What it is</legend>
          {KINDS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="choice"
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                edit({});
              }}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="fields">
        {text("name", "Certification or goal", { className: "field-wide field-name", grows: true })}
        {courses.length > 0 && (
          <Suggestions
            title="Courses:"
            typing
            labels={courses.map(({ name, agency }) => `${name}, ${agency}`)}
            onPick={(index) => {
              const course = courses[index];
              if (!course) return;
              setNaming(false);
              edit({ name: course.name, agency: course.agency });
              if (course.isDry) setIsDry(true);
              // The button that was pressed is gone.
              agencyBox.current?.querySelector("input")?.focus();
            }}
          />
        )}
        <div ref={agencyBox}>{text("agency", "Agency", { hint: "Such as PADI or SSI" })}</div>
        {text("place", "Where")}
        <fieldset className="field-date">
          <legend className="visually-hidden">Date</legend>
          {text("year", "Year", { inputMode: "numeric" })}
          <SelectField
            label="Month"
            options={MONTH_OPTIONS}
            value={texts.month}
            error={errors.month}
            onChange={(month) => edit({ month })}
          />
          {text("day", kind === "planned" ? "First day" : "Day", { inputMode: "numeric" })}
        </fieldset>
        {kind !== "goal" && (
          <SelectField
            label="Taught with"
            options={[["dry", "Classroom work only"]]}
            empty="Dives"
            value={isDry ? "dry" : ""}
            onChange={(value) => {
              setIsDry(value === "dry");
              edit({});
            }}
          />
        )}
        {text("days", "Number of days", {
          inputMode: "numeric",
          hint: "If it takes more than one",
        })}
        {text("dives", "Dives to reach", { inputMode: "numeric" })}
        {text("specialties", "Specialties to reach", {
          inputMode: "numeric",
          hint: "Counts courses from the list, of the same agency",
        })}
        {text("diveCenter", "Dive centre")}
        {text("instructor", "Instructor")}
        {text("number", "Certification number")}
        {text("classwork", "Classroom work", {
          rows: 4,
          className: "field-wide",
          hint: "One on each line, such as Theory, Skills practice or Exam",
        })}
        {text("todo", "To do first", {
          rows: 4,
          className: "field-wide",
          hint: "One on each line",
        })}
        {text("notes", "Notes", { rows: 4, className: "field-wide" })}
        {text("link", "Web page", {
          className: "field-wide",
          hint: "Known courses of PADI and SSI get one by themselves",
        })}
      </div>
      {problem && (
        <p role="alert" className="form-problem">
          {problem}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="button button-main" aria-disabled={busy}>
          Save
        </button>
        {!isNew && (
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => {
              if (!busy && window.confirm(`Delete ${entry.name ?? "this"} for good?`)) {
                const rest = training.filter(({ id }) => id !== entry.id);
                save(rest, "deleted", "/training");
              }
            }}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
