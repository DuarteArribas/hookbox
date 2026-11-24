import { useState } from "react";

type Props = {
  label: string;
  question: string;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
};

/** A button that asks before doing something that can't be undone (FR-3, FR-13). */
export function ConfirmButton({ label, question, confirmLabel, disabled, onConfirm }: Props) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className="button" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span className="warn">{question}</span>{" "}
      <button
        type="button"
        className="button danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>{" "}
      {/* Focus lands on the safe choice. */}
      <button type="button" className="button" autoFocus onClick={() => setAsking(false)}>
        cancel
      </button>
    </span>
  );
}
