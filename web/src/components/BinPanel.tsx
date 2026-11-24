import type { Bin } from "../api/client";
import { formatDeadlines } from "../bin/deadlines";
import { useNow } from "../bin/useNow";
import { CopyButton } from "./CopyButton";

type Props = { bin: Bin; replacedExpired: boolean };

/** The capture URL first (FR-1), its deadlines (FR-4) and who can see what (FR-35). */
export function BinPanel({ bin, replacedExpired }: Props) {
  const now = useNow(60_000);

  return (
    <section aria-label="Your bin">
      <p className="label">capture URL</p>
      <div className="capture-url">
        <code>{bin.captureUrl}</code>
        <CopyButton text={bin.captureUrl} />
      </div>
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
