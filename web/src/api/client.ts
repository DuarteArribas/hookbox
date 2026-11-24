// The page API, typed from docs/api/openapi.yaml (`npm run gen:api` writes schema.d.ts).
// Every call goes through `call`, so errors always arrive as an ApiError.
import type { components } from "./schema";

export type Bin = components["schemas"]["Bin"];
export type CreatedBin = components["schemas"]["CreatedBin"];
export type Problem = components["schemas"]["Problem"];
export type RequestSummary = components["schemas"]["RequestSummary"];
export type CapturedRequest = components["schemas"]["CapturedRequest"];
type RequestPage = { items: RequestSummary[]; nextCursor?: string | null };

/** A reply that isn't 2xx, or no reply at all (status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem | null;
  /** Seconds to wait, from the Retry-After header of a 429. */
  readonly retryAfter: number | null;

  constructor(status: number, problem: Problem | null, retryAfter: number | null) {
    super(problem?.title ?? (status === 0 ? "Network error" : `HTTP ${status}`));
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
    this.retryAfter = retryAfter;
  }
}

export function createBin(idempotencyKey: string): Promise<CreatedBin> {
  return call("POST", "bins", { "idempotency-key": idempotencyKey });
}

export function getBin(binId: string, viewToken: string): Promise<Bin> {
  return call("GET", `bins/${encodeURIComponent(binId)}`, auth(viewToken));
}

/** Every request in the bin, newest first. The page size equals the request cap,
 * so this is one call; later pages are followed in case of a race with new captures. */
export async function listRequests(binId: string, viewToken: string): Promise<RequestSummary[]> {
  const items: RequestSummary[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ limit: "100", order: "newest" });
    if (cursor) query.set("cursor", cursor);
    const reply = await call<RequestPage>(
      "GET",
      `bins/${encodeURIComponent(binId)}/requests?${query}`,
      auth(viewToken),
    );
    items.push(...reply.items);
    cursor = reply.nextCursor;
    if (!cursor) break;
  }
  return items;
}

export function getRequest(
  binId: string,
  viewToken: string,
  requestId: string,
): Promise<CapturedRequest> {
  return call("GET", requestPath(binId, requestId), auth(viewToken));
}

export function renameRequest(
  binId: string,
  viewToken: string,
  requestId: string,
  title: string,
): Promise<RequestSummary> {
  return call("PATCH", requestPath(binId, requestId), auth(viewToken), { title });
}

export function deleteRequest(binId: string, viewToken: string, requestId: string): Promise<void> {
  return call("DELETE", requestPath(binId, requestId), auth(viewToken));
}

export function deleteAllRequests(binId: string, viewToken: string): Promise<void> {
  return call("DELETE", `bins/${encodeURIComponent(binId)}/requests`, auth(viewToken));
}

/** A single-use ticket and the WebSocket URL to open with it (ADR-0006). */
export function createTicket(binId: string, viewToken: string): Promise<{ url: string }> {
  return call("POST", `bins/${encodeURIComponent(binId)}/tickets`, auth(viewToken));
}

export function deleteBin(binId: string, viewToken: string): Promise<void> {
  return call("DELETE", `bins/${encodeURIComponent(binId)}`, auth(viewToken));
}

function requestPath(binId: string, requestId: string): string {
  return `bins/${encodeURIComponent(binId)}/requests/${encodeURIComponent(requestId)}`;
}

function auth(viewToken: string): Record<string, string> {
  return { authorization: `Bearer ${viewToken}` };
}

async function call<T>(
  method: string,
  path: string,
  headers: Record<string, string>,
  json?: unknown,
): Promise<T> {
  const init: RequestInit = { method, headers };
  if (json !== undefined) {
    init.headers = { ...headers, "content-type": "application/json" };
    init.body = JSON.stringify(json);
  }
  let reply: Response;
  try {
    reply = await fetch(new URL(path, baseUrl()), init);
  } catch {
    throw new ApiError(0, null, null); // offline, DNS, or a CORS refusal
  }
  if (reply.status === 204) return undefined as T;
  const body: unknown = await reply.json().catch(() => null);
  if (reply.ok) return body as T;
  const retryAfter = Number(reply.headers.get("retry-after")) || null;
  throw new ApiError(reply.status, isProblem(body) ? body : null, retryAfter);
}

function baseUrl(): string {
  const url = import.meta.env.VITE_API_URL;
  if (!url) throw new Error("VITE_API_URL is not set: copy web/.env.example to web/.env.local");
  return url.endsWith("/") ? url : `${url}/`; // so new URL() appends instead of replacing
}

function isProblem(body: unknown): body is Problem {
  return typeof body === "object" && body !== null && "title" in body && "status" in body;
}
