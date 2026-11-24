// Which requests have been opened (FR-9: read/unread state is kept in the browser).
// One entry for the current bin only, so a replaced bin leaves nothing behind.

const KEY = "hookbox:read";

export function loadRead(binId: string): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (
      typeof value === "object" &&
      value !== null &&
      "binId" in value &&
      "ids" in value &&
      value.binId === binId &&
      Array.isArray(value.ids)
    ) {
      return new Set(value.ids.filter((id): id is string => typeof id === "string"));
    }
  } catch {
    // Unreadable or blocked: everything counts as unread.
  }
  return new Set();
}

export function saveRead(binId: string, ids: Set<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ binId, ids: [...ids].slice(-500) })); // bounded: old IDs drop off
  } catch {
    // Storage blocked: read marks last until the tab closes.
  }
}
