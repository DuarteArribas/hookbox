import { useEffect, useState } from "react";

/** One-click copy (FR-21), with a short "copied" confirmation. */
export function CopyButton({ text, label = "copy" }: { text: string; label?: string }) {
  const [result, setResult] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (result === "idle") return;
    const timer = setTimeout(() => setResult("idle"), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed"); // no clipboard access: the text can still be selected by hand
    }
  }

  return (
    <button type="button" className="button" onClick={copy}>
      {result === "idle" ? label : result === "copied" ? "copied" : "copy failed"}
    </button>
  );
}
