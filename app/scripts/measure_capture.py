"""Dev only: send rounds of concurrent captures to measure latency (M3-12).

Concurrency forces new execution environments, so the first round is mostly
cold starts and later rounds are warm. The server-side numbers come from the
function's REPORT log lines (see README); this script prints the client view.

Usage:  uv run python scripts/measure_capture.py <capture URL> [rounds] [concurrency] [pause_s]
"""

import statistics
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor


def one_capture(url: str) -> tuple[int, float]:
    body = b'{"measure": true}'
    # S310: only https URLs reach urlopen (checked in main), never file: or custom schemes.
    request = urllib.request.Request(  # noqa: S310
        url, data=body, method="POST", headers={"content-type": "application/json"}
    )
    start = time.perf_counter()
    with urllib.request.urlopen(request, timeout=15) as response:  # noqa: S310
        status = response.status
    return status, (time.perf_counter() - start) * 1000


def main(url: str, rounds: int, concurrency: int, pause_s: float) -> None:
    if not url.startswith("https://"):
        raise SystemExit("the capture URL must start with https://")
    for round_number in range(1, rounds + 1):
        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            results = list(pool.map(one_capture, [url] * concurrency))
        times = sorted(ms for _, ms in results)
        statuses = sorted({status for status, _ in results})
        print(
            f"round {round_number}: statuses {statuses}  "
            f"median {statistics.median(times):6.0f} ms  max {times[-1]:6.0f} ms"
        )
        if round_number < rounds:
            time.sleep(pause_s)


if __name__ == "__main__":
    args = sys.argv[1:]
    main(
        args[0],
        int(args[1]) if len(args) > 1 else 5,
        int(args[2]) if len(args) > 2 else 10,
        float(args[3]) if len(args) > 3 else 5,
    )
