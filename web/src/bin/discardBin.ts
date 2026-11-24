// "New URL" (FR-3): delete the bin on the server, then forget it here.
import { ApiError, deleteBin } from "../api/client";
import { forgetBin } from "./storage";

export async function discardBin(binId: string, viewToken: string): Promise<void> {
  try {
    await deleteBin(binId, viewToken);
  } catch (error) {
    // 404: already gone (expired or deleted elsewhere), which is the goal anyway.
    // Anything else: the old URL may still work, so keep it and report the error.
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  forgetBin();
}
