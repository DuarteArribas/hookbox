// "Copy as curl" (FR-20). The command goes into the developer's own terminal,
// and every value in it came from a stranger: each one is single-quoted for
// the shell, so a crafted header or body can only ever be data, never code.
import type { CapturedRequest } from "../api/client";
import type { DecodedBody } from "./body";

// Host, hop-by-hop headers, and headers the platform added on the way in.
const LEFT_OUT = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "x-forwarded-for",
  "x-forwarded-port",
  "x-forwarded-proto",
  "x-amzn-trace-id",
]);

/** POSIX shell single quotes: nothing inside is special except the quote itself. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function toCurl(request: CapturedRequest, body: DecodedBody, target: string): string {
  const url =
    target.replace(/\/+$/, "") + request.path + (request.query ? `?${request.query}` : "");
  const lines = [`curl -X ${shellQuote(request.method)} ${shellQuote(url)}`]; // one option per line
  for (const [name, value] of request.headers) {
    if (!LEFT_OUT.has(name.toLowerCase())) lines.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  }
  if (body.bytes.length > 0 && body.text !== null) {
    lines.push(`--data-raw ${shellQuote(body.text)}`);
  } else if (body.bytes.length > 0) {
    // Binary: decode the base64 copy and send the exact bytes.
    lines.push("--data-binary @-");
    return `printf %s ${shellQuote(body.base64)} | base64 -d | ${lines.join(" \\\n  ")}`;
  }
  return lines.join(" \\\n  ");
}
