import { useState, type KeyboardEvent } from "react";
import { ApiError, deleteAllRequests, type RequestSummary } from "../api/client";
import { describeError } from "../api/describeError";
import { useNow } from "../bin/useNow";
import type { RequestsState } from "../inbox/useRequests";
import type { LiveStatus } from "../live/useLive";
import { ConfirmButton } from "./ConfirmButton";
import { useAction } from "./useAction";
import {
  applyView,
  DEFAULT_VIEW,
  formatSize,
  methodsIn,
  PAGE_SIZE,
  timeAgo,
  type View,
} from "../inbox/view";

type Props = {
  binId: string;
  viewToken: string;
  state: RequestsState;
  /** The live connection; absent where the inbox is shown without one. */
  live?: LiveStatus;
  onReload: () => void;
  onAllDeleted: () => void;
  read: Set<string>;
  selectedId: string | null;
  onSelect: (requestId: string) => void;
};

/** The bin's requests (FR-9 to FR-12). Everything shown is captured text, rendered as text. */
export function Inbox(props: Props) {
  const { binId, viewToken, state, live, onReload, onAllDeleted, read, selectedId, onSelect } =
    props;
  const deleteAll = useAction(async () => {
    await deleteAllRequests(binId, viewToken);
    onAllDeleted();
  });
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [shownCount, setShownCount] = useState(PAGE_SIZE);
  const now = useNow(10_000);

  function changeView(change: Partial<View>) {
    setView({ ...view, ...change });
    setShownCount(PAGE_SIZE);
  }

  const items = state.status === "ready" ? state.items : [];
  const matching = applyView(items, read, view, now);
  const shown = matching.slice(0, shownCount);
  const unread = items.filter((item) => !read.has(item.requestId)).length;

  /** ↑/↓ (or k/j) move the selection through the rows shown, keeping focus on it. */
  function onListKey(event: KeyboardEvent<HTMLUListElement>) {
    const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault(); // the arrow keys would otherwise scroll the page
    const current = shown.findIndex((item) => item.requestId === selectedId);
    const next = shown[Math.min(shown.length - 1, Math.max(0, current + step))];
    if (!next) return;
    onSelect(next.requestId);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-request-id="${next.requestId}"]`)
      ?.focus();
  }

  return (
    <section className="inbox" aria-label="Inbox">
      <div className="inbox-head">
        <h2>
          inbox · {items.length} {items.length === 1 ? "request" : "requests"}
          {unread > 0 && <span className="unread-count"> · {unread} unread</span>}
        </h2>
        <span className="actions">
          {live && <LiveBadge status={live} />}{" "}
          {items.length > 0 && (
            <ConfirmButton
              label="delete all"
              question={`Delete all ${items.length} requests? The URL keeps working.`}
              confirmLabel="delete all"
              disabled={deleteAll.busy}
              onConfirm={() => void deleteAll.run()}
            />
          )}{" "}
          <button type="button" className="button" onClick={onReload}>
            refresh
          </button>
        </span>
      </div>
      {deleteAll.error !== null && (
        <p className="error" role="alert">
          error: {describeError(deleteAll.error)}
        </p>
      )}

      <div className="filters">
        <label>
          sort{" "}
          <select
            value={view.sort}
            onChange={(e) => changeView({ sort: e.target.value as View["sort"] })}
          >
            <option value="newest">newest first</option>
            <option value="oldest">oldest first</option>
            <option value="unread">unread first</option>
          </select>
        </label>
        <label>
          method{" "}
          <select value={view.method} onChange={(e) => changeView({ method: e.target.value })}>
            <option value="all">all</option>
            {methodsIn(items).map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </label>
        <label>
          sender{" "}
          <select
            value={view.sender}
            onChange={(e) => changeView({ sender: e.target.value as View["sender"] })}
          >
            <option value="all">all</option>
            <option value="github">GitHub</option>
            <option value="stripe">Stripe</option>
            <option value="slack">Slack</option>
            <option value="curl">curl</option>
            <option value="other">other</option>
          </select>
        </label>
        <label>
          time{" "}
          <select
            value={view.range}
            onChange={(e) => changeView({ range: e.target.value as View["range"] })}
          >
            <option value="all">any time</option>
            <option value="15m">last 15 min</option>
            <option value="1h">last hour</option>
            <option value="24h">last 24 h</option>
          </select>
        </label>
      </div>

      {state.status === "loading" && <p className="dim">loading requests…</p>}
      {state.status === "error" && (
        <p className="error" role="alert">
          error:{" "}
          {state.error instanceof ApiError && state.error.status === 404
            ? "this bin has expired. Reload the page to get a new one."
            : describeError(state.error)}
        </p>
      )}
      {state.status === "ready" && items.length === 0 && (
        <p className="dim">no requests yet. Send one to the capture URL above.</p>
      )}
      {items.length > 0 && matching.length === 0 && (
        <p className="dim">no requests match these filters.</p>
      )}

      {shown.length > 0 && (
        <p className="dim keys">keys: ↑ ↓ to move · Enter to open · Esc to close</p>
      )}
      <ul className="requests" onKeyDown={onListKey}>
        {shown.map((item) => (
          <RequestRow
            key={item.requestId}
            item={item}
            unread={!read.has(item.requestId)}
            selected={item.requestId === selectedId}
            now={now}
            onSelect={onSelect}
          />
        ))}
      </ul>

      {matching.length > shown.length && (
        <p>
          <button
            type="button"
            className="button"
            onClick={() => setShownCount(shownCount + PAGE_SIZE)}
          >
            show more
          </button>{" "}
          <span className="dim">
            showing {shown.length} of {matching.length}
          </span>
        </p>
      )}
    </section>
  );
}

type RowProps = {
  item: RequestSummary;
  unread: boolean;
  selected: boolean;
  now: number;
  onSelect: (requestId: string) => void;
};

function RequestRow({ item, unread, selected, now, onSelect }: RowProps) {
  return (
    <li>
      <button
        type="button"
        className={`request${unread ? " unread" : ""}${selected ? " selected" : ""}`}
        data-request-id={item.requestId}
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(item.requestId)}
      >
        <span className="badge" aria-hidden="true">
          {unread ? "●" : " "}
        </span>
        {unread && <span className="sr-only">unread, </span>}
        <span className="when" title={item.receivedAt}>
          {timeAgo(item.receivedAt, now)}
        </span>
        <span className="method">{item.method}</span>
        <span className="title">{item.title}</span>
        <span className="size dim">{formatSize(item.bodySize)}</span>
        {item.retryOf && <span className="tag">retry</span>}
      </button>
    </li>
  );
}

const LIVE_LABELS: Record<LiveStatus, string> = {
  connecting: "connecting…",
  live: "live",
  reconnecting: "reconnecting…",
};

/** Whether new requests appear by themselves. Announced politely to screen readers. */
function LiveBadge({ status }: { status: LiveStatus }) {
  return (
    <span className={`live live-${status}`} aria-live="polite">
      <span aria-hidden="true">{status === "live" ? "●" : "○"}</span> {LIVE_LABELS[status]}
    </span>
  );
}
