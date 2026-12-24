import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Dive, DiveFields } from "../core/dive";
import { type Regroup, regroup } from "../core/match";
import { type StoredDive, toDive } from "../core/source";
import * as api from "./api";

interface Log {
  /** Every dive, in the order they were added. Undefined until loaded. */
  dives: Dive[] | undefined;
  /** Why loading failed, in words. */
  problem: string | undefined;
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

const LogContext = createContext<Log | undefined>(undefined);

/** Loads the whole log once. Even thousands of dives without their profiles are small. */
export function LogProvider({ children }: { children: ReactNode }) {
  const [dives, setDives] = useState<Dive[]>();
  const [problem, setProblem] = useState<string>();

  const reload = useCallback(async () => {
    try {
      setDives((await api.listDives()).map(toDive));
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  /** If the dive has changed or gone, fetches the log again, so that opening it shows what's there. */
  const change = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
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
      problem,
      reload,
      add: async (fields) => {
        const dive = toDive(await api.createDive(fields));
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
    [dives, problem, reload, change],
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
