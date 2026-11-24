import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  deleteRequest,
  renameRequest,
  type CapturedRequest,
  type RequestSummary,
} from "../api/client";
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
import { RenameForm } from "./RenameForm";
import { useAction } from "./useAction";

type Props = {
  binId: string;
  viewToken: string;
  requestId: string;
  onSelect: (requestId: string) => void;
  onRenamed: (summary: RequestSummary) => void;
  onDeleted: (requestId: string) => void;
  onClose: () => void;
};

/** One request in full (FR-15 to FR-21, FR-34). All captured content is shown as text. */
export function Inspector(props: Props) {
  const { binId, viewToken, requestId, onClose } = props;
  const state = useCapturedRequest(binId, viewToken, requestId);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    // Side by side on wide screens; below the inbox on phones, so scroll to it there.
    if (window.matchMedia?.("(max-width: 64rem)").matches) {
      section.current?.scrollIntoView?.({ block: "start" });
    }
  }, []);
  const remove = useAction(async () => {
    try {
      await deleteRequest(binId, viewToken, requestId);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error; // already gone
    }
    props.onDeleted(requestId);
  });

  return (
    <section className="inspector" aria-label="Inspector" ref={section}>
      <div className="section-head">
        <h2>request</h2>
        <span className="actions">
          <button
            type="button"
            className="button"
            disabled={remove.busy}
            onClick={() => void remove.run()}
          >
            delete
          </button>{" "}
          <button type="button" className="button" onClick={onClose}>
            close
          </button>
        </span>
      </div>
      {remove.error !== null && (
        <p className="error" role="alert">
          error: {describeError(remove.error)}
        </p>
      )}
      {state.status === "loading" && <p className="dim">loading…</p>}
      {state.status === "error" && (
        <p className="error" role="alert">
          error:{" "}
          {state.error instanceof ApiError && state.error.status === 404
            ? "this request no longer exists (deleted, evicted or expired)."
            : describeError(state.error)}
        </p>
      )}
      {state.status === "ready" && (
        <Details
          binId={binId}
          viewToken={viewToken}
          request={state.request}
          onSelect={props.onSelect}
          onRenamed={props.onRenamed}
        />
      )}
    </section>
  );
}

type DetailsProps = {
  binId: string;
  viewToken: string;
  request: CapturedRequest;
  onSelect: (requestId: string) => void;
  onRenamed: (summary: RequestSummary) => void;
};

function Details({ binId, viewToken, request, onSelect, onRenamed }: DetailsProps) {
  const [title, setTitle] = useState(request.title);
  const [renaming, setRenaming] = useState(false);
  const rename = useAction(async (newTitle: string) => {
    const summary = await renameRequest(binId, viewToken, request.requestId, newTitle);
    setTitle(summary.title);
    setRenaming(false);
    onRenamed(summary);
  });
  const [zone, setZone] = useState<TimeZoneMode>("utc");
  const [target, setTarget] = useState("http://localhost:3000");
  const now = useNow(10_000);
  const body = decodeBody(request.body);
  const other: TimeZoneMode = zone === "utc" ? "local" : "utc";

  return (
    <>
      {renaming ? (
        <RenameForm
          title={title}
          busy={rename.busy}
          onSave={(newTitle) => void rename.run(newTitle)}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <div className="section-head">
          <h3 className="request-title">{title}</h3>
          <button type="button" className="link-button" onClick={() => setRenaming(true)}>
            rename
          </button>
        </div>
      )}
      {rename.error !== null && (
        <p className="error" role="alert">
          error: {describeError(rename.error)}
        </p>
      )}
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
