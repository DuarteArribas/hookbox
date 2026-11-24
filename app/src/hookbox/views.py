"""Shapes shared by the HTTP API and the push message (docs/api/openapi.yaml)."""


def request_summary(item: dict) -> dict:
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
