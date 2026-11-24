import { expect, it } from "vitest";
import { loadRead, saveRead } from "./readMarks";

it("remembers opened requests for the current bin only", () => {
  saveRead("b1", new Set(["r1", "r2"]));

  expect(loadRead("b1")).toEqual(new Set(["r1", "r2"]));
  expect(loadRead("b2")).toEqual(new Set()); // a new bin starts all unread
});

it("keeps a bounded number of marks", () => {
  const many = new Set(Array.from({ length: 600 }, (_, i) => `r${i}`));
  saveRead("b1", many);

  const kept = loadRead("b1");
  expect(kept.size).toBe(500);
  expect(kept.has("r599")).toBe(true); // the newest marks are kept
});
