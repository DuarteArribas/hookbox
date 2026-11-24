import { expect, it } from "vitest";
import { formatDeadlines } from "./deadlines";

const now = Date.parse("2026-11-24T10:00:00Z");
const max = "2026-12-01T10:00:00Z"; // a Tuesday

it("shows the idle expiry and the latest deletion (FR-4)", () => {
  const bin = { idleExpiresAt: "2026-11-25T09:30:00Z", maxExpiresAt: max };

  expect(formatDeadlines(bin, now, "UTC")).toBe(
    "expires in 23 h · deleted at the latest on Tue 1 Dec, 10:00",
  );
});

it("counts minutes in the last hour", () => {
  const bin = { idleExpiresAt: "2026-11-24T10:05:30Z", maxExpiresAt: max };

  expect(formatDeadlines(bin, now, "UTC")).toMatch(/^expires in 6 min/);
});

it("uses the maximum lifetime when it comes first", () => {
  const bin = { idleExpiresAt: "2026-11-25T10:00:00Z", maxExpiresAt: "2026-11-24T12:00:00Z" };

  expect(formatDeadlines(bin, now, "UTC")).toMatch(/^expires in 2 h/);
});
