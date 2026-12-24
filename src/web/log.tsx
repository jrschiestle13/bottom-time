import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Dive, DiveFields } from "../core/dive";
import { oldestFirst } from "../core/logbook";
import { type Regroup, regroup } from "../core/match";
import { type StoredDive, toDive } from "../core/source";
import * as api from "./api";
import { isInstalled, keepLog, readLog } from "./offline";

interface Log {
  /** Every dive, in the order they were added. Undefined until loaded. */
  dives: Dive[] | undefined;
  /** Why loading failed, in words. */
  problem: string | undefined;
  /** Whether it failed because the login has run out. */
  isLoggedOut: boolean;
  /** When these dives were loaded, if they are the copy on this device because the log can't be reached. */
  copyFrom: Date | undefined;
  /** The problem stays until this has worked. */
  reload: () => Promise<void>;
  add: (fields: DiveFields) => Promise<Dive>;
  update: (dive: Dive, fields: DiveFields) => Promise<Dive>;
  remove: (dive: Dive) => Promise<void>;
  /** Makes one dive of two, or two of one. */
  regroup: (change: Regroup) => Promise<void>;
  /** Remembers that two dives that look alike are not the same. */
  markDifferent: (dive: StoredDive, other: StoredDive) => Promise<void>;
}

/** How many of the newest dives can be opened without a connection, readings and all, before they were looked at. */
const KEPT = 20;
/** A connection can be there and still bring nothing. */
const PATIENCE = 5000;

/** Why nothing can be saved while a copy is shown. */
const OFFLINE = "You're offline, so this can't be saved yet. Try again once you're back online.";

const LogContext = createContext<Log | undefined>(undefined);

/** Loads the whole log once. Even thousands of dives without their profiles are small. */
export function LogProvider({ children }: { children: ReactNode }) {
  const [dives, setDives] = useState<Dive[]>();
  const [problem, setProblem] = useState<{ text: string; isLoggedOut: boolean }>();
  const [copyFrom, setCopyFrom] = useState<Date>();
  /** What the dives here are: nothing yet, a copy, or the log itself. */
  const have = useRef<"nothing" | "copy" | "log">("nothing");

  const reload = useCallback(async () => {
    /** Whether there is a copy to show. It never takes the place of the log itself. */
    const showCopy = async () => {
      const copy = have.current === "nothing" && (await readLog());
      if (!copy || have.current !== "nothing") return have.current === "copy";
      have.current = "copy";
      setDives(copy.dives.map(toDive));
      setCopyFrom(new Date(copy.at));
      setProblem(undefined);
      return true;
    };
    const waited = setTimeout(showCopy, PATIENCE);
    try {
      const all = (await api.listDives()).map(toDive);
      have.current = "log";
      setDives(all);
      setCopyFrom(undefined);
      setProblem(undefined);
    } catch (error) {
      if (error instanceof api.Unreachable && (await showCopy())) return;
      // The copy is for when there is no connection. With one, the log itself has to agree.
      if (have.current === "copy") {
        have.current = "nothing";
        setDives(undefined);
        setCopyFrom(undefined);
      }
      setProblem({ text: messageOf(error), isLoggedOut: error instanceof api.LoggedOut });
    } finally {
      clearTimeout(waited);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Back to the log itself as soon as it may be there again.
  useEffect(() => {
    if (!copyFrom) return;
    const look = () => {
      if (document.visibilityState === "visible") reload();
    };
    window.addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [copyFrom, reload]);

  // The copy on this device follows every change.
  useEffect(() => {
    if (!dives || have.current !== "log" || !isInstalled()) return;
    keepLog(
      dives.map(({ stored }) => stored),
      new Date(),
    );
  }, [dives]);

  const isLoaded = dives !== undefined && copyFrom === undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, with the dives there are then
  useEffect(() => {
    if (!isLoaded || !isInstalled()) return;
    const keepNewest = async () => {
      // So that the browser doesn't clear it to make room.
      await navigator.storage?.persist?.();
      for (const { stored } of oldestFirst(dives).slice(-KEPT).toReversed()) {
        await api.keepOffline(stored);
      }
    };
    // They are kept when opened, too.
    keepNewest().catch(() => {});
  }, [isLoaded]);

  /** If the dive has changed or gone, fetches the log again, so that opening it shows what's there. */
  const change = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      if (have.current === "copy") {
        await reload();
        if ((have.current as string) !== "log") throw new api.ApiError(OFFLINE);
      }
      try {
        return await work();
      } catch (error) {
        if (error instanceof api.ApiError && (error.status === 409 || error.status === 404)) {
          await reload();
        }
        throw error;
      }
    },
    [reload],
  );

  const log = useMemo<Log>(
    () => ({
      dives,
      problem: problem?.text,
      isLoggedOut: problem?.isLoggedOut ?? false,
      copyFrom,
      reload,
      add: async (fields) => {
        const dive = toDive(await change(() => api.createDive(fields)));
        setDives((all) => all && [...all, dive]);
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
    }),
    [dives, problem, copyFrom, reload, change],
  );

  return <LogContext value={log}>{children}</LogContext>;
}

export function useLog(): Log {
  const log = use(LogContext);
  if (!log) throw new Error("useLog needs a LogProvider around it");
  return log;
}

export const messageOf = (error: unknown) =>
  error instanceof api.ApiError ? error.message : "Something went wrong. Try again.";
