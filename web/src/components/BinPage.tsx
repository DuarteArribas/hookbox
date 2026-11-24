import { useEffect, useState } from "react";
import type { RequestSummary } from "../api/client";
import type { OpenedBin } from "../bin/openBin";
import { useReadMarks } from "../inbox/useReadMarks";
import { useRequests } from "../inbox/useRequests";
import { useLive } from "../live/useLive";
import { BinPanel } from "./BinPanel";
import { Inbox } from "./Inbox";
import { Inspector } from "./Inspector";

type Props = OpenedBin & { onDiscarded: () => void };

/** An opened bin: its URL and deadlines, its inbox, and the selected request.
 * The list lives here, so a rename or delete in the inspector shows in the inbox at once. */
export function BinPage({ bin, viewToken, replacedExpired, onDiscarded }: Props) {
  const requests = useRequests(bin.binId, viewToken);
  const live = useLive(bin.binId, viewToken, {
    onCaptured: requests.add,
    onConnected: requests.reload,
    onGone: onDiscarded, // the bin expired: open it again, which shows the expired notice
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { read, markRead } = useReadMarks(bin.binId);

  function close() {
    if (!selectedId) return;
    setSelectedId(null);
    // Keyboard users continue from the row they opened, not from the top of the page.
    document.querySelector<HTMLElement>(`[data-request-id="${selectedId}"]`)?.focus();
  }

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const target = event.target as HTMLElement;
      // Esc inside a text field belongs to the field (e.g. cancelling a rename).
      if (event.key === "Escape" && !target.closest("input, select, textarea")) close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function select(requestId: string) {
    setSelectedId(requestId);
    markRead(requestId); // opening a request marks it read (FR-9)
  }

  function renamed(summary: RequestSummary) {
    requests.update((items) =>
      items.map((item) => (item.requestId === summary.requestId ? summary : item)),
    );
  }

  function deleted(requestId: string) {
    requests.update((items) => items.filter((item) => item.requestId !== requestId));
    setSelectedId(null);
  }

  function allDeleted() {
    requests.update(() => []);
    setSelectedId(null);
  }

  return (
    <>
      <BinPanel
        bin={bin}
        viewToken={viewToken}
        replacedExpired={replacedExpired}
        onDiscarded={onDiscarded}
      />
      <div className="workspace">
        <Inbox
          binId={bin.binId}
          viewToken={viewToken}
          state={requests.state}
          live={live}
          onReload={requests.reload}
          onAllDeleted={allDeleted}
          read={read}
          selectedId={selectedId}
          onSelect={select}
        />
        {selectedId && (
          <Inspector
            key={selectedId} // a new request starts from "loading", never shows the previous one
            binId={bin.binId}
            viewToken={viewToken}
            requestId={selectedId}
            onSelect={select}
            onRenamed={renamed}
            onDeleted={deleted}
            onClose={close}
          />
        )}
      </div>
    </>
  );
}
