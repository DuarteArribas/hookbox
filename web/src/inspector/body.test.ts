import { describe, expect, it } from "vitest";
import { decodeBody, formatBody, hexDump, indentXml } from "./body";

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

describe("decodeBody", () => {
  it("decodes UTF-8 text", () => {
    expect(decodeBody(b64("olá 👋")).text).toBe("olá 👋");
  });

  it("treats invalid UTF-8 and NUL bytes as binary", () => {
    expect(decodeBody(btoa("\xff\xfe\x00")).text).toBeNull();
    expect(decodeBody(btoa("a\x00b")).text).toBeNull();
  });
});

describe("formatBody (FR-18)", () => {
  it("pretty-prints JSON", () => {
    expect(formatBody(decodeBody(b64('{"a":1}')), "application/json")).toEqual({
      kind: "json",
      text: '{\n  "a": 1\n}',
    });
  });

  it("shows invalid JSON as sent", () => {
    expect(formatBody(decodeBody(b64("{oops")), "application/json")).toEqual({
      kind: "text",
      text: "{oops",
    });
  });

  it("splits form data into pairs", () => {
    const body = decodeBody(b64("a=1&b=two+words"));
    expect(formatBody(body, "application/x-www-form-urlencoded")).toEqual({
      kind: "form",
      pairs: [
        ["a", "1"],
        ["b", "two words"],
      ],
    });
  });

  it("indents XML", () => {
    expect(indentXml("<a><b>1</b><c/></a>")).toBe("<a>\n  <b>1</b>\n  <c/>\n</a>");
  });

  it("recognises binary and empty bodies", () => {
    expect(formatBody(decodeBody(btoa("\xff\x00")), "image/png").kind).toBe("binary");
    expect(formatBody(decodeBody(""), null).kind).toBe("empty");
  });
});

it("hex-dumps bytes with offsets and printable characters", () => {
  const dump = hexDump(new TextEncoder().encode("Hi\n"));
  expect(dump).toBe(`00000000  48 69 0a${" ".repeat(39)}  |Hi.|`);
});
