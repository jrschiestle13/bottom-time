import { type ReactNode, type Ref, useId } from "react";
import { MONTHS } from "../core/dates";
import "./Form.css";

export const MONTH_OPTIONS = MONTHS.map((name, month): [string, string] => [
  String(month + 1).padStart(2, "0"),
  name,
]);

interface FieldProps {
  label: string;
  value: string;
  error?: string | undefined;
  hint?: string | undefined;
  unit?: string | undefined;
  className?: string;
  onChange: (value: string) => void;
}

/** A label, whatever `children` draws, and the hint or error that belongs to it. */
function Field({
  label,
  error,
  hint,
  unit,
  className = "",
  children,
}: Omit<FieldProps, "value" | "onChange"> & {
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>
        {label}
        {unit && <span className="field-unit"> ({unit})</span>}
      </label>
      {children({
        id,
        "aria-invalid": error !== undefined,
        "aria-describedby": note && `${id}-note`,
      })}
      {note && (
        <p id={`${id}-note`} className={error ? "field-error" : "field-hint"}>
          {note}
        </p>
      )}
    </div>
  );
}

export interface TextProps extends FieldProps {
  type?: "text" | "time";
  inputMode?: "text" | "numeric" | "decimal" | "url";
  /** More than one line. */
  rows?: number;
  /** The text area itself, if it has several rows. */
  box?: Ref<HTMLTextAreaElement>;
  /** The field itself, if it has one line. */
  input?: Ref<HTMLInputElement>;
  /** One line of text that wraps instead of being cut off. */
  grows?: boolean;
}

export function TextField({
  value,
  onChange,
  type = "text",
  inputMode,
  rows,
  grows,
  box,
  input,
  ...field
}: TextProps) {
  return (
    <Field {...field}>
      {(props) =>
        grows ? (
          <textarea
            {...props}
            rows={1}
            className="grows"
            value={value}
            onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, " "))}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
          />
        ) : rows ? (
          <textarea
            {...props}
            ref={box}
            rows={rows}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <input
            {...props}
            ref={input}
            type={type}
            inputMode={inputMode}
            autoCapitalize={inputMode === "url" ? "none" : undefined}
            autoComplete="off"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )
      }
    </Field>
  );
}

export function SelectField({
  value,
  onChange,
  options,
  empty = "–",
  ...field
}: FieldProps & {
  options: [value: string, label: string][];
  /** What leaving it open means. */
  empty?: string;
}) {
  return (
    <Field {...field}>
      {(props) => (
        <div className="select">
          <select {...props} value={value} onChange={(event) => onChange(event.target.value)}>
            <option value="">{empty}</option>
            {options.map(([option, name]) => (
              <option key={option} value={option}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
    </Field>
  );
}
