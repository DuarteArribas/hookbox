// Where this browser keeps its bin (ADR-0009): localStorage, so the bin
// survives refreshes and restarts (FR-2). Only the ID and view token are kept;
// everything else is fetched. Storage can be blocked (private modes) or hold
// anything, so every read is checked and every failure means "no saved bin".

const KEY = "hookbox:bin";

export type SavedBin = { binId: string; viewToken: string };

export function loadBin(): SavedBin | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return isSavedBin(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveBin(bin: SavedBin): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ binId: bin.binId, viewToken: bin.viewToken }));
  } catch {
    // Storage blocked: the bin still works until the tab closes.
  }
}

export function forgetBin(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was saved.
  }
}

function isSavedBin(value: unknown): value is SavedBin {
  return (
    typeof value === "object" &&
    value !== null &&
    "binId" in value &&
    "viewToken" in value &&
    typeof value.binId === "string" &&
    typeof value.viewToken === "string" &&
    value.binId !== "" &&
    value.viewToken !== ""
  );
}
