"""Problem Details responses (RFC 9457), as in 04 error responses."""

import json

_TITLES = {
    "not-found": "Not found",
    "invalid-request": "Invalid request",
    "rate-limited": "Too many requests",
    "unavailable": "Temporarily unavailable",
    "internal": "Internal error",
}
_STATUS = {
    "not-found": 404,
    "invalid-request": 400,
    "rate-limited": 429,
    "unavailable": 503,
    "internal": 500,
}


def problem(kind: str, detail: str | None = None, headers: dict | None = None) -> dict:
    body = {"type": f"/problems/{kind}", "title": _TITLES[kind], "status": _STATUS[kind]}
    if detail:
        body["detail"] = detail
    return {
        "statusCode": _STATUS[kind],
        "headers": {"content-type": "application/problem+json", **(headers or {})},
        "body": json.dumps(body),
    }


def ok(payload: dict, status: int = 200) -> dict:
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json"},
        "body": json.dumps(payload),
    }


def no_content() -> dict:
    return {"statusCode": 204, "headers": {}, "body": ""}
