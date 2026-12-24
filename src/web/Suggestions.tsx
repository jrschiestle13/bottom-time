import { type ReactNode, useId } from "react";
import "./Suggestions.css";

/** Buttons that fill something in, under the field they are for. */
export function Suggestions({
  title,
  labels,
  onPick,
  children,
}: {
  title: string;
  labels: string[];
  onPick: (index: number) => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field-wide suggestions">
      <span id={id}>{title}</span>
      <ul aria-labelledby={id}>
        {labels.map((label, index) => (
          <li key={label}>
            <button type="button" className="button" onClick={() => onPick(index)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}
