// Sorting and filtering, all in the browser over the whole bin (FR-10 to FR-12).
import type { RequestSummary } from "../api/client";

export const PAGE_SIZE = 50;

export type Sort = "newest" | "oldest" | "unread";
export type SenderFilter = "all" | "github" | "stripe" | "slack" | "curl" | "other";
export type Range = "all" | "15m" | "1h" | "24h";

export type View = { sort: Sort; method: string; sender: SenderFilter; range: Range };

export const DEFAULT_VIEW: View = { sort: "newest", method: "all", sender: "all", range: "all" };

const RANGE_MS: Record<Exclude<Range, "all">, number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "24h": 24 * 60 * 60_000,
};

export function applyView(
  items: RequestSummary[],
  read: Set<string>,
  view: View,
  nowMs: number,
): RequestSummary[] {
  const since = view.range === "all" ? -Infinity : nowMs - RANGE_MS[view.range];
  const shown = items.filter(
    (item) =>
      (view.method === "all" || item.method === view.method) &&
      (view.sender === "all" || (item.sender ?? "other") === view.sender) &&
      Date.parse(item.receivedAt) >= since,
  );
  // Request IDs are ULIDs, which sort by arrival time.
  const newestFirst = (a: RequestSummary, b: RequestSummary) =>
    b.requestId.localeCompare(a.requestId);
  return shown.sort((a, b) => {
    if (view.sort === "oldest") return -newestFirst(a, b);
    if (view.sort === "unread") {
      const unreadFirst = Number(read.has(a.requestId)) - Number(read.has(b.requestId));
      if (unreadFirst !== 0) return unreadFirst;
    }
    return newestFirst(a, b);
  });
}

/** The methods present in the bin, for the method filter. */
export function methodsIn(items: RequestSummary[]): string[] {
  return [...new Set(items.map((item) => item.method))].sort();
}

/** "12 s ago", "3 min ago", "2 h ago", "4 d ago". */
export function timeAgo(receivedAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - Date.parse(receivedAt)) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
