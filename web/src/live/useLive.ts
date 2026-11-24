import { useEffect, useEffectEvent, useState } from "react";
import { ApiError, createTicket, type RequestSummary } from "../api/client";

export type LiveStatus = "connecting" | "live" | "reconnecting";

type Handlers = {
  /** A request captured while connected (pushed by capture, M6-3). */
  onCaptured: (summary: RequestSummary) => void;
  /** Every (re)connect: re-list the bin to catch what was missed (ADR-0016). */
  onConnected: () => void;
  /** The ticket route answered 404: the bin expired or was deleted. */
  onGone: () => void;
};

const FIRST_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/** The bin's live connection (ADR-0006, 04 reconnecting).
 *
 * Get a ticket, connect, then re-list. After any close (the 10-minute idle
 * limit, the 2-hour limit, a network change) reconnect, waiting longer after
 * each failed attempt, with a random part so pages don't reconnect in step.
 * Pushes are hints: the re-list after each connect is what makes the list right. */
export function useLive(binId: string, viewToken: string, handlers: Handlers): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const captured = useEffectEvent(handlers.onCaptured);
  const connected = useEffectEvent(handlers.onConnected);
  const gone = useEffectEvent(handlers.onGone);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    function retryLater() {
      if (stopped) return;
      setStatus("reconnecting");
      const ceiling = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** failures);
      failures += 1;
      timer = setTimeout(() => void open(), ceiling / 2 + Math.random() * (ceiling / 2));
    }

    async function open() {
      let url: string;
      try {
        ({ url } = await createTicket(binId, viewToken));
      } catch (error) {
        if (stopped) return;
        if (error instanceof ApiError && error.status === 404) {
          gone();
          return;
        }
        retryLater(); // offline, 429, 503: try again later
        return;
      }
      if (stopped) return;

      socket = new WebSocket(url);
      socket.onopen = () => {
        failures = 0;
        setStatus("live");
        connected(); // connect first, then list: nothing captured in between is missed
      };
      socket.onmessage = (event: MessageEvent) => {
        const summary = parseCaptured(event.data);
        if (summary) captured(summary);
      };
      socket.onclose = () => {
        socket = null;
        retryLater();
      };
    }

    void open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [binId, viewToken]);

  return status;
}

/** The request from a "request.captured" message, or null for anything else. */
function parseCaptured(data: unknown): RequestSummary | null {
  if (typeof data !== "string") return null;
  try {
    const message: unknown = JSON.parse(data);
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "request.captured" &&
      "request" in message &&
      typeof message.request === "object" &&
      message.request !== null &&
      "requestId" in message.request
    ) {
      return message.request as RequestSummary;
    }
  } catch {
    // not JSON: e.g. API Gateway's own error messages
  }
  return null;
}
