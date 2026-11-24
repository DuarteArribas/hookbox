import { useState } from "react";
import type { OpenedBin } from "../bin/openBin";
import { useReadMarks } from "../inbox/useReadMarks";
import { BinPanel } from "./BinPanel";
import { Inbox } from "./Inbox";
import { Inspector } from "./Inspector";

/** An opened bin: its URL and deadlines, its inbox, and the selected request. */
export function BinPage({ bin, viewToken, replacedExpired }: OpenedBin) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { read, markRead } = useReadMarks(bin.binId);

  function select(requestId: string) {
    setSelectedId(requestId);
    markRead(requestId); // opening a request marks it read (FR-9)
  }

  return (
    <>
      <BinPanel bin={bin} replacedExpired={replacedExpired} />
      <div className="workspace">
        <Inbox
          binId={bin.binId}
          viewToken={viewToken}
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
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </>
  );
}
