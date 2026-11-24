"""λ push: the WebSocket API's $connect handler (ADR-0006).

API Gateway calls it when a page opens a connection with `?ticket=...`.
Replying 200 lets the connection open; anything else refuses it before it opens.

1. use up the ticket (AP-24): refused if unknown, already used or expired
2. store the connection for the ticket's bin (AP-25), so capture can find it
3. reply 200

The WebSocket API keeps no access logs, so every attempt is logged here,
accepted or refused, with the reason. Never the ticket (TM-4).
"""

import time

from botocore.exceptions import BotoCoreError, ClientError

from hookbox import config, store
from hookbox.log import log

_MAX_TICKET_CHARS = 64  # tickets are 22 characters; anything longer isn't one


def handler(event, context):
    now_ms = int(time.time() * 1000)
    aws_request_id = getattr(context, "aws_request_id", None)
    try:
        return connect(event, store.table(), now_ms)
    except (ClientError, BotoCoreError) as error:
        log("connect", status=503, error=_error_code(error), awsRequestId=aws_request_id)
        return {"statusCode": 503}
    except Exception as error:
        log("connect", status=500, error=type(error).__name__, awsRequestId=aws_request_id)
        return {"statusCode": 500}


def connect(event: dict, table, now_ms: int) -> dict:
    connection_id = event["requestContext"]["connectionId"]
    ticket = (event.get("queryStringParameters") or {}).get("ticket", "")
    if not ticket or len(ticket) > _MAX_TICKET_CHARS:
        return _refuse("missing-ticket", connection_id)

    item = consume_ticket(table, ticket)
    if item is None:
        return _refuse("unknown-ticket", connection_id)  # never issued, or already used
    bin_id = item["binId"]
    if now_ms // 1000 >= int(item["expiresAt"]):
        # TTL deletes late, so the expiry is checked here (04 AP-24).
        return _refuse("expired-ticket", connection_id, bin_id)

    store_connection(table, bin_id, connection_id, now_ms)
    log("connect", status=200, binId=bin_id, connectionId=connection_id)
    return {"statusCode": 200}


def consume_ticket(table, ticket: str) -> dict | None:
    """AP-24: delete the ticket only if it exists, returning what it held.

    One atomic step, so two attempts with the same ticket can't both succeed.
    """
    try:
        reply = table.delete_item(
            Key={"PK": f"TICKET#{ticket}", "SK": "TICKET"},
            ConditionExpression="attribute_exists(PK)",
            ReturnValues="ALL_OLD",
        )
    except ClientError as error:
        if _error_code(error) == "ConditionalCheckFailedException":
            return None
        raise
    return reply["Attributes"]


def store_connection(table, bin_id: str, connection_id: str, now_ms: int) -> None:
    """AP-25: the connection in the bin's partition, until API Gateway's own limit.

    The sort key starts with the connect time, so capture reads the newest
    connections first and only as many as it pushes to (AP-8).
    Disconnects aren't handled (04): the record goes when a push to it fails
    (AP-9) or its TTL passes, and reads skip it after expiresAt.
    """
    connected_s = now_ms // 1000
    expires = connected_s + config.CONNECTION_MAX_S
    table.put_item(
        Item={
            "PK": f"BIN#{bin_id}",
            "SK": f"CONN#{now_ms:013d}#{connection_id}",
            "connectionId": connection_id,
            "connectedAt": connected_s,
            "expiresAt": expires,
            "ttl": expires,
        }
    )


def _refuse(reason: str, connection_id: str, bin_id: str | None = None) -> dict:
    log("connect", status=403, error=reason, binId=bin_id, connectionId=connection_id)
    return {"statusCode": 403}


def _error_code(error: Exception) -> str:
    """The AWS error code only: messages can quote request data."""
    if isinstance(error, ClientError):
        return error.response.get("Error", {}).get("Code", "ClientError")
    return type(error).__name__
