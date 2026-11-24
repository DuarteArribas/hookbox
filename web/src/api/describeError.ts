import { ApiError } from "./client";

/** A short, human message for a failed API call. */
export function describeError(error: unknown): string {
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
