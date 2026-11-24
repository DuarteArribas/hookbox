import { useEffect, useState } from "react";
import { listRequests, type RequestSummary } from "../api/client";

export type RequestsState =
  | { status: "loading" }
  | { status: "ready"; items: RequestSummary[] }
  | { status: "error"; error: unknown };

/** The bin's requests: loaded on mount and on reload(). Live updates arrive in M6. */
export function useRequests(binId: string, viewToken: string) {
  const [state, setState] = useState<RequestsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    listRequests(binId, viewToken).then(
      (items) => {
        if (!ignore) setState({ status: "ready", items });
      },
      (error: unknown) => {
        if (!ignore) setState({ status: "error", error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [binId, viewToken, attempt]);

  /** Fetch again, keeping the current list on screen until the new one arrives. */
  function reload() {
    setAttempt((n) => n + 1);
  }

  /** Apply a change the server has confirmed (rename, delete) without reloading. */
  function update(change: (items: RequestSummary[]) => RequestSummary[]) {
    setState((current) =>
      current.status === "ready" ? { status: "ready", items: change(current.items) } : current,
    );
  }

  return { state, reload, update };
}
