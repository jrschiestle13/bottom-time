import { useLog } from "./log";

/** Goes under the heading of any page that shows saved dives. */
export function LoadProblem() {
  const { problem, reload } = useLog();
  if (!problem) return null;
  return (
    <div role="alert" className="notice">
      <p>{problem}</p>
      <button type="button" className="button" onClick={reload}>
        Try again
      </button>
    </div>
  );
}
