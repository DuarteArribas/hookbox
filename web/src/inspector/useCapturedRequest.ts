import { useEffect, useState } from "react";
import { getRequest, type CapturedRequest } from "../api/client";

export type CapturedState =
  | { status: "loading" }
  | { status: "ready"; request: CapturedRequest }
  | { status: "error"; error: unknown };

/** One request in full, loaded whenever the selection changes. */
export function useCapturedRequest(binId: string, viewToken: string, requestId: string) {
  const [state, setState] = useState<CapturedState>({ status: "loading" });

  useEffect(() => {
    let ignore = false; // clicking another row abandons this one
    getRequest(binId, viewToken, requestId).then(
      (request) => {
        if (!ignore) setState({ status: "ready", request });
      },
      (error: unknown) => {
        if (!ignore) setState({ status: "error", error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [binId, viewToken, requestId]);

  return state;
}
