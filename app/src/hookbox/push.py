"""λ push: the WebSocket API's $connect handler (ADR-0006).

API Gateway calls it when a page opens a connection. Replying 200 lets the
connection open; anything else refuses it before it opens.

For now it refuses every connection (fail closed). M6-2 adds the ticket check:
consume the ticket (AP-24), then store the connection (AP-25).
"""


def handler(event, context):
    return {"statusCode": 403}
