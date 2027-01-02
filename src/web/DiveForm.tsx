import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { animalsIn, finishLast, knownAnimals } from "../core/animals";
import { changedTraits, offersOf } from "../core/around";
import type { Dive, DiveFields } from "../core/dive";
import {
  type Draft,
  type Errors,
  type FieldKey,
  fieldsOf,
  fillIn,
  fromDraft,
  keepsPosition,
  NUMBERS,
  type NumberKey,
  type Pick,
  pickSite,
  sameTrip,
  setNumber,
  setText,
  switchUnits,
  type TextKey,
  toDraft,
  undoPick,
  withOwnPlace,
} from "../core/draft";
import { countPhotos, photosLostWith } from "../core/photos";
import type { SiteFields } from "../core/places";
import type { KnownSite } from "../core/sites";
import { unitFor } from "../core/units";
import { askAround } from "./Around";
import { BackLink } from "./BackLink";
import { MONTH_OPTIONS, SelectField, TextField, type TextProps } from "./Fields";
import { LoadProblem } from "./LoadProblem";
import { useLog } from "./log";
import { gain, Tally } from "./motion/Tally";
import { NotFound } from "./NotFound";
import { SiteSuggestions } from "./SiteSuggestions";
import { Suggestions } from "./Suggestions";
import { useSaving } from "./saving";
import { isAbout, stepsTo, useReturn } from "./trail";
import { UnitsSwitch, useUnits } from "./units";

/** The page to show after saving: of the dive, with a question if what was entered may go for others too. */
function pageAfter(saved: Dive, before: DiveFields, dives: Dive[] = []) {
  const traits = changedTraits(before, saved);
  return offersOf(saved, dives, traits).length > 0
    ? askAround(saved.id, traits)
    : `/dives/${saved.id}`;
}

/** How far back a form of a dive was opened from, if what comes after it can go on there. */
const stepsToOpener = (id: string) =>
  stepsTo(
    (page) =>
      [`/dives/${id}`, `/dives/${id}/code`, "/dives/place"].includes(page.replace(/\?same=.*/, "")),
    // Its map couldn't be drawn, and the position was typed instead.
    (page) => page === `/dives/place?dive=${id}`,
  );

export interface PageProps {
  /** Takes the question to ask before leaving, or nothing once all is saved. */
  setUnsaved: (question: string | undefined) => void;
}

export function AddDivePage({ setUnsaved }: PageProps) {
  const { dives, add } = useLog();
  const leave = useReturn();
  // A new one gives a new form after saving. Its dive has an id before it is sent, so that trying again after a lost
  // answer doesn't add it twice.
  const [start, setStart] = useState<{ id: string; fields: DiveFields; saved?: string }>(() => ({
    id: crypto.randomUUID(),
    fields: {},
  }));
  const sent = useRef<DiveFields[]>([]);
  const last = dives?.at(-1);

  return (
    <>
      <title>Add a dive · Bottom Time</title>
      <BackLink otherwise={["/dives", "All dives"]} />
      <h1 className="heading">Add a dive</h1>
      <Tally key={`tally ${start.id}`} />
      <DiveForm
        key={start.id}
        initial={start.fields}
        setUnsaved={setUnsaved}
        status={start.saved}
        trip={start.saved || !last ? undefined : sameTrip(fieldsOf(last))}
        onSave={async (fields, another) => {
          const { id } = start;
          const before = sent.current;
          sent.current = [...before, fields];
          const saved = await add(id, fields, before);
          return () => {
            if (dives) gain(dives.length);
            if (!another) return leave(undefined, pageAfter(saved, {}, dives));
            sent.current = [];
            setStart({
              id: crypto.randomUUID(),
              fields: sameTrip(fields),
              saved: `Saved ${fields.siteName ?? "the dive"}. Here is the next one, on the same trip.`,
            });
            window.scrollTo(0, 0);
          };
        }}
      />
    </>
  );
}

const wait = async () => () => {};

export function EditDivePage({ id, setUnsaved }: PageProps & { id: string }) {
  const { dives, problem, update, remove } = useLog();
  const leave = useReturn();
  // The copy being edited. Later changes elsewhere must not slip under it.
  const [dive, setDive] = useState<Dive>();
  const loaded = dives?.find((other) => other.id === id);
  const forAlbum = new URLSearchParams(useSearch()).has("album");
  if (!dive && loaded) setDive(loaded);
  if (!dive && dives) return <NotFound />;

  return (
    <>
      <title>Edit dive · Bottom Time</title>
      <BackLink otherwise={[`/dives/${id}`, "Back to the dive"]} />
      <h1 className="heading">Edit dive</h1>
      <LoadProblem />
      {dive ? (
        <DiveForm
          dive={dive}
          initial={fieldsOf(dive)}
          forAlbum={forAlbum}
          setUnsaved={setUnsaved}
          onSave={async (fields) => {
            const saved = await update(dive, fields);
            return () => leave(stepsToOpener(id), pageAfter(saved, dive, dives));
          }}
          onDelete={async () => {
            await remove(dive);
            return () =>
              leave(
                stepsTo((page) => !isAbout(id)(page)),
                "/dives",
                true,
              );
          }}
        />
      ) : (
        // The empty page while the dive loads.
        !problem && (
          <div inert>
            <DiveForm initial={{}} setUnsaved={setUnsaved} onSave={wait} onDelete={wait} />
          </div>
        )
      )}
    </>
  );
}

interface FormProps extends PageProps {
  /** The one being edited. */
  dive?: Dive;
  initial: DiveFields;
  /** Opened to add the link to an album. */
  forAlbum?: boolean;
  /** Said at the top, such as that the last dive was saved. */
  status?: string | undefined;
  /** What can be copied from the last dive. */
  trip?: DiveFields | undefined;
  /** Resolves to what comes next, which is skipped if the page was left in the meantime. */
  onSave: (fields: DiveFields, another: boolean) => Promise<() => void>;
  /** Given when the dive already exists. */
  onDelete?: () => Promise<() => void>;
}

const COMMON: FieldKey[] = [
  "siteName",
  "place",
  "country",
  "year",
  "month",
  "day",
  "entryTime",
  "maxDepthMeters",
  "durationSeconds",
  "minWaterTempCelsius",
  "rating",
  "purpose",
  "course",
  "notes",
];

function DiveForm({
  dive,
  initial,
  forAlbum = false,
  status,
  trip,
  setUnsaved,
  onSave,
  onDelete,
}: FormProps) {
  const [units] = useUnits();
  const [draft, setDraft] = useState(() => toDraft(initial, units));
  const [shownUnits, setShownUnits] = useState(units);
  const [filled, setFilled] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const { form, problem, problemLine, busy, refuse, attempt } = useSaving(setUnsaved);
  const [open, setOpen] = useState(() => forAlbum || usesMore(draft));
  const albumField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (forAlbum) albumField.current?.focus();
  }, [forAlbum]);
  const { dives = [] } = useLog();
  const [naming, setNaming] = useState(false);
  const [picked, setPicked] = useState<Pick>();
  const others = dives.filter(({ id }) => id !== dive?.id);
  const { siteName, place, country } = draft.texts;
  const latitude = draft.numbers.latitude.value;
  const longitude = draft.numbers.longitude.value;
  const known = useMemo(() => animalsIn(dives), [dives]);
  const animals = knownAnimals(known, draft.texts.wildlife);
  const wildlifeBox = useRef<HTMLTextAreaElement>(null);
  const { photos: allPhotos } = useLog();
  const lost = dive ? photosLostWith(dive, dives ?? [], allPhotos) : [];
  const own = lost.filter(({ credit }) => !credit).length;
  const alsoGone = [own > 0 && countPhotos(own), own < lost.length && "its photo of the site"];
  const deleteQuestion = `${["Delete this dive", ...alsoGone].filter(Boolean).join(" and ")} for good?`;
  /** Whether it was last saved with the button at the top, so what went wrong is said there. */
  const [fromTop, setFromTop] = useState(false);

  if (shownUnits !== units) {
    setShownUnits(units);
    setDraft(switchUnits(draft, units));
  }

  const change = (next: Draft, key: FieldKey) => {
    setDraft(next);
    setUnsaved("Leave without saving this dive?");
    setNaming(key === "siteName");
    setErrors(({ [key]: _fixed, ...others }) => others);
  };

  const pickOne = (site: SiteFields, database?: KnownSite[]) => {
    const before = picked ? undoPick(draft, picked) : draft;
    const chosen = database ? withOwnPlace(site, before, database) : site;
    // Without a name, it was found by the position in the form.
    const keeps = !siteName || keepsPosition(before, chosen, dive);
    const next = pickSite(before, chosen, units, keeps);
    change(next, "siteName");
    setPicked({ before, after: next });
    setNaming(false);
    // The position is in there.
    setOpen(open || usesMore(next));
    setFilled(true);
    form.current?.querySelector("textarea")?.focus();
  };

  // After "Save and add the next", carry on typing.
  useEffect(() => {
    if (status) form.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [status, form]);

  const save = (another: boolean) => {
    const result = fromDraft(draft, initial);
    // A half-typed time reads as empty, so only the browser knows it is there.
    const time = form.current?.querySelector<HTMLInputElement>('input[type="time"]');
    const errors: Errors = "errors" in result ? result.errors : {};
    if (time?.validity.badInput) errors.entryTime = "Finish the time, or clear it.";
    if ("errors" in result || errors.entryTime) {
      setErrors(errors);
      refuse();
      if (Object.keys(errors).some((key) => !COMMON.includes(key as FieldKey))) {
        setOpen(true);
      }
      return;
    }
    // Another field may have put it right.
    setErrors({});
    attempt("saved", () => onSave(result.fields, another));
  };

  const whatWentWrong = problem && (
    <p role="alert" className="form-problem" ref={problemLine}>
      {problem}
    </p>
  );

  const text = (key: TextKey, label: string, props: Partial<TextProps> = {}) => (
    <TextField
      label={label}
      value={draft.texts[key]}
      error={errors[key]}
      onChange={(value) => change(setText(draft, key, value), key)}
      {...props}
    />
  );
  const number = (key: NumberKey, label: string, hint?: string) => (
    <TextField
      label={label}
      unit={unitFor(NUMBERS[key], units).symbol}
      hint={hint}
      // Phones leave the minus sign off their number pads.
      inputMode={CAN_BE_NEGATIVE.includes(key) ? "text" : "decimal"}
      value={draft.numbers[key].text}
      error={errors[key]}
      onChange={(value) => change(setNumber(draft, key, value, units), key)}
    />
  );
  const choice = (key: TextKey, label: string, options: [string, string][]) => (
    <SelectField
      label={label}
      options={options}
      value={draft.texts[key]}
      error={errors[key]}
      onChange={(value) => change(setText(draft, key, value), key)}
    />
  );

  return (
    <form
      ref={form}
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setFromTop(false);
        save(false);
      }}
    >
      <div className="form-top">
        <p role="status">
          {filled
            ? "Filled in. Change what's different."
            : (status ?? "Fill in what you know. Everything can be left empty.")}
        </p>
        {trip && Object.keys(trip).length > 0 && (
          <button
            type="button"
            className="button"
            onClick={() => {
              const next = fillIn(draft, trip, units);
              setDraft(next);
              setOpen(open || usesMore(next));
              setFilled(true);
            }}
          >
            Same trip as the last one
          </button>
        )}
        <UnitsSwitch />
      </div>
      {/* Stays in view, so that a small change takes no scrolling. */}
      {onDelete && (
        <div className="form-save">
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => {
              setFromTop(true);
              save(false);
            }}
          >
            Save dive
          </button>
          {fromTop && whatWentWrong}
        </div>
      )}

      <div className="fields">
        {text("siteName", "Dive site", {
          className: "field-wide field-name",
          grows: true,
          onChange: (value) => {
            // Another name after all, so what came with the one that was picked goes again.
            const before = picked ? undoPick(draft, picked) : draft;
            setPicked(undefined);
            change(setText(before, "siteName", value), "siteName");
          },
        })}
        <SiteSuggestions
          fields={{
            ...(siteName && { siteName }),
            ...(place && { place }),
            ...(country && { country }),
            // While half typed, they are no number yet.
            ...(Number.isFinite(latitude) && { latitude }),
            ...(Number.isFinite(longitude) && { longitude }),
          }}
          typing={naming}
          dives={others}
          onPick={pickOne}
        />
        {text("place", "Island, town or area", { className: "field-wide-on-phone" })}
        {text("country", "Country", { className: "field-wide-on-phone" })}
        <fieldset className="field-date">
          <legend className="visually-hidden">Date</legend>
          {text("year", "Year", { inputMode: "numeric" })}
          {choice("month", "Month", MONTH_OPTIONS)}
          {text("day", "Day", { inputMode: "numeric" })}
        </fieldset>
        {text("entryTime", "Time in, at the dive site", { type: "time" })}
        {number("maxDepthMeters", "Deepest")}
        {number("durationSeconds", "Dive time")}
        {number("minWaterTempCelsius", "Coldest water")}
        {choice(
          "rating",
          "Rating",
          ["1", "2", "3", "4", "5"].map((stars) => [stars, `${stars} of 5`]),
        )}
        {choice("purpose", "Training or fun", [
          ["training", "Training"],
          ["fun", "Fun"],
        ])}
        {draft.texts.purpose === "training" &&
          text("course", "Course", { hint: "Such as Rescue Diver" })}
        {text("notes", "Notes", { rows: 4, className: "field-wide" })}
      </div>

      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>More details</summary>
        <Group title="Conditions">
          {number("maxWaterTempCelsius", "Warmest water")}
          {number("airTempCelsius", "Air")}
          {number("visibilityMeters", "Visibility")}
          {choice("current", "Current", [
            ["none", "None"],
            ["light", "Light"],
            ["moderate", "Moderate"],
            ["strong", "Strong"],
          ])}
          {choice("waterType", "Water", [
            ["salt", "Salt"],
            ["fresh", "Fresh"],
            ["brackish", "Brackish"],
          ])}
          {choice("entryType", "Entry", [
            ["shore", "Shore"],
            ["boat", "Boat"],
          ])}
        </Group>
        <Group title="Gas and gear">
          {number("startBar", "Pressure at the start")}
          {number("endBar", "Pressure at the end")}
          {number("oxygenPercent", "Oxygen", "Air is 21")}
          {number("volumeLiters", "Tank size", "An aluminium 80 is 11.1")}
          {choice("material", "Tank material", [
            ["steel", "Steel"],
            ["aluminium", "Aluminium"],
          ])}
          {number("weightKilograms", "Weight")}
          {text("suit", "Suit")}
        </Group>
        <Group title="People and wildlife">
          {text("buddies", "Buddies", { rows: 3, hint: "One on each line" })}
          {text("wildlife", "Seen", { box: wildlifeBox, rows: 3, hint: "One on each line" })}
          {animals.length > 0 && (
            <Suggestions
              title="Seen before:"
              typing
              labels={animals}
              onPick={(index) => {
                const list = finishLast(draft.texts.wildlife, animals[index] ?? "");
                change(setText(draft, "wildlife", list), "wildlife");
                wildlifeBox.current?.focus();
              }}
            />
          )}
          {text("guide", "Guide")}
          {text("diveCenter", "Dive centre")}
        </Group>
        <Group title="Record">
          {number("diveNumber", "Dive number")}
          {number("avgDepthMeters", "Average depth")}
          {number("latitude", "Latitude", "South is negative")}
          {number("longitude", "Longitude", "West is negative")}
          {text("albumLink", "Photo album", {
            inputMode: "url",
            input: albumField,
            className: "field-wide",
            hint: "The link to an album, such as one in Google Photos",
          })}
        </Group>
      </details>

      {!fromTop && whatWentWrong}
      <div className="form-actions">
        <button type="submit" className="button button-main" aria-disabled={busy}>
          Save dive
        </button>
        {onDelete ? (
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => {
              // Asking during a save would be for nothing.
              if (!busy && window.confirm(deleteQuestion)) {
                setFromTop(false);
                attempt("deleted", onDelete);
              }
            }}
          >
            Delete dive
          </button>
        ) : (
          <button type="button" className="button" aria-disabled={busy} onClick={() => save(true)}>
            Save and add the next
          </button>
        )}
      </div>
    </form>
  );
}

const CAN_BE_NEGATIVE: NumberKey[] = [
  "minWaterTempCelsius",
  "maxWaterTempCelsius",
  "airTempCelsius",
  "latitude",
  "longitude",
];

/** Whether anything under "More details" is filled in. */
const usesMore = ({ texts, numbers }: Draft) =>
  [...Object.entries(texts), ...Object.entries(numbers).map(([key, { text }]) => [key, text])].some(
    ([key, text]) => text && !COMMON.includes(key as FieldKey),
  );

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="group">
      <legend>{title}</legend>
      <div className="fields">{children}</div>
    </fieldset>
  );
}
