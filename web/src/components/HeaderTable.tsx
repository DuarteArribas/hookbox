import { CopyButton } from "./CopyButton";

// FR-19: headers that identify the sender are shown first, the full list one click away.
const SENDER_HEADERS = new Set([
  "x-github-event",
  "x-github-delivery",
  "x-hub-signature-256",
  "stripe-signature",
  "x-slack-signature",
  "x-slack-request-timestamp",
  "user-agent",
  "content-type",
]);

export function HeaderTable({ headers }: { headers: string[][] }) {
  const key = headers.filter(([name]) => SENDER_HEADERS.has((name ?? "").toLowerCase()));

  return (
    <section aria-label="Headers">
      <div className="section-head">
        <h3>headers</h3>
        <span className="dim">{headers.length}</span>
      </div>
      {key.length > 0 && <Rows headers={key} />}
      <details>
        <summary>all headers</summary>
        <Rows headers={headers} />
      </details>
    </section>
  );
}

function Rows({ headers }: { headers: string[][] }) {
  return (
    <table className="kv">
      <tbody>
        {headers.map(([name = "", value = ""], i) => (
          <tr key={i}>
            <th scope="row">{name}</th>
            <td>
              {value} <CopyButton text={value} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
