import { useState } from "react";
import { formatSize } from "../inbox/view";
import { formatBody, hexDump, type DecodedBody } from "../inspector/body";
import { CopyButton } from "./CopyButton";

const HEX_PREVIEW_BYTES = 4096;

type Props = { body: DecodedBody; contentType: string | null | undefined; truncated: boolean };

/** FR-18: content type and size first, then the body formatted by its type, as text. */
export function BodyView({ body, contentType, truncated }: Props) {
  const [showAllHex, setShowAllHex] = useState(false);
  const formatted = formatBody(body, contentType);

  return (
    <section aria-label="Body">
      <div className="section-head">
        <h3>body</h3>
        <span className="dim">
          {contentType ?? "no content type"} · {formatSize(body.bytes.length)}
        </span>
        {formatted.kind !== "empty" && (
          <CopyButton
            text={body.text ?? body.base64}
            label={body.text === null ? "copy as base64" : "copy"}
          />
        )}
      </div>
      {truncated && (
        <p className="warn">
          ! Truncated: the body was over the maximum size, so only its start was kept.
        </p>
      )}
      {formatted.kind === "empty" && <p className="dim">no body</p>}
      {(formatted.kind === "json" || formatted.kind === "xml" || formatted.kind === "text") && (
        <pre className="code">{formatted.text}</pre>
      )}
      {formatted.kind === "form" && (
        <table className="kv">
          <tbody>
            {formatted.pairs.map(([name, value], i) => (
              <tr key={i}>
                <th scope="row">{name}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {formatted.kind === "binary" && (
        <>
          <pre className="code hex">
            {hexDump(body.bytes, showAllHex ? body.bytes.length : HEX_PREVIEW_BYTES)}
          </pre>
          {!showAllHex && body.bytes.length > HEX_PREVIEW_BYTES && (
            <button type="button" className="button" onClick={() => setShowAllHex(true)}>
              show all {formatSize(body.bytes.length)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
