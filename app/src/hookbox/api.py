"""λ api: the page API (docs/api/openapi.yaml, 04 access patterns AP-10 to AP-23).

One function serves every page route; it dispatches on API Gateway's route key.
Every route except bin creation first opens the bin with its view token (AP-12):
a missing, expired or wrong-token bin always gives the same 404 (NFR-7).
"""

import base64
import binascii
import hmac
import json
import math
import os
import re
import time
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError

from hookbox import config, ids, store
from hookbox.log import log
from hookbox.problems import no_content, ok, problem

_ULID = re.compile(r"^[0-9A-HJKMNP-TV-Z]{26}$")


class InvalidRequest(Exception):
    """A 400: the message is safe to show (it names the parameter, never its value)."""


def handler(event, context):
    now_ms = int(time.time() * 1000)
    route = event.get("routeKey", "")
    aws_request_id = getattr(context, "aws_request_id", None)
    try:
        reply = route_request(event, store.table(), now_ms)
    except InvalidRequest as error:
        reply = problem("invalid-request", detail=str(error))
    except (ClientError, BotoCoreError) as error:
        log("api", route=route, status=503, error=_error_code(error), awsRequestId=aws_request_id)
        return problem("unavailable")
    except Exception as error:
        log("api", route=route, status=500, error=type(error).__name__, awsRequestId=aws_request_id)
        return problem("internal")
    log("api", route=route, status=reply["statusCode"], latencyMs=int(time.time() * 1000) - now_ms)
    return reply


def route_request(event: dict, table, now_ms: int) -> dict:
    route = event.get("routeKey", "")
    if route == "POST /bins":
        return create_bin(event, table, now_ms)

    bin_ = open_bin(event, table, now_ms)
    if bin_ is None:
        return problem("not-found")

    params = event.get("pathParameters") or {}
    request_id = params.get("requestId", "")
    routes = {
        "GET /bins/{binId}": lambda: get_bin(event, table, bin_, now_ms),
        "DELETE /bins/{binId}": lambda: delete_bin(table, bin_),
        "GET /bins/{binId}/requests": lambda: list_requests(event, table, bin_, now_ms),
        "DELETE /bins/{binId}/requests": lambda: delete_all_requests(table, bin_),
        "GET /bins/{binId}/requests/{requestId}": lambda: get_request(table, bin_, request_id),
        "PATCH /bins/{binId}/requests/{requestId}": lambda: rename_request(
            event, table, bin_, request_id
        ),
        "DELETE /bins/{binId}/requests/{requestId}": lambda: delete_request(
            table, bin_, request_id
        ),
        "POST /bins/{binId}/tickets": lambda: create_ticket(table, bin_, now_ms),
    }
    action = routes.get(route)
    return action() if action else problem("not-found")


# --- Bins ---


def create_bin(event: dict, table, now_ms: int) -> dict:
    """AP-10, AP-11: retry-safe creation, limited per IP."""
    key = _header(event, "idempotency-key")
    try:
        key = str(uuid.UUID(key))
    except ValueError:
        raise InvalidRequest("Idempotency-Key must be a UUID") from None
    now_s = now_ms // 1000

    # A retry is answered from the record, before the IP counter (04 rate limits).
    replay = _idempotent_reply(table, key, now_s)
    if replay is not None:
        return ok(replay, status=201)

    retry_after = _count_ip(table, event["requestContext"]["http"]["sourceIp"], now_s)
    if retry_after is not None:
        return problem("rate-limited", headers={"retry-after": str(retry_after)})

    bin_id = ids.new_token()
    capture_token = ids.new_token()
    view_token = ids.new_token()
    idle = now_s + config.GUEST_IDLE_TIMEOUT_S
    maximum = now_s + config.GUEST_MAX_LIFETIME_S
    meta = {
        "PK": f"BIN#{bin_id}",
        "SK": "META",
        "viewTokenHash": ids.hash_token(view_token),
        "captureToken": capture_token,
        "createdAt": now_s,
        "lastActivityAt": now_s,
        "idleExpiresAt": idle,
        "maxExpiresAt": maximum,
        "requestCount": 0,
        "ttl": min(idle, maximum),
    }
    reply = {
        **_bin_view(event, {**meta, "binId": bin_id}),
        "viewToken": view_token,
    }
    expires = now_s + config.IDEMPOTENCY_WINDOW_S
    try:
        # One transaction: no bin without its pointer and its idempotency record.
        table.meta.client.transact_write_items(
            TransactItems=[
                _put(table, meta, "attribute_not_exists(PK)"),
                _put(
                    table,
                    {
                        "PK": f"TOKEN#{capture_token}",
                        "SK": "TOKEN",
                        "binId": bin_id,
                        "ttl": maximum,
                    },
                    "attribute_not_exists(PK)",
                ),
                _put(
                    table,
                    {
                        "PK": f"IDEM#{key}",
                        "SK": "IDEM",
                        "binId": bin_id,
                        "response": json.dumps(reply),
                        "expiresAt": expires,
                        "ttl": expires,
                    },
                    "attribute_not_exists(PK) OR expiresAt < :now",
                    {":now": now_s},
                ),
            ]
        )
    except ClientError as error:
        if _error_code(error) != "TransactionCanceledException":
            raise
        # A concurrent attempt with the same key won: answer with its bin (04 flows).
        replay = _idempotent_reply(table, key, now_s)
        if replay is None:
            raise
        return ok(replay, status=201)
    return ok(reply, status=201)


def open_bin(event: dict, table, now_ms: int) -> dict | None:
    """AP-12: the bin, only for its own view token. Everything else: None (one 404)."""
    bin_id = (event.get("pathParameters") or {}).get("binId", "")
    token = _bearer_token(event)
    if not bin_id or not token:
        return None
    meta = table.get_item(Key={"PK": f"BIN#{bin_id}", "SK": "META"}, ConsistentRead=True).get(
        "Item"
    )
    if meta is None:
        return None
    # Constant time: the comparison takes as long whatever the token (NFR-7).
    if not hmac.compare_digest(ids.hash_token(token), meta["viewTokenHash"]):
        return None
    now_s = now_ms // 1000
    if now_s >= int(meta["idleExpiresAt"]) or now_s >= int(meta["maxExpiresAt"]):
        return None
    return {**meta, "binId": bin_id}


def get_bin(event: dict, table, bin_: dict, now_ms: int) -> dict:
    """AP-22: opening the page is activity, so it restarts the idle timer (FR-4)."""
    now_s = now_ms // 1000
    idle = now_s + config.GUEST_IDLE_TIMEOUT_S
    try:
        updated = table.update_item(
            Key={"PK": f"BIN#{bin_['binId']}", "SK": "META"},
            UpdateExpression="SET lastActivityAt = :now, idleExpiresAt = :idle, #ttl = :ttl",
            ConditionExpression="attribute_exists(PK)",
            ExpressionAttributeNames={"#ttl": "ttl"},
            ExpressionAttributeValues={
                ":now": now_s,
                ":idle": idle,
                ":ttl": min(idle, int(bin_["maxExpiresAt"])),
            },
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as error:
        if _error_code(error) == "ConditionalCheckFailedException":
            return problem("not-found")  # deleted between the read and this update
        raise
    return ok(_bin_view(event, {**updated, "binId": bin_["binId"]}))


def delete_bin(table, bin_: dict) -> dict:
    """AP-21 (without the re-creation, which is POST /bins) and AP-28."""
    partition = f"BIN#{bin_['binId']}"
    # The pointer first: from here on, the capture URL replies 404 (FR-3).
    table.delete_item(Key={"PK": f"TOKEN#{bin_['captureToken']}", "SK": "TOKEN"})
    table.delete_item(Key={"PK": partition, "SK": "META"})
    _delete_children(table, partition, "REQ#", with_bodies=True)
    _delete_children(table, partition, "CONN#", with_bodies=False)
    return no_content()


# --- Requests ---


def list_requests(event: dict, table, bin_: dict, now_ms: int) -> dict:
    """AP-13, AP-14. The cursor carries only the sort key (TM-6)."""
    query = event.get("queryStringParameters") or {}
    order = query.get("order", "newest")
    if order not in ("newest", "oldest"):
        raise InvalidRequest("order must be newest or oldest")
    try:
        limit = int(query.get("limit", config.LIST_LIMIT_DEFAULT))
    except ValueError:
        raise InvalidRequest("limit must be an integer") from None
    if not 1 <= limit <= config.LIST_LIMIT_MAX:
        raise InvalidRequest(f"limit must be between 1 and {config.LIST_LIMIT_MAX}")

    partition = f"BIN#{bin_['binId']}"
    arguments = {
        "KeyConditionExpression": Key("PK").eq(partition) & Key("SK").begins_with("REQ#"),
        "ScanIndexForward": order == "oldest",
        "Limit": limit,
        "ConsistentRead": True,
    }
    if "cursor" in query:
        # The partition key is rebuilt from the checked bin ID, never taken from the cursor.
        arguments["ExclusiveStartKey"] = {"PK": partition, "SK": _decode_cursor(query["cursor"])}
    page = table.query(**arguments)

    now_s = now_ms // 1000
    items = [_summary(item) for item in page["Items"] if int(item.get("ttl", now_s + 1)) > now_s]
    last = page.get("LastEvaluatedKey")
    return ok({"items": items, "nextCursor": _encode_cursor(last["SK"]) if last else None})


def get_request(table, bin_: dict, request_id: str) -> dict:
    """AP-17: the summary and the detail, in one call."""
    if not _ULID.match(request_id):
        return problem("not-found")
    partition = f"BIN#{bin_['binId']}"
    keys = [
        {"PK": partition, "SK": f"REQ#{request_id}"},
        {"PK": partition, "SK": f"BODY#{request_id}"},
    ]
    reply = store.resource().batch_get_item(
        RequestItems={table.name: {"Keys": keys, "ConsistentRead": True}}
    )
    found = {item["SK"].split("#")[0]: item for item in reply["Responses"].get(table.name, [])}
    if "REQ" not in found:
        return problem("not-found")
    detail = found.get("BODY", {})
    body = detail.get("body")
    return ok(
        {
            **_summary(found["REQ"]),
            "query": detail.get("query", ""),
            "headers": [list(pair) for pair in detail.get("headers", [])],
            "body": base64.b64encode(bytes(body.value) if body else b"").decode(),
        }
    )


def rename_request(event: dict, table, bin_: dict, request_id: str) -> dict:
    """AP-18. Titles are shown as text, never as HTML (NFR-17)."""
    try:
        payload = json.loads(_body(event) or "null")
    except ValueError:
        raise InvalidRequest("the body must be JSON") from None
    if not isinstance(payload, dict) or set(payload) != {"title"}:
        raise InvalidRequest("the body must be an object with only a title")
    title = payload["title"]
    if not isinstance(title, str) or not 1 <= len(title) <= config.MAX_TITLE_CHARS:
        raise InvalidRequest(f"title must be 1 to {config.MAX_TITLE_CHARS} characters")
    if not _ULID.match(request_id):
        return problem("not-found")
    try:
        updated = table.update_item(
            Key={"PK": f"BIN#{bin_['binId']}", "SK": f"REQ#{request_id}"},
            UpdateExpression="SET title = :title",
            ConditionExpression="attribute_exists(PK)",  # never create a ghost summary
            ExpressionAttributeValues={":title": title},
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as error:
        if _error_code(error) == "ConditionalCheckFailedException":
            return problem("not-found")
        raise
    return ok(_summary(updated))


def delete_request(table, bin_: dict, request_id: str) -> dict:
    """AP-19: summary first, then detail; count down only what was really deleted."""
    if not _ULID.match(request_id):
        return problem("not-found")
    partition = f"BIN#{bin_['binId']}"
    old = table.delete_item(
        Key={"PK": partition, "SK": f"REQ#{request_id}"}, ReturnValues="ALL_OLD"
    )
    table.delete_item(Key={"PK": partition, "SK": f"BODY#{request_id}"})
    if "Attributes" not in old:
        return problem("not-found")
    _count_down(table, partition, 1)
    return no_content()


def delete_all_requests(table, bin_: dict) -> dict:
    """AP-20: keeps the bin and its capture URL (FR-13)."""
    partition = f"BIN#{bin_['binId']}"
    deleted = _delete_children(table, partition, "REQ#", with_bodies=True)
    if deleted:
        _count_down(table, partition, deleted)
    return no_content()


# --- Push tickets ---


def create_ticket(table, bin_: dict, now_ms: int) -> dict:
    """AP-23: a single-use ticket for the WebSocket connection (ADR-0006)."""
    websocket_url = os.environ.get("WEBSOCKET_URL", "")
    if not websocket_url:
        return problem("unavailable", detail="live updates are not available yet")
    ticket = ids.new_token()
    expires = now_ms // 1000 + config.TICKET_LIFETIME_S
    table.put_item(
        Item={
            "PK": f"TICKET#{ticket}",
            "SK": "TICKET",
            "binId": bin_["binId"],
            "expiresAt": expires,
            "ttl": expires + 3600,
        }
    )
    return ok(
        {"ticket": ticket, "expiresAt": _iso(expires), "url": f"{websocket_url}?ticket={ticket}"},
        status=201,
    )


# --- Helpers ---


def _bin_view(event: dict, meta: dict) -> dict:
    """The Bin schema. The capture URL uses the domain the page called."""
    domain = event["requestContext"]["domainName"]
    return {
        "binId": meta["binId"],
        "captureUrl": f"https://{domain}/h/{meta['captureToken']}",
        "createdAt": _iso(meta["createdAt"]),
        "idleExpiresAt": _iso(meta["idleExpiresAt"]),
        "maxExpiresAt": _iso(meta["maxExpiresAt"]),
        "requestCount": int(meta["requestCount"]),
    }


def _summary(item: dict) -> dict:
    """The RequestSummary schema, from a REQ# item."""
    return {
        "requestId": item["SK"].removeprefix("REQ#"),
        "receivedAt": item["receivedAt"],
        "method": item["method"],
        "path": item["path"],
        "title": item["title"],
        "sender": item.get("sender"),
        "sourceIp": item["sourceIp"],
        "protocol": item["protocol"],
        "contentType": item.get("contentType"),
        "bodySize": int(item["bodySize"]),
        "truncated": bool(item["truncated"]),
        "processingMs": int(item.get("processingMs", 0)),
        "retryOf": item.get("retryOf"),
    }


def _idempotent_reply(table, key: str, now_s: int) -> dict | None:
    record = table.get_item(Key={"PK": f"IDEM#{key}", "SK": "IDEM"}, ConsistentRead=True).get(
        "Item"
    )
    if record is None or int(record["expiresAt"]) <= now_s:
        return None
    return json.loads(record["response"])


def _count_ip(table, ip: str, now_s: int) -> int | None:
    """AP-11: the hourly bin-creation counter for this IP. Returns Retry-After or None."""
    start = now_s // 3600 * 3600
    label = datetime.fromtimestamp(start, UTC).strftime("%Y%m%d%H")
    try:
        table.update_item(
            Key={"PK": f"COUNTER#IP#{ip}#H#{label}", "SK": "COUNTER"},
            UpdateExpression="ADD #count :one SET #ttl = :ttl",
            ConditionExpression="attribute_not_exists(PK) OR #count < :max",
            ExpressionAttributeNames={"#count": "count", "#ttl": "ttl"},
            ExpressionAttributeValues={
                ":one": 1,
                ":max": config.BINS_PER_IP_PER_HOUR,
                ":ttl": start + 2 * 3600,
            },
        )
    except ClientError as error:
        if _error_code(error) == "ConditionalCheckFailedException":
            return max(1, math.ceil(start + 3600 - now_s))
        raise
    return None


def _delete_children(table, partition: str, prefix: str, with_bodies: bool) -> int:
    """Delete every item of the bin with this sort-key prefix, in batches.

    For requests, each summary's body key is known from its ID, so bodies are
    never read to be deleted (04 AP-20). Returns how many items were found.
    """
    found = 0
    arguments = {
        "KeyConditionExpression": Key("PK").eq(partition) & Key("SK").begins_with(prefix),
        "ProjectionExpression": "SK",
        "ConsistentRead": True,
    }
    with table.batch_writer() as batch:
        while True:
            page = table.query(**arguments)
            for item in page["Items"]:
                found += 1
                batch.delete_item(Key={"PK": partition, "SK": item["SK"]})
                if with_bodies:
                    request_id = item["SK"].removeprefix("REQ#")
                    batch.delete_item(Key={"PK": partition, "SK": f"BODY#{request_id}"})
            if "LastEvaluatedKey" not in page:
                return found
            arguments["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def _count_down(table, partition: str, by: int) -> None:
    try:
        table.update_item(
            Key={"PK": partition, "SK": "META"},
            UpdateExpression="ADD requestCount :minus",
            ConditionExpression="attribute_exists(PK)",
            ExpressionAttributeValues={":minus": -by},
        )
    except ClientError as error:
        if _error_code(error) != "ConditionalCheckFailedException":
            raise


def _put(table, item: dict, condition: str, values: dict | None = None) -> dict:
    """One Put of a transaction. The resource's client converts plain Python values to
    DynamoDB types itself, so items are passed as they are (never pre-serialized)."""
    put = {"TableName": table.name, "Item": item, "ConditionExpression": condition}
    if values:
        put["ExpressionAttributeValues"] = values
    return {"Put": put}


def _encode_cursor(sort_key: str) -> str:
    return base64.urlsafe_b64encode(sort_key.encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> str:
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        sort_key = base64.urlsafe_b64decode(padded.encode()).decode()
    except binascii.Error, UnicodeDecodeError, ValueError:
        raise InvalidRequest("cursor is not valid") from None
    if not sort_key.startswith("REQ#") or not _ULID.match(sort_key[4:]):
        raise InvalidRequest("cursor is not valid")
    return sort_key


def _header(event: dict, name: str) -> str:
    return (event.get("headers") or {}).get(name, "")


def _bearer_token(event: dict) -> str:
    scheme, _, token = _header(event, "authorization").partition(" ")
    return token.strip() if scheme.lower() == "bearer" else ""


def _body(event: dict) -> str:
    raw = event.get("body") or ""
    return base64.b64decode(raw).decode() if event.get("isBase64Encoded") else raw


def _iso(epoch_s: int | Decimal) -> str:
    return datetime.fromtimestamp(int(epoch_s), UTC).isoformat()


def _error_code(error: Exception) -> str:
    if isinstance(error, ClientError):
        return error.response.get("Error", {}).get("Code", "ClientError")
    return type(error).__name__
