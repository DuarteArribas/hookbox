import { useEffect, useState } from "react";
import { openBin, type OpenedBin } from "./openBin";

export type BinState =
  { status: "loading" } | ({ status: "ready" } & OpenedBin) | { status: "error"; error: unknown };

/** The page's bin: opened on mount, and again on retry(). */
export function useBin(): { state: BinState; retry: () => void } {
  const [state, setState] = useState<BinState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false; // a reply for an abandoned attempt must not overwrite newer state
    openBin().then(
      (opened) => {
        if (!ignore) setState({ status: "ready", ...opened });
      },
      (error: unknown) => {
        if (!ignore) setState({ status: "error", error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }

  return { state, retry };
}
