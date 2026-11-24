import type { Bin, CreatedBin } from "../api/client";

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
