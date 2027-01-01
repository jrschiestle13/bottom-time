import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { animalKey, withFavourite } from "../core/animals";
import type { Dive, DiveFields } from "../core/dive";
import { oldestFirst } from "../core/logbook";
import { type Regroup, regroup } from "../core/match";
import { type Photo, photosLostWith } from "../core/photos";
import type { PlaceGroup } from "../core/place-groups";
import { type StoredDive, toDive } from "../core/source";
import type { TrainingEntry } from "../core/training";
import * as api from "./api";
import { isInstalled, keepLog, readLog } from "./offline";
import type { Ready } from "./pictures";

interface Log {
  /** Every dive, in the order they were added. Undefined until loaded. */
  dives: Dive[] | undefined;
  /** Why loading failed, in words. */
  problem: string | undefined;
  /** The diver's own names for places. */
  groups: PlaceGroup[];
  /** Certifications, plans and goals, in the order they were added. */
  training: TrainingEntry[];
  /** Every photo, in the order they were added. */
  photos: Photo[];
  /** Whether there is storage for more. */
  canKeepPhotos: boolean;
  /** How Google knows this deployment, if it was set up to choose from Google Photos. */
  googleClient: string | undefined;
  /** Whether the login has run out. */
  isLoggedOut: boolean;
  /** When these dives were loaded, if they are the copy on this device because the log can't be reached. */
  copyFrom: Date | undefined;
  /** The problem stays until this has worked. */
  reload: () => Promise<void>;
  /** Before a change. Fails if only a copy is here and the log itself doesn't come soon. */
  ready: () => Promise<void>;
  /** Can be tried again with the same id: see `createDive`. */
  add: (id: string, fields: DiveFields, sent: DiveFields[]) => Promise<Dive>;
  update: (dive: Dive, fields: DiveFields) => Promise<Dive>;
  remove: (dive: Dive) => Promise<void>;
  /** Makes one dive of two, or two of one. */
  regroup: (change: Regroup) => Promise<void>;
  /** Remembers that two dives that look alike are not the same. */
  markDifferent: (dive: StoredDive, other: StoredDive) => Promise<void>;
  saveGroups: (groups: PlaceGroup[]) => Promise<void>;
  /** Changes the list as it is once earlier changes are saved. If it changed elsewhere, this is done again on that. */
  changeTraining: (work: (entries: TrainingEntry[]) => TrainingEntry[]) => Promise<void>;
  addPhoto: (dive: string, ready: Ready) => Promise<void>;
  /** Says which animals are in it, by the names its dive has for them. */
  tagPhoto: (photo: Photo, animals: string[]) => Promise<void>;
  /** Makes it the favourite of an animal instead of any other, or no longer. */
  setFavourite: (photo: Photo, animal: string, isFavourite: boolean) => Promise<void>;
  removePhoto: (photo: Photo) => Promise<void>;
}

/** How many of the newest dives can be opened without a connection, readings and all, before they were looked at. */
const KEPT = 20;
/** A connection can be there and still bring nothing. How long to wait before showing the copy. */
const PATIENCE = 3000;

/** Why nothing can be changed while a copy is shown. */
const ONLY_COPY = "Can't reach the log, so nothing can be saved. Try again once it's back.";

const NO_PLACES: api.Places = { version: 0, groups: [] };
const NO_TRAINING: api.Training = { version: 0, entries: [] };
const NO_PHOTOS: api.Photos = { isOn: false, photos: [] };

const LogContext = createContext<Log | undefined>(undefined);

/** Loads the whole log once. Even thousands of dives without their profiles are small. */
export function LogProvider({ children }: { children: ReactNode }) {
  const [dives, setDives] = useState<Dive[]>();
  const [places, setPlaces] = useState(NO_PLACES);
  const [photos, setPhotos] = useState(NO_PHOTOS);
  const [training, showTraining] = useState(NO_TRAINING);
  /** The newest, for a change that begins before the page has it. */
  const newestTraining = useRef(NO_TRAINING);
  /** One change after the other, since they all save the same list. */
  const trainingQueue = useRef<Promise<unknown>>(Promise.resolve());
  /** How many of those got no answer. What was waiting behind one isn't sent. */
  const stalls = useRef(0);
  const setTraining = useCallback((now: api.Training) => {
    newestTraining.current = now;
    showTraining(now);
  }, []);
  const [problem, setProblem] = useState<string>();
  const [isLoggedOut, setIsLoggedOut] = useState(false);
  const [copyFrom, setCopyFrom] = useState<Date>();
  /** What the dives here are: nothing yet, a copy, or the log itself. */
  const have = useRef<"nothing" | "copy" | "log">("nothing");
  /** Only the latest load counts. */
  const loading = useRef<AbortController>(undefined);
  /** Whether the login had run out when it was last needed. */
  const loggedOut = useRef(false);
  /** When the dives here came from the log. A copy kept after a change is still as old as that. */
  const loadedAt = useRef(new Date());
  /** How many changes were made here. A load that began before one may not have it. */
  const changes = useRef(0);

  const reload = useCallback(async () => {
    loading.current?.abort();
    const mine = new AbortController();
    loading.current = mine;
    const isLatest = () => loading.current === mine;
    let wasRefused = false;
    /** The copy never takes the place of the log itself, and isn't for when there is a connection. */
    const showCopy = async () => {
      const copy = have.current === "nothing" && (await readLog());
      if (!copy || have.current !== "nothing" || !isLatest() || wasRefused) return;
      have.current = "copy";
      setDives(copy.dives.map(toDive));
      setPlaces(copy.places ?? NO_PLACES);
      setPhotos(copy.photos ?? NO_PHOTOS);
      setTraining(copy.training ?? NO_TRAINING);
      setCopyFrom(new Date(copy.at));
      setProblem(undefined);
    };
    const waited = setTimeout(showCopy, PATIENCE);
    try {
      let all: StoredDive[];
      let named: api.Places;
      let pictured: api.Photos;
      let trained: api.Training;
      let before: number;
      do {
        before = changes.current;
        [all, named, pictured, trained] = await Promise.all([
          api.listDives(mine.signal),
          api.fetchPlaces(mine.signal),
          api.fetchPhotos(mine.signal),
          api.fetchTraining(mine.signal),
        ]);
      } while (isLatest() && before !== changes.current);
      if (!isLatest()) return;
      have.current = "log";
      loadedAt.current = new Date();
      setDives(all.map(toDive));
      setPlaces(named);
      setPhotos(pictured);
      setTraining(trained);
      setCopyFrom(undefined);
      setProblem(undefined);
      loggedOut.current = false;
      setIsLoggedOut(false);
    } catch (error) {
      if (!isLatest()) return;
      wasRefused = !(error instanceof api.Unreachable);
      if (!wasRefused) await showCopy();
      // A copy that is on the screen stays, since something may be typed there.
      if (isLatest() && have.current !== "copy") setProblem(messageOf(error));
    } finally {
      clearTimeout(waited);
      if (isLatest()) loading.current = undefined;
    }
  }, [setTraining]);

  useEffect(() => {
    const listen = () => {
      loggedOut.current = true;
      setIsLoggedOut(true);
    };
    window.addEventListener(api.LOGGED_OUT, listen);
    return () => window.removeEventListener(api.LOGGED_OUT, listen);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Back to the log itself as soon as it may be there again, such as after logging in in another window.
  useEffect(() => {
    if (!copyFrom && !isLoggedOut) return;
    const look = () => {
      // Starting over would lose what has already come.
      if (document.visibilityState === "visible" && !loading.current) reload();
    };
    // What was loading before then has stopped.
    window.addEventListener("online", reload);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("online", reload);
      document.removeEventListener("visibilitychange", look);
    };
  }, [copyFrom, isLoggedOut, reload]);

  // The copy on this device follows every change.
  useEffect(() => {
    if (!dives || have.current !== "log" || !isInstalled()) return;
    let isOutdated = false;
    const keep = async () => {
      const kept = { dives: dives.map(({ stored }) => stored), places, photos, training };
      await keepLog(kept, loadedAt.current);
      // So that the browser doesn't clear it to make room.
      await navigator.storage?.persist?.();
      for (const { stored } of oldestFirst(dives).slice(-KEPT).toReversed()) {
        if (isOutdated) return;
        // What fails now is tried again after the next change or start.
        await api.keepOffline(stored).catch(() => {});
      }
    };
    keep().catch(() => {});
    return () => {
      isOutdated = true;
    };
  }, [dives, places, photos, training]);

  const ready = useCallback(async () => {
    const isCopy = () => have.current === "copy";
    if (!isCopy()) return;
    // Starting over would lose what has already come.
    if (!loading.current) reload();
    const giveUp = Date.now() + PATIENCE;
    while (isCopy() && loading.current && Date.now() < giveUp) {
      await new Promise((done) => setTimeout(done, 50));
    }
    // Refusing soon is better than a long wait. The loading itself goes on.
    if (isCopy()) throw new api.ApiError(loggedOut.current ? api.LOGIN_RAN_OUT : ONLY_COPY);
  }, [reload]);

  /** Makes a change. If the dive has changed or gone, fetches the log again, to show what's there. */
  const change = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      await ready();
      try {
        const result = await work();
        changes.current++;
        return result;
      } catch (error) {
        if (error instanceof api.ApiError && (error.status === 409 || error.status === 404)) {
          await reload();
        }
        throw error;
      }
    },
    [ready, reload],
  );

  const log = useMemo<Log>(
    () => ({
      dives,
      groups: places.groups,
      training: training.entries,
      photos: photos.photos,
      canKeepPhotos: photos.isOn,
      googleClient: photos.google,
      problem,
      isLoggedOut,
      copyFrom,
      reload,
      ready,
      add: async (id, fields, sent) => {
        const dive = toDive(await change(() => api.createDive(id, fields, sent)));
        setDives((all) => all && [...all.filter(({ id }) => id !== dive.id), dive]);
        return dive;
      },
      update: async (old, fields) => {
        const dive = toDive(await change(() => api.updateDive(old, fields)));
        setDives((all) => all?.map((other) => (other.id === dive.id ? dive : other)));
        return dive;
      },
      remove: async (dive) => {
        await change(() => api.deleteDive(dive));
        setDives((all) => all?.filter((other) => other.id !== dive.id));
        setPhotos((now) => {
          const lost = photosLostWith(dive, dives ?? [], now.photos);
          return { ...now, photos: now.photos.filter((one) => !lost.includes(one)) };
        });
      },
      regroup: async (plan) => {
        const { version } = await change(() => api.regroupDives(plan));
        setDives((all) => {
          if (!all) return all;
          const now = regroup(
            all.map(({ stored }) => stored),
            plan,
            version,
          ).map(toDive);
          const gone = plan.from.filter(({ id }) => !now.some((dive) => dive.id === id));
          const kept = all.filter(({ id }) => !gone.some((dive) => dive.id === id));
          return [
            ...kept.map((dive) => now.find(({ id }) => id === dive.id) ?? dive),
            ...now.filter(({ id }) => !all.some((dive) => dive.id === id)),
          ];
        });
      },
      markDifferent: async (one, two) => {
        const dive = toDive(await change(() => api.markDifferent(one, two)));
        setDives((all) => all?.map((other) => (other.id === dive.id ? dive : other)));
      },
      saveGroups: async (groups) => {
        setPlaces(await change(() => api.savePlaces(places, groups)));
      },
      changeTraining: (work) => {
        const save = async () => {
          const { current } = newestTraining;
          setTraining(await api.saveTraining(current, work(current.entries)));
        };
        const isChanged = (error: unknown) => error instanceof api.ApiError && error.status === 409;
        const asked = stalls.current;
        const run = async () => {
          // Each would wait as long again for an answer that doesn't come.
          if (stalls.current !== asked) throw new api.Unreachable();
          try {
            await change(save).catch((error) => {
              if (isChanged(error)) return change(save);
              throw error;
            });
          } catch (error) {
            if (error instanceof api.Unreachable) stalls.current++;
            throw error;
          }
        };
        const done = trainingQueue.current.then(run, run);
        trainingQueue.current = done;
        return done;
      },
      addPhoto: async (dive, { photo: made, small, large }) => {
        const photo = { ...made, dive };
        await change(() => api.savePhoto(photo, small, large));
        setPhotos((now) => ({
          ...now,
          photos: (photo.favouriteOf ?? []).reduce(
            (all, key) => withFavourite(all, key, photo.id),
            [...now.photos.filter(({ id }) => id !== photo.id), photo],
          ),
        }));
      },
      tagPhoto: async (photo, animals) => {
        await change(() => api.saveAnimals(photo, animals));
        const { animals: _, ...rest } = photo;
        const tagged = animals.length > 0 ? { ...rest, animals } : rest;
        setPhotos((now) => ({
          ...now,
          photos: now.photos.map((one) => (one.id === photo.id ? tagged : one)),
        }));
      },
      setFavourite: async (photo, animal, isFavourite) => {
        await change(() => api.saveFavourite(photo, animal, isFavourite));
        const favourite = isFavourite ? photo.id : undefined;
        setPhotos((now) => ({
          ...now,
          photos: withFavourite(now.photos, animalKey(animal), favourite),
        }));
      },
      removePhoto: async (photo) => {
        await change(() => api.deletePhoto(photo));
        setPhotos((now) => ({ ...now, photos: now.photos.filter(({ id }) => id !== photo.id) }));
      },
    }),
    [
      dives,
      places,
      photos,
      training,
      problem,
      isLoggedOut,
      copyFrom,
      reload,
      ready,
      change,
      setTraining,
    ],
  );

  return <LogContext value={log}>{children}</LogContext>;
}

export function useLog(): Log {
  const log = use(LogContext);
  if (!log) throw new Error("useLog needs a LogProvider around it");
  return log;
}

/** Takes away a message about the login or the connection once it is no longer true. */
export function useClearOnceBack(setMessage: Dispatch<SetStateAction<string | undefined>>) {
  const { copyFrom, isLoggedOut } = useLog();
  const isBack = !copyFrom && !isLoggedOut;
  useEffect(() => {
    if (!isBack) return;
    const passing = [api.LOGIN_RAN_OUT, ONLY_COPY];
    setMessage((now) => (passing.some((message) => now?.includes(message)) ? undefined : now));
  }, [isBack, setMessage]);
}

export const messageOf = (error: unknown) =>
  error instanceof api.ApiError ? error.message : "Something went wrong. Try again.";
