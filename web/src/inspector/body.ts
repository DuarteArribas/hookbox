// Turning the stored body bytes into something readable (FR-18). Everything
// here produces plain strings: the page shows them as text, never as HTML.

export type DecodedBody = { bytes: Uint8Array; base64: string; text: string | null };

export type Formatted =
  | { kind: "empty" }
  | { kind: "json" | "xml" | "text"; text: string }
  | { kind: "form"; pairs: [string, string][] }
  | { kind: "binary" };

/** The API sends bodies base64-encoded. `text` is null when the bytes aren't UTF-8 text. */
export function decodeBody(base64: string): DecodedBody {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  let text: string | null;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) text = null; // NUL bytes: treat as binary
  } catch {
    text = null;
  }
  return { bytes, base64, text };
}

export function formatBody(body: DecodedBody, contentType: string | null | undefined): Formatted {
  if (body.bytes.length === 0) return { kind: "empty" };
  if (body.text === null) return { kind: "binary" };
  const type = (contentType ?? "").toLowerCase();
  const text = body.text;

  if (type.includes("json") || (!type && /^\s*[[{]/.test(text))) {
    try {
      return { kind: "json", text: JSON.stringify(JSON.parse(text), null, 2) };
    } catch {
      return { kind: "text", text }; // claims JSON but isn't: show it as sent
    }
  }
  if (type.includes("application/x-www-form-urlencoded")) {
    return { kind: "form", pairs: [...new URLSearchParams(text)] };
  }
  if (type.includes("xml")) return { kind: "xml", text: indentXml(text) };
  return { kind: "text", text };
}

/** Best-effort indentation; anything unusual still shows, just less tidy. */
export function indentXml(xml: string): string {
  const tokens = xml
    .replace(/>\s+</g, "><")
    .split(/(?=<)|(?<=>)/)
    .filter((token) => token.trim() !== "");
  const lines: string[] = [];
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const isClose = token.startsWith("</");
    const isOpen =
      token.startsWith("<") && !isClose && !/^<[?!]/.test(token) && !token.endsWith("/>");
    if (isClose) depth = Math.max(0, depth - 1);
    const text = tokens[i + 1];
    const close = tokens[i + 2];
    if (isOpen && text && !text.startsWith("<") && close?.startsWith("</")) {
      lines.push("  ".repeat(depth) + token + text + close); // <a>text</a> on one line
      i += 2;
      continue;
    }
    lines.push("  ".repeat(depth) + token);
    if (isOpen) depth++;
  }
  return lines.join("\n");
}

/** Offset, 16 hex bytes and their printable characters per line. */
export function hexDump(bytes: Uint8Array, limit = bytes.length): string {
  const lines: string[] = [];
  for (let offset = 0; offset < Math.min(limit, bytes.length); offset += 16) {
    const row = [...bytes.subarray(offset, Math.min(offset + 16, limit))];
    const hex = row.map((b) => b.toString(16).padStart(2, "0")).join(" ");
    const chars = row.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${offset.toString(16).padStart(8, "0")}  ${hex.padEnd(47)}  |${chars}|`);
  }
  return lines.join("\n");
}
