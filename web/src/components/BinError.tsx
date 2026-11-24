import { describeError } from "../api/describeError";

/** Why the bin couldn't be opened, and a way to try again. */
export function BinError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <section aria-label="Error">
      <p className="error" role="alert">
        error: {describeError(error)}
      </p>
      <button type="button" className="button" onClick={onRetry}>
        retry
      </button>
    </section>
  );
}
