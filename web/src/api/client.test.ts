import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createBin, getBin, listRequests, renameRequest } from "./client";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", "https://api.example.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function sent(): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls[0]!;
  return { url: String(url), init: init! };
}

describe("createBin", () => {
  it("sends the idempotency key, so a retried creation can't make a second bin", async () => {
    fetchMock.mockResolvedValue(reply(201, { binId: "b1", viewToken: "t" }));

    const bin = await createBin("key-1");

    expect(bin.binId).toBe("b1");
    expect(sent().url).toBe("https://api.example.test/bins");
    expect(sent().init.method).toBe("POST");
    expect(sent().init.headers).toEqual({ "idempotency-key": "key-1" });
  });

  it("reports a 429 with its Retry-After", async () => {
    const problem = { type: "/problems/rate-limited", title: "Too many requests", status: 429 };
    fetchMock.mockResolvedValue(reply(429, problem, { "retry-after": "120" }));

    const error = await createBin("key-1").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, retryAfter: 120, problem });
  });
});

describe("getBin", () => {
  it("sends the view token as a Bearer token", async () => {
    fetchMock.mockResolvedValue(reply(200, { binId: "b1" }));

    await getBin("b1", "secret");

    expect(sent().url).toBe("https://api.example.test/bins/b1");
    expect(sent().init.headers).toEqual({ authorization: "Bearer secret" });
  });

  it("turns a 404 into an ApiError", async () => {
    fetchMock.mockResolvedValue(
      reply(404, { type: "/problems/not-found", title: "Not found", status: 404 }),
    );

    await expect(getBin("b1", "wrong")).rejects.toMatchObject({ status: 404 });
  });

  it("turns a network failure into status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(getBin("b1", "t")).rejects.toMatchObject({ status: 0 });
  });
});

describe("listRequests", () => {
  it("asks for the whole bin in one page, and follows a next page if there is one", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { items: [{ requestId: "b" }], nextCursor: "c1" }))
      .mockResolvedValueOnce(reply(200, { items: [{ requestId: "a" }], nextCursor: null }));

    const items = await listRequests("b1", "secret");

    expect(items.map((item) => item.requestId)).toEqual(["b", "a"]);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      "https://api.example.test/bins/b1/requests?limit=100&order=newest",
    );
    expect(String(fetchMock.mock.calls[1]![0])).toContain("cursor=c1");
  });
});

describe("renameRequest", () => {
  it("sends the title as JSON", async () => {
    fetchMock.mockResolvedValue(reply(200, { requestId: "r1", title: "new" }));

    await renameRequest("b1", "secret", "r1", "new");

    expect(sent().url).toBe("https://api.example.test/bins/b1/requests/r1");
    expect(sent().init.method).toBe("PATCH");
    expect(sent().init.body).toBe('{"title":"new"}');
    expect(sent().init.headers).toEqual({
      authorization: "Bearer secret",
      "content-type": "application/json",
    });
  });
});
