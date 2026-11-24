import { afterEach, expect, it, vi } from "vitest";
import { forgetBin, loadBin, saveBin } from "./storage";

afterEach(() => vi.restoreAllMocks());

it("keeps the bin across page loads, and forgets it on request", () => {
  saveBin({ binId: "b1", viewToken: "t1" });
  expect(loadBin()).toEqual({ binId: "b1", viewToken: "t1" });

  forgetBin();
  expect(loadBin()).toBeNull();
});

it.each([
  ["not JSON", "{oops"],
  ["the wrong shape", JSON.stringify({ binId: 1 })],
  ["empty values", JSON.stringify({ binId: "", viewToken: "" })],
])("ignores a saved value that is %s", (_, raw) => {
  localStorage.setItem("hookbox:bin", raw);
  expect(loadBin()).toBeNull();
});

it("works without storage (blocked in some private modes)", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });

  expect(() => saveBin({ binId: "b1", viewToken: "t1" })).not.toThrow();
  expect(loadBin()).toBeNull();
});
