import { describe, expect, it } from "vitest";
import { makeSummary } from "../test/fixtures";
import { applyView, DEFAULT_VIEW, formatSize, methodsIn, timeAgo } from "./view";

const now = Date.parse("2026-11-24T12:00:00Z");
const old = makeSummary({ method: "GET", sender: "github", receivedAt: "2026-11-24T09:00:00Z" });
const mid = makeSummary({ method: "POST", sender: null, receivedAt: "2026-11-24T11:30:00Z" });
const recent = makeSummary({
  method: "POST",
  sender: "stripe",
  receivedAt: "2026-11-24T11:55:00Z",
});
const all = [mid, old, recent];
const ids = (items: { requestId: string }[]) => items.map((item) => item.requestId);

describe("sort (FR-10)", () => {
  it("is newest first by default", () => {
    expect(ids(applyView(all, new Set(), DEFAULT_VIEW, now))).toEqual(ids([recent, mid, old]));
  });

  it("can be oldest first", () => {
    const view = { ...DEFAULT_VIEW, sort: "oldest" as const };
    expect(ids(applyView(all, new Set(), view, now))).toEqual(ids([old, mid, recent]));
  });

  it("can put unread first, newest first within each group", () => {
    const view = { ...DEFAULT_VIEW, sort: "unread" as const };
    const read = new Set([recent.requestId]);
    expect(ids(applyView(all, read, view, now))).toEqual(ids([mid, old, recent]));
  });
});

describe("filter (FR-11)", () => {
  it("by method", () => {
    const view = { ...DEFAULT_VIEW, method: "GET" };
    expect(ids(applyView(all, new Set(), view, now))).toEqual(ids([old]));
  });

  it("by sender, with undetected senders as 'other'", () => {
    const view = { ...DEFAULT_VIEW, sender: "other" as const };
    expect(ids(applyView(all, new Set(), view, now))).toEqual(ids([mid]));
  });

  it("by time range", () => {
    const view = { ...DEFAULT_VIEW, range: "1h" as const };
    expect(ids(applyView(all, new Set(), view, now))).toEqual(ids([recent, mid]));
  });
});

it("lists the methods present, for the method filter", () => {
  expect(methodsIn(all)).toEqual(["GET", "POST"]);
});

it.each([
  ["2026-11-24T11:59:48Z", "12 s ago"],
  ["2026-11-24T11:57:00Z", "3 min ago"],
  ["2026-11-24T10:00:00Z", "2 h ago"],
  ["2026-11-20T12:00:00Z", "4 d ago"],
])("shows %s as %s", (receivedAt, expected) => {
  expect(timeAgo(receivedAt, now)).toBe(expected);
});

it.each([
  [512, "512 B"],
  [1536, "1.5 KB"],
  [3 * 1024 * 1024, "3.0 MB"],
])("formats %i bytes as %s", (bytes, expected) => {
  expect(formatSize(bytes)).toBe(expected);
});
