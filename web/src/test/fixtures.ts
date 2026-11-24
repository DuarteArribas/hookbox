import type { Bin, CreatedBin, RequestSummary } from "../api/client";

export function makeBin(overrides: Partial<Bin> = {}): Bin {
  return {
    binId: "b1",
    captureUrl: "https://api.example.test/h/capture-token",
    createdAt: "2026-11-24T10:00:00Z",
    idleExpiresAt: "2026-11-25T10:00:00Z",
    maxExpiresAt: "2026-12-01T10:00:00Z",
    requestCount: 0,
    ...overrides,
  };
}

export function makeCreatedBin(overrides: Partial<CreatedBin> = {}): CreatedBin {
  return { ...makeBin(), viewToken: "view-token", ...overrides };
}

let counter = 0;

/** A request summary; IDs increase with each call, like ULIDs do with time. */
export function makeSummary(overrides: Partial<RequestSummary> = {}): RequestSummary {
  counter += 1;
  return {
    requestId: `01JDAAAAAAAAAAAAAAAAAA${String(counter).padStart(4, "0")}`,
    receivedAt: "2026-11-24T10:00:00Z",
    method: "POST",
    path: "/",
    title: `request ${counter}`,
    sender: null,
    sourceIp: "203.0.113.7",
    protocol: "HTTP/1.1",
    contentType: "application/json",
    bodySize: 120,
    truncated: false,
    ...overrides,
  };
}
