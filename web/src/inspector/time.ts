// FR-17: received time in UTC or local time, ISO 8601 style.
export type TimeZoneMode = "utc" | "local";

export function formatTime(iso: string, mode: TimeZoneMode): string {
  const date = new Date(iso);
  if (mode === "utc") return date.toISOString().replace(".000Z", "Z");
  const pad = (n: number) => String(n).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  );
}
