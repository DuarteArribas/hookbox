// FR-4: "expires in 23 h · deleted at the latest on Sun 30 Nov, 10:00".
import type { Bin } from "../api/client";

const MINUTE = 60_000;

export function formatDeadlines(
  bin: Pick<Bin, "idleExpiresAt" | "maxExpiresAt">,
  nowMs: number,
  timeZone?: string,
): string {
  const max = Date.parse(bin.maxExpiresAt);
  const expiresAt = Math.min(Date.parse(bin.idleExpiresAt), max);
  return `expires ${fromNow(expiresAt - nowMs)} · deleted at the latest on ${dateTime(max, timeZone)}`;
}

function fromNow(ms: number): string {
  if (ms <= 0) return "now";
  const minutes = Math.ceil(ms / MINUTE);
  if (minutes < 60) return `in ${minutes} min`;
  return `in ${Math.floor(minutes / 60)} h`;
}

function dateTime(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(ms);
}
