// Opening the page: reopen this browser's bin, or create one (FR-1, FR-2, FR-4).
import { ApiError, createBin, getBin, type Bin } from "../api/client";
import { forgetBin, loadBin, saveBin } from "./storage";

export type OpenedBin = {
  bin: Bin;
  viewToken: string;
  /** The saved bin had expired, so this is a new one (FR-4 notice). */
  replacedExpired: boolean;
};

let pending: Promise<OpenedBin> | null = null;
let creationKey: string | null = null;

/** Concurrent calls share one attempt, so React's dev-mode double run sends one request. */
export function openBin(): Promise<OpenedBin> {
  pending ??= openOrCreate().finally(() => {
    pending = null;
  });
  return pending;
}

async function openOrCreate(): Promise<OpenedBin> {
  const saved = loadBin();
  if (saved) {
    try {
      const bin = await getBin(saved.binId, saved.viewToken);
      return { bin, viewToken: saved.viewToken, replacedExpired: false };
    } catch (error) {
      // Only a 404 means the bin is gone (expired or deleted). Anything else
      // (offline, 503) keeps the token, so a short outage doesn't lose the bin.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
      forgetBin();
      return { ...(await create()), replacedExpired: true };
    }
  }
  return { ...(await create()), replacedExpired: false };
}

async function create(): Promise<{ bin: Bin; viewToken: string }> {
  // One key per creation attempt, resent unchanged on retries: the API then
  // replays the first reply instead of creating a second bin (FR-1).
  creationKey ??= crypto.randomUUID();
  const { viewToken, ...bin } = await createBin(creationKey);
  creationKey = null;
  saveBin({ binId: bin.binId, viewToken });
  return { bin, viewToken };
}
