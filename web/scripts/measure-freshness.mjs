// Dev only: measure freshness, NFR-2 "a captured request appears on an open
// page within 1 s (p95)" (M6-5).
//
// It does what the page does: creates a bin, gets a ticket, opens the live
// connection. Then it sends webhooks one at a time, each to its own path, and
// times each from sending to the push arriving. The bin is deleted at the end.
// Node's built-in fetch and WebSocket only: no dependencies.
//
// Usage: node web/scripts/measure-freshness.mjs <api_url> [count] [pause_ms]
//        api_url: terraform -chdir=infra/envs/dev output -raw api_url

const TARGET_MS = 1000; // NFR-2
const WAIT_MS = 5000; // a push later than this counts as missed

const [apiUrl, countArg = "50", pauseArg = "300"] = process.argv.slice(2);
if (!apiUrl?.startsWith("https://")) {
  console.error("usage: node web/scripts/measure-freshness.mjs <https api_url> [count] [pause_ms]");
  process.exit(2);
}
const count = Number(countArg);
const pauseMs = Number(pauseArg);
const api = apiUrl.endsWith("/") ? apiUrl : `${apiUrl}/`;

async function call(method, path, headers = {}) {
  const reply = await fetch(new URL(path, api), { method, headers });
  if (!reply.ok) throw new Error(`${method} ${path}: HTTP ${reply.status}`);
  return reply.status === 204 ? null : reply.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Nearest-rank percentile of sorted numbers. */
function percentile(sorted, p) {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Every send counts: a missed push is Infinity, so it can't hide from the p95. */
function summary(label, samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const show = (ms) => (Number.isFinite(ms) ? `${ms.toFixed(0)} ms` : "missed");
  const p95 = percentile(sorted, 95);
  console.log(
    `${label}: n=${sorted.length}  p50=${show(percentile(sorted, 50))}` +
      `  p95=${show(p95)}  max=${show(sorted.at(-1))}` +
      `  → ${p95 <= TARGET_MS ? "meets" : "misses"} the 1 s target`,
  );
}

const bin = await call("POST", "bins", { "idempotency-key": crypto.randomUUID() });
const auth = { authorization: `Bearer ${bin.viewToken}` };
console.log(`bin ${bin.binId} created; connecting…`);

try {
  const { url } = await call("POST", `bins/${bin.binId}/tickets`, auth);
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("the WebSocket didn't open"));
  });

  // path → the function that records that request's arrival time
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "request.captured") waiting.get(message.request.path)?.(performance.now());
  };

  const samples = [];
  const missed = [];
  for (let i = 1; i <= count; i++) {
    const path = `/m${i}`;
    const arrived = new Promise((resolve) => {
      waiting.set(path, resolve);
      setTimeout(() => resolve(null), WAIT_MS);
    });
    const start = performance.now();
    const reply = await fetch(`${bin.captureUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ measure: i }),
    });
    const replied = performance.now() - start; // capture pushes before it replies
    const at = await arrived;
    waiting.delete(path);
    if (at === null) {
      const when = new Date().toISOString();
      missed.push(
        `${path}: capture replied ${reply.status} after ${replied.toFixed(0)} ms, ${when}`,
      );
      samples.push(Infinity);
    } else {
      samples.push(at - start);
    }
    await sleep(pauseMs);
  }
  socket.close();

  console.log(`sent ${count}, pushed ${count - missed.length}, missed ${missed.length}`);
  for (const line of missed) console.log(`  missed ${line}`);
  if (samples.length > 1) {
    summary("all        ", samples);
    summary("without 1st", samples.slice(1)); // the first send is usually a cold start
  }
} finally {
  await call("DELETE", `bins/${bin.binId}`, auth);
  console.log(`bin ${bin.binId} deleted`);
}
