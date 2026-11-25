"""λ capture: records every request sent to a capture URL (ADR-0005).

Steps, in order:
1. find the bin (404)            2. count the capture (429)
3. store the request (503)       4. update the bin's activity and count
5. evict over the request cap    6. push to open pages (newest 10)
7. reply 200 {"ok": true}

`200` means the request is stored, so steps 4 to 6 only log their failures.
"""

import base64
import json
import math
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from hookbox import config, ids, senders, store, views
from hookbox.log import log
from hookbox.problems import ok, problem

_WINDOW_FORMATS = {"S": "%Y%m%d%H%M%S", "M": "%Y%m%d%H%M", "D": "%Y%m%d"}


def handler(event, context):
    now_ms = int(time.time() * 1000)
    aws_request_id = getattr(context, "aws_request_id", None)
    try:
        return capture(event, store.table(), now_ms, _connections_client())
    except (ClientError, BotoCoreError) as error:
        # Storage failed or timed out before the request was stored: the
        # sender should retry (04 errors). 503, never 404.
        log("capture", status=503, error=_error_code(error), awsRequestId=aws_request_id)
        return problem("unavailable")
    except Exception as error:
        # Unexpected: no internals in the reply; the log line links to the cause.
        log("capture", status=500, error=type(error).__name__, awsRequestId=aws_request_id)
        return problem("internal")


def capture(event: dict, table, now_ms: int, push_client=None) -> dict:
    token, _ = split_capture_path(event)
    bin_ = find_bin(table, token, now_ms)
    if bin_ is None:
        log("capture", status=404)  # never log the token
        return problem("not-found")
    bin_id = bin_["binId"]

    retry_after = count_capture(table, bin_id, now_ms)
    if retry_after is not None:
        log("capture", status=429, binId=bin_id, retryAfter=retry_after)
        return problem("rate-limited", headers={"retry-after": str(retry_after)})

    stored = store_request(table, bin_, event, now_ms)

    # From here on, the request is stored: failures are logged, the reply stays 200.
    evicted = None
    try:
        count = update_bin(table, bin_id, int(bin_["maxExpiresAt"]), now_ms)
        evicted = evict(table, bin_id, count)
    except (ClientError, BotoCoreError) as error:
        log("bin_update_failed", binId=bin_id, error=_error_code(error))

    pushed = gone = None
    if push_client is not None:
        try:
            pushed, gone = notify(table, push_client, bin_id, stored["summary"], now_ms)
        except Exception as error:  # a push is a hint: it never fails the capture
            log("push_failed", binId=bin_id, error=_error_code(error))

    log(
        "capture",
        status=200,
        binId=bin_id,
        requestId=stored["requestId"],
        sender=stored["sender"],
        bodySize=stored["bodySize"],
        truncated=stored["truncated"],
        evicted=evicted or None,
        pushed=pushed,
        gone=gone or None,
        latencyMs=int(time.time() * 1000) - now_ms,
    )
    return ok({"ok": True})


def split_capture_path(event: dict) -> tuple[str, str]:
    """The route is `ANY /h/{proxy+}` (one route, so one shared ceiling):
    `proxy` is "<token>" or "<token>/<sub path>"."""
    proxy = (event.get("pathParameters") or {}).get("proxy", "")
    token, _, sub_path = proxy.partition("/")
    return token, sub_path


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
            if _error_code(error) == "ConditionalCheckFailedException":
                return max(1, math.ceil(end - now_s))
            raise
    return None


def store_request(table, bin_: dict, event: dict, now_ms: int) -> dict:
    """AP-3 (and AP-4 for the retry label): the detail first, then the summary."""
    http = event["requestContext"]["http"]
    received_ms = event["requestContext"].get("timeEpoch", now_ms)

    raw = event.get("body") or ""
    body = base64.b64decode(raw) if event.get("isBase64Encoded") else raw.encode()
    truncated = len(body) > config.MAX_BODY_BYTES
    headers = dict(event.get("headers") or {})
    header_pairs = [[name, value] for name, value in headers.items()]
    if event.get("cookies"):
        # Format 2.0 moves cookies out of the headers; put the header back.
        header_pairs.append(["cookie", "; ".join(event["cookies"])])

    # The path below the capture URL only: the token never leaves the pointer item.
    _, sub_path = split_capture_path(event)
    path = f"/{sub_path}"

    bin_id = bin_["binId"]
    detected = senders.detect(http["method"], path, headers, body, truncated)
    delivery_key = f"{bin_id}#{detected.delivery_id}" if detected.delivery_id else None
    retry_of = find_original(table, delivery_key) if delivery_key else None

    request_id = ids.ulid(received_ms)
    partition = f"BIN#{bin_id}"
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
    summary = {
        "PK": partition,
        "SK": f"REQ#{request_id}",
        "method": http["method"],
        "path": path,
        "contentType": headers.get("content-type"),
        "bodySize": len(body),
        "truncated": truncated,
        "sourceIp": http["sourceIp"],
        "protocol": http["protocol"],
        "receivedAt": datetime.fromtimestamp(received_ms / 1000, UTC).isoformat(),
        "processingMs": max(0, int(time.time() * 1000) - received_ms),
        "sender": detected.sender,
        "title": detected.title,
        "ttl": ttl,
    }
    if delivery_key:
        summary["deliveryKey"] = delivery_key  # puts it in the sparse byDelivery index
    if retry_of:
        summary["retryOf"] = retry_of
    _put_new(table, summary)
    return {
        "summary": summary,
        "requestId": request_id,
        "sender": detected.sender,
        "bodySize": len(body),
        "truncated": truncated,
    }


def find_original(table, delivery_key: str) -> str | None:
    """AP-4: the earliest request in this bin with the same delivery ID.

    The index is eventually consistent and only labels: any failure means no label.
    """
    try:
        items = table.query(
            IndexName="byDelivery",
            KeyConditionExpression=Key("deliveryKey").eq(delivery_key),
        )["Items"]
    except (ClientError, BotoCoreError) as error:
        log("retry_lookup_failed", error=_error_code(error))
        return None
    request_ids = sorted(item["SK"].removeprefix("REQ#") for item in items)
    return request_ids[0] if request_ids else None


def update_bin(table, bin_id: str, max_expires_at: int, now_ms: int) -> int:
    """AP-5, AP-6: restart the idle timer and add 1 to requestCount. Returns the count."""
    now_s = now_ms // 1000
    idle = now_s + config.GUEST_IDLE_TIMEOUT_S
    reply = table.update_item(
        Key={"PK": f"BIN#{bin_id}", "SK": "META"},
        UpdateExpression=(
            "SET lastActivityAt = :now, idleExpiresAt = :idle, #ttl = :ttl ADD requestCount :one"
        ),
        ConditionExpression="attribute_exists(PK)",  # never recreate a deleted bin
        ExpressionAttributeNames={"#ttl": "ttl"},
        ExpressionAttributeValues={
            ":now": now_s,
            ":idle": idle,
            ":ttl": min(idle, max_expires_at),
            ":one": 1,
        },
        ReturnValues="UPDATED_NEW",
    )
    return int(reply["Attributes"]["requestCount"])


def evict(table, bin_id: str, count: int) -> int:
    """AP-7: delete the oldest requests over the cap (FR-5). Returns how many."""
    over = count - config.GUEST_REQUEST_CAP
    if over <= 0:
        return 0
    partition = f"BIN#{bin_id}"
    oldest = table.query(
        KeyConditionExpression=Key("PK").eq(partition) & Key("SK").begins_with("REQ#"),
        ScanIndexForward=True,  # oldest first: ULIDs sort by time
        Limit=over,
        ProjectionExpression="SK",
        ConsistentRead=True,
    )["Items"]
    deleted = 0
    for item in oldest:
        request_id = item["SK"].removeprefix("REQ#")
        # Summary first: once it's gone the request is invisible, and a leftover
        # body is removed by TTL (04 rules).
        old = table.delete_item(
            Key={"PK": partition, "SK": f"REQ#{request_id}"}, ReturnValues="ALL_OLD"
        )
        table.delete_item(Key={"PK": partition, "SK": f"BODY#{request_id}"})
        if "Attributes" in old:  # count only what this call really deleted
            deleted += 1
    if deleted:
        table.update_item(
            Key={"PK": partition, "SK": "META"},
            UpdateExpression="ADD requestCount :minus",
            ConditionExpression="attribute_exists(PK)",
            ExpressionAttributeValues={":minus": -deleted},
        )
    return deleted


def notify(table, client, bin_id: str, summary: dict, now_ms: int) -> tuple[int, int]:
    """Step 6: send the summary to the bin's open pages (ADR-0006, AP-8, AP-9).

    Only the newest connections, so one capture costs at most a fixed number
    of messages (push fan-out limit). Sends run in parallel and each gives up
    quickly, so the push stays within the push time limit. A connection
    reported as gone is deleted: that is how stale records are removed.
    Returns (pushed, gone).
    """
    now_s = now_ms // 1000
    newest = table.query(
        KeyConditionExpression=Key("PK").eq(f"BIN#{bin_id}") & Key("SK").begins_with("CONN#"),
        ScanIndexForward=False,  # newest first: the sort key starts with the connect time
        Limit=config.PUSH_MAX_CONNECTIONS,
        ConsistentRead=True,
    )["Items"]
    live = [item for item in newest if int(item["expiresAt"]) > now_s]
    if not live:
        return 0, 0

    data = json.dumps({"type": "request.captured", "request": views.request_summary(summary)})
    with ThreadPoolExecutor(max_workers=len(live)) as pool:
        outcomes = list(pool.map(lambda item: _send(client, item["connectionId"], data), live))

    gone = [item for item, outcome in zip(live, outcomes, strict=True) if outcome == "gone"]
    for item in gone:
        table.delete_item(Key={"PK": item["PK"], "SK": item["SK"]})
    for item, outcome in zip(live, outcomes, strict=True):
        if outcome not in ("sent", "gone"):  # the page catches up at its next re-list
            log("push_failed", binId=bin_id, connectionId=item["connectionId"], error=outcome)
    return outcomes.count("sent"), len(gone)


def _send(client, connection_id: str, data: str) -> str:
    """The outcome: "sent", "gone", or the error code of a failed send."""
    try:
        client.post_to_connection(ConnectionId=connection_id, Data=data.encode())
        return "sent"
    except ClientError as error:
        code = _error_code(error)
        return "gone" if code == "GoneException" else code
    except BotoCoreError as error:  # e.g. a timeout: the page catches up at its next re-list
        return type(error).__name__


_client = None


def _connections_client():
    """API Gateway's management API for our WebSocket stage, or None before it exists."""
    global _client
    endpoint = os.environ.get("WEBSOCKET_ENDPOINT")
    if not endpoint:
        return None
    if _client is None:
        _client = boto3.client(
            "apigatewaymanagementapi",
            endpoint_url=endpoint,
            config=Config(
                connect_timeout=config.PUSH_CONNECT_TIMEOUT_S,
                read_timeout=config.PUSH_READ_TIMEOUT_S,
                retries={"max_attempts": 1},  # no retry: it would pass the time limit
            ),
        )
    return _client


def _put_new(table, item: dict) -> None:
    """PutItem only if the key is new. A failed condition means an SDK retry of
    this same write already succeeded, so it counts as success (04 rules)."""
    try:
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(PK)")
    except ClientError as error:
        if _error_code(error) != "ConditionalCheckFailedException":
            raise


def _error_code(error: Exception) -> str:
    """The AWS error code only: messages can quote request data."""
    if isinstance(error, ClientError):
        return error.response.get("Error", {}).get("Code", "ClientError")
    return type(error).__name__
