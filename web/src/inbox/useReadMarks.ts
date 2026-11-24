import { useState } from "react";
import { loadRead, saveRead } from "./readMarks";

/** Read marks for one bin, kept in the browser (FR-9). */
export function useReadMarks(binId: string) {
  const [read, setRead] = useState(() => loadRead(binId));

  function markRead(requestId: string) {
    if (read.has(requestId)) return;
    const next = new Set(read).add(requestId);
    saveRead(binId, next);
    setRead(next);
  }

  return { read, markRead };
}
