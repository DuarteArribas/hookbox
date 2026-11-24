import { ApiError } from "../api/client";

/** Why the bin couldn't be opened, and a way to try again. */
export function BinError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <section aria-label="Error">
      <p className="error" role="alert">
        error: {describe(error)}
      </p>
      <button type="button" className="button" onClick={onRetry}>
        retry
      </button>
    </section>
  );
}

function describe(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : "something went wrong.";
  }
  if (error.status === 0) return "can't reach the Hookbox API. Check your connection.";
  if (error.status === 429) {
    const minutes = Math.max(1, Math.ceil((error.retryAfter ?? 60) / 60));
    return `too many new bins from your network. Try again in ${minutes} min.`;
  }
  if (error.status === 503) return "Hookbox is unavailable right now. Try again shortly.";
  return `something went wrong (HTTP ${error.status}).`;
}
