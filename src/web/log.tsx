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
import * as api from "./api";

interface Log {
  /** Every dive, in the order they were added. Undefined until loaded. */
  dives: Dive[] | undefined;
  /** Why loading failed, in words. */
  problem: string | undefined;
  reload: () => Promise<void>;
  add: (fields: DiveFields) => Promise<Dive>;
  update: (dive: Dive, fields: DiveFields) => Promise<Dive>;
  remove: (dive: Dive) => Promise<void>;
}

const LogContext = createContext<Log | undefined>(undefined);

/** Loads the whole log once. Even thousands of dives without their profiles are small. */
export function LogProvider({ children }: { children: ReactNode }) {
  const [dives, setDives] = useState<Dive[]>();
  const [problem, setProblem] = useState<string>();

  const reload = useCallback(async () => {
    setProblem(undefined);
    try {
      setDives(await api.listDives());
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const log = useMemo<Log>(
    () => ({
      dives,
      problem,
      reload,
      add: async (fields) => {
        const dive = await api.createDive(fields);
        setDives((all) => all && [...all, dive]);
        return dive;
      },
      update: async (old, fields) => {
        const dive = await api.updateDive(old, fields);
        setDives((all) => all?.map((other) => (other.id === dive.id ? dive : other)));
        return dive;
      },
      remove: async (dive) => {
        await api.deleteDive(dive);
        setDives((all) => all?.filter((other) => other.id !== dive.id));
      },
    }),
    [dives, problem, reload],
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
