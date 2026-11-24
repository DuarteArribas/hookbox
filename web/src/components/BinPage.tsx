import { useState } from "react";
import type { OpenedBin } from "../bin/openBin";
import { useReadMarks } from "../inbox/useReadMarks";
import { BinPanel } from "./BinPanel";
import { Inbox } from "./Inbox";

/** An opened bin: its URL and deadlines, then its inbox. The inspector joins in M5-4. */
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
      <Inbox
        binId={bin.binId}
        viewToken={viewToken}
        read={read}
        selectedId={selectedId}
        onSelect={select}
      />
    </>
  );
}
