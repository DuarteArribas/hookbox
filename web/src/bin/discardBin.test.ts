import { beforeEach, expect, it, vi } from "vitest";
import { ApiError, deleteBin } from "../api/client";
import { discardBin } from "./discardBin";
import { loadBin, saveBin } from "./storage";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  deleteBin: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  saveBin({ binId: "b1", viewToken: "t" });
});

it("deletes the bin on the server, then forgets it here (FR-3)", async () => {
  vi.mocked(deleteBin).mockResolvedValue(undefined);

  await discardBin("b1", "t");

  expect(deleteBin).toHaveBeenCalledWith("b1", "t");
  expect(loadBin()).toBeNull();
});

it("forgets a bin the server no longer has", async () => {
  vi.mocked(deleteBin).mockRejectedValue(new ApiError(404, null, null));

  await discardBin("b1", "t");

  expect(loadBin()).toBeNull();
});

it("keeps the bin when the delete failed, because its URL still works", async () => {
  vi.mocked(deleteBin).mockRejectedValue(new ApiError(503, null, null));

  await expect(discardBin("b1", "t")).rejects.toMatchObject({ status: 503 });

  expect(loadBin()).toEqual({ binId: "b1", viewToken: "t" });
});
