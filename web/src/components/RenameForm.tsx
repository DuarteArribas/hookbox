import { useState, type FormEvent } from "react";

const MAX_TITLE_CHARS = 128; // the limits table; the API checks it too

type Props = {
  title: string;
  busy: boolean;
  onSave: (title: string) => void;
  onCancel: () => void;
};

/** FR-15: rename a request. Enter saves, Escape cancels. */
export function RenameForm({ title, busy, onSave, onCancel }: Props) {
  const [value, setValue] = useState(title);
  const trimmed = value.trim();
  // Count characters the way the API does (code points), so an emoji counts once.
  const length = [...trimmed].length;
  const valid = length >= 1 && length <= MAX_TITLE_CHARS;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onSave(trimmed);
  }

  return (
    <form className="rename" onSubmit={submit}>
      <input
        className="input"
        aria-label="title"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        autoFocus
      />{" "}
      <button type="submit" className="button" disabled={!valid || busy}>
        save
      </button>{" "}
      <button type="button" className="button" onClick={onCancel}>
        cancel
      </button>
      {!valid && <span className="dim"> 1 to {MAX_TITLE_CHARS} characters</span>}
    </form>
  );
}
