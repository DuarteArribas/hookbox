import { useState } from "react";
import { ApiError, type CapturedRequest } from "../api/client";
import { describeError } from "../api/describeError";
import { useNow } from "../bin/useNow";
import { timeAgo } from "../inbox/view";
import { decodeBody } from "../inspector/body";
import { toCurl } from "../inspector/curl";
import { formatTime, type TimeZoneMode } from "../inspector/time";
import { useCapturedRequest } from "../inspector/useCapturedRequest";
import { BodyView } from "./BodyView";
import { CopyButton } from "./CopyButton";
import { HeaderTable } from "./HeaderTable";

type Props = {
  binId: string;
  viewToken: string;
  requestId: string;
  onSelect: (requestId: string) => void;
  onClose: () => void;
};

/** One request in full (FR-15 to FR-21, FR-34). All captured content is shown as text. */
export function Inspector({ binId, viewToken, requestId, onSelect, onClose }: Props) {
  const state = useCapturedRequest(binId, viewToken, requestId);

  return (
    <section className="inspector" aria-label="Inspector">
      <div className="section-head">
        <h2>request</h2>
        <button type="button" className="button" onClick={onClose}>
          close
        </button>
      </div>
      {state.status === "loading" && <p className="dim">loading…</p>}
      {state.status === "error" && (
        <p className="error" role="alert">
          error:{" "}
          {state.error instanceof ApiError && state.error.status === 404
            ? "this request no longer exists (deleted, evicted or expired)."
            : describeError(state.error)}
        </p>
      )}
      {state.status === "ready" && <Details request={state.request} onSelect={onSelect} />}
    </section>
  );
}

function Details({
  request,
  onSelect,
}: {
  request: CapturedRequest;
  onSelect: (requestId: string) => void;
}) {
  const [zone, setZone] = useState<TimeZoneMode>("utc");
  const [target, setTarget] = useState("http://localhost:3000");
  const now = useNow(10_000);
  const body = decodeBody(request.body);
  const other: TimeZoneMode = zone === "utc" ? "local" : "utc";

  return (
    <>
      <h3 className="request-title">{request.title}</h3>
      <p className="summary">
        <span className="method">{request.method}</span> <span>{request.path}</span>
        {request.query && <span className="dim">?{request.query}</span>}
      </p>
      <p className="badges">
        <span className="tag-plain">{request.sender ?? "unknown sender"}</span>
        <span className="tag-plain">{request.sourceIp}</span>
        <span className="tag-plain">{request.protocol}</span>
        {request.retryOf && (
          <button type="button" className="tag" onClick={() => onSelect(request.retryOf!)}>
            retry of {request.retryOf}
          </button>
        )}
      </p>
      <p className="dim">
        <time
          dateTime={request.receivedAt}
          title={`${formatTime(request.receivedAt, "utc")} · ${formatTime(request.receivedAt, "local")}`}
        >
          {formatTime(request.receivedAt, zone)}
        </time>{" "}
        · {timeAgo(request.receivedAt, now)}
        {request.processingMs !== undefined && (
          <> · processed in {request.processingMs} ms</>
        )} ·{" "}
        <button type="button" className="link-button" onClick={() => setZone(other)}>
          show {other === "utc" ? "UTC" : "local time"}
        </button>
      </p>

      <BodyView body={body} contentType={request.contentType} truncated={request.truncated} />
      <HeaderTable headers={request.headers} />

      <section aria-label="Copy as curl">
        <div className="section-head">
          <h3>replay</h3>
          <label className="dim">
            to{" "}
            <input
              className="input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              aria-label="replay target"
            />
          </label>
          <CopyButton text={toCurl(request, body, target)} label="copy as curl" />
        </div>
      </section>
    </>
  );
}
