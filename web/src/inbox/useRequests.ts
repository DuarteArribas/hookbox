import { useEffect, useRef, useState } from "react";
import { listRequests, type RequestSummary } from "../api/client";

export type RequestsState =
  | { status: "loading" }
  | { status: "ready"; items: RequestSummary[] }
  | { status: "error"; error: unknown };

/** The bin's requests: loaded on mount and on reload(), plus requests pushed live. */
export function useRequests(binId: string, viewToken: string) {
  const [state, setState] = useState<RequestsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Requests pushed while a list is on its way: the list may have been read
  // before they were stored, so they're merged back in (ADR-0016).
  const pushedDuringList = useRef<RequestSummary[]>([]);

  useEffect(() => {
    let ignore = false;
    pushedDuringList.current = [];
    listRequests(binId, viewToken).then(
      (items) => {
        if (ignore) return;
        const listed = new Set(items.map((item) => item.requestId));
        const missed = pushedDuringList.current.filter((item) => !listed.has(item.requestId));
        setState({ status: "ready", items: [...missed, ...items] });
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

  /** A request pushed live: added once, however many times it arrives. */
  function add(summary: RequestSummary) {
    pushedDuringList.current.push(summary);
    update((items) =>
      items.some((item) => item.requestId === summary.requestId) ? items : [summary, ...items],
    );
  }

  return { state, reload, update, add };
}
