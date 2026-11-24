import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createBin, getBin } from "../api/client";
import { makeBin, makeCreatedBin } from "../test/fixtures";
import { openBin } from "./openBin";
import { loadBin, saveBin } from "./storage";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  createBin: vi.fn(),
  getBin: vi.fn(),
}));

const create = vi.mocked(createBin);
const get = vi.mocked(getBin);

beforeEach(() => vi.resetAllMocks());

describe("first visit", () => {
  it("creates a bin and keeps its view token (FR-1)", async () => {
    create.mockResolvedValue(makeCreatedBin({ binId: "new", viewToken: "secret" }));

    const opened = await openBin();

    expect(opened).toMatchObject({ viewToken: "secret", replacedExpired: false });
    expect(opened.bin).not.toHaveProperty("viewToken"); // the token isn't spread around the UI
    expect(loadBin()).toEqual({ binId: "new", viewToken: "secret" });
  });

  it("retries a failed creation with the same idempotency key, so only one bin is made", async () => {
    create.mockRejectedValueOnce(new ApiError(0, null, null));
    create.mockResolvedValueOnce(makeCreatedBin());

    await expect(openBin()).rejects.toMatchObject({ status: 0 });
    await openBin();

    const [first, second] = create.mock.calls.map(([key]) => key);
    expect(second).toBe(first);
  });

  it("sends one request when the page opens the bin twice at once (React dev mode)", async () => {
    create.mockResolvedValue(makeCreatedBin());

    await Promise.all([openBin(), openBin()]);

    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("returning visit", () => {
  beforeEach(() => saveBin({ binId: "b1", viewToken: "saved" }));

  it("reopens the same bin (FR-2)", async () => {
    get.mockResolvedValue(makeBin({ binId: "b1" }));

    const opened = await openBin();

    expect(get).toHaveBeenCalledWith("b1", "saved");
    expect(create).not.toHaveBeenCalled();
    expect(opened.replacedExpired).toBe(false);
  });

  it("replaces an expired bin and says so (FR-4)", async () => {
    get.mockRejectedValue(new ApiError(404, null, null));
    create.mockResolvedValue(makeCreatedBin({ binId: "fresh", viewToken: "new" }));

    const opened = await openBin();

    expect(opened).toMatchObject({ replacedExpired: true, viewToken: "new" });
    expect(loadBin()).toEqual({ binId: "fresh", viewToken: "new" });
  });

  it.each([0, 503])("keeps the saved bin when the API fails with %s", async (status) => {
    get.mockRejectedValue(new ApiError(status, null, null));

    await expect(openBin()).rejects.toMatchObject({ status });

    expect(create).not.toHaveBeenCalled();
    expect(loadBin()).toEqual({ binId: "b1", viewToken: "saved" });
  });
});
