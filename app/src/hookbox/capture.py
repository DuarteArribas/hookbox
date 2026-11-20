"""λ capture: records every request sent to a capture URL (ADR-0005).

Steps, in order: find the bin (404), count the capture (429), store the
request (503 on failure), reply 200. Updating the bin, eviction and push come
in later items (M3-7, M6).
"""

import base64
import math
import time
from datetime import UTC, datetime

from botocore.exceptions import BotoCoreError, ClientError

from hookbox import config, ids, store
from hookbox.problems import ok, problem

_WINDOW_FORMATS = {"S": "%Y%m%d%H%M%S", "M": "%Y%m%d%H%M", "D": "%Y%m%d"}


def handler(event, context):
    now_ms = int(time.time() * 1000)
    try:
        return capture(event, store.table(), now_ms)
    except ClientError, BotoCoreError:
        # Storage failed or timed out: the sender should retry (04 errors).
        return problem("unavailable")


def capture(event: dict, table, now_ms: int) -> dict:
    token = (event.get("pathParameters") or {}).get("captureToken", "")
    bin_ = find_bin(table, token, now_ms)
    if bin_ is None:
        return problem("not-found")

    retry_after = count_capture(table, bin_["binId"], now_ms)
    if retry_after is not None:
        return problem("rate-limited", headers={"retry-after": str(retry_after)})

    store_request(table, bin_, event, now_ms)
    return ok({"ok": True})


def find_bin(table, token: str, now_ms: int) -> dict | None:
    """AP-1: token pointer, then the bin. Unknown or expired: None."""
    if not token:
        return None
    pointer = table.get_item(Key={"PK": f"TOKEN#{token}", "SK": "TOKEN"}, ConsistentRead=True).get(
        "Item"
    )
    if pointer is None:
        return None
    meta = table.get_item(
        Key={"PK": f"BIN#{pointer['binId']}", "SK": "META"}, ConsistentRead=True
    ).get("Item")
    if meta is None:
        return None
    now_s = now_ms // 1000
    # TTL deletes late, so reads hide expired bins themselves (ADR-0007).
    if now_s >= int(meta["idleExpiresAt"]) or now_s >= int(meta["maxExpiresAt"]):
        return None
    return {**meta, "binId": pointer["binId"]}


def count_capture(table, bin_id: str, now_ms: int) -> int | None:
    """AP-2: add 1 to each window's counter, only if under its maximum.

    Returns None if allowed, or the seconds until the refusing window ends.
    """
    now_s = now_ms / 1000
    for code, seconds, maximum in config.CAPTURE_LIMITS:
        start = int(now_s) // seconds * seconds  # calendar windows, in UTC
        end = start + seconds
        label = datetime.fromtimestamp(start, UTC).strftime(_WINDOW_FORMATS[code])
        try:
            table.update_item(
                Key={"PK": f"COUNTER#BIN#{bin_id}#{code}#{label}", "SK": "COUNTER"},
                UpdateExpression="ADD #count :one SET #ttl = :ttl",
                ConditionExpression="attribute_not_exists(PK) OR #count < :max",
                ExpressionAttributeNames={"#count": "count", "#ttl": "ttl"},
                ExpressionAttributeValues={":one": 1, ":max": maximum, ":ttl": end + 3600},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return max(1, math.ceil(end - now_s))
            raise
    return None


def store_request(table, bin_: dict, event: dict, now_ms: int) -> str:
    """AP-3: the detail first, then the summary (04 rules). Returns the request ID."""
    http = event["requestContext"]["http"]
    received_ms = event["requestContext"].get("timeEpoch", now_ms)

    raw = event.get("body") or ""
    body = base64.b64decode(raw) if event.get("isBase64Encoded") else raw.encode()
    headers = dict(event.get("headers") or {})
    header_pairs = [[name, value] for name, value in headers.items()]
    if event.get("cookies"):
        # Format 2.0 moves cookies out of the headers; put the header back.
        header_pairs.append(["cookie", "; ".join(event["cookies"])])

    # The path below the capture URL only: the token never leaves the pointer item.
    sub_path = (event.get("pathParameters") or {}).get("subPath")
    path = f"/{sub_path}" if sub_path else "/"

    request_id = ids.ulid(received_ms)
    partition = f"BIN#{bin_['binId']}"
    ttl = int(bin_["maxExpiresAt"])

    _put_new(
        table,
        {
            "PK": partition,
            "SK": f"BODY#{request_id}",
            "query": event.get("rawQueryString", ""),
            "headers": header_pairs,
            "body": body[: config.MAX_BODY_BYTES],
            "ttl": ttl,
        },
    )
    _put_new(
        table,
        {
            "PK": partition,
            "SK": f"REQ#{request_id}",
            "method": http["method"],
            "path": path,
            "contentType": headers.get("content-type"),
            "bodySize": len(body),
            "truncated": len(body) > config.MAX_BODY_BYTES,
            "sourceIp": http["sourceIp"],
            "protocol": http["protocol"],
            "receivedAt": datetime.fromtimestamp(received_ms / 1000, UTC).isoformat(),
            "processingMs": max(0, int(time.time() * 1000) - received_ms),
            "title": f"{http['method']} {path}"[: config.MAX_TITLE_CHARS],
            "ttl": ttl,
        },
    )
    return request_id


def _put_new(table, item: dict) -> None:
    """PutItem only if the key is new. A failed condition means an SDK retry of
    this same write already succeeded, so it counts as success (04 rules)."""
    try:
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(PK)")
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
