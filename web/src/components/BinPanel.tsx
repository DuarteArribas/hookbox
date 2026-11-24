import type { Bin } from "../api/client";
import { describeError } from "../api/describeError";
import { formatDeadlines } from "../bin/deadlines";
import { discardBin } from "../bin/discardBin";
import { useNow } from "../bin/useNow";
import { ConfirmButton } from "./ConfirmButton";
import { CopyButton } from "./CopyButton";
import { useAction } from "./useAction";

type Props = {
  bin: Bin;
  viewToken: string;
  replacedExpired: boolean;
  onDiscarded: () => void;
};

/** The capture URL first (FR-1), its deadlines (FR-4) and who can see what (FR-35). */
export function BinPanel({ bin, viewToken, replacedExpired, onDiscarded }: Props) {
  const now = useNow(60_000);
  const newUrl = useAction(async () => {
    await discardBin(bin.binId, viewToken);
    onDiscarded();
  });

  return (
    <section aria-label="Your bin">
      <p className="label">capture URL</p>
      <div className="capture-url">
        <code>{bin.captureUrl}</code>
        <CopyButton text={bin.captureUrl} />
        <ConfirmButton
          label="new URL"
          question="Delete this bin and all its requests? The old URL stops working."
          confirmLabel="delete and get a new URL"
          disabled={newUrl.busy}
          onConfirm={() => void newUrl.run()}
        />
      </div>
      {newUrl.error !== null && (
        <p className="error" role="alert">
          error: {describeError(newUrl.error)} Your current URL still works.
        </p>
      )}
      {replacedExpired && (
        <p className="warn" role="status">
          Your previous bin expired, so this is a new one.
        </p>
      )}
      <p className="dim">{formatDeadlines(bin, now)}</p>
      <p className="notice">
        ! Everything sent to this URL can be read by anyone with this bin&apos;s view token, which
        is kept in this browser, until the bin expires. Don&apos;t send production secrets.
      </p>
      <p className="dim">
        Try it: <code>curl -X POST {bin.captureUrl} -d hello</code>
      </p>
    </section>
  );
}
