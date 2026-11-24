// NFR-15: text contrast meets WCAG AA. Reads the real theme, so changing a
// colour in theme.css re-runs this check.
import { expect, it } from "vitest";
import css from "./theme.css?raw";

const AA_NORMAL_TEXT = 4.5;
const TEXT_COLOURS = ["fg", "dim", "accent", "warn", "error", "link"];
const BACKGROUNDS = ["bg", "surface"];

function variable(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!match?.[1]) throw new Error(`--${name} not found in theme.css`);
  return match[1];
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

it.each(TEXT_COLOURS.flatMap((text) => BACKGROUNDS.map((bg) => [text, bg])))(
  "--%s on --%s meets WCAG AA",
  (text, bg) => {
    expect(contrast(variable(text!), variable(bg!))).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  },
);
