"""The page API (M4-1 to M4-7). Every reply is also checked against openapi.yaml."""

import base64
import json
import uuid

import pytest
from conftest import NOW_MS, make_event
from contract import assert_response
from hookbox import api, capture, config

DOMAIN = "abc123.execute-api.us-east-1.amazonaws.com"


def call(
    table,
    route,
    bin_id=None,
    token=None,
    request_id=None,
    query=None,
    body=None,
    headers=None,
    ip="198.51.100.4",
    now_ms=NOW_MS,
    path=None,
    method=None,
):
    """Calls the api function as API Gateway would, and checks the reply's contract."""
    all_headers = dict(headers or {})
    if token:
        all_headers["authorization"] = f"Bearer {token}"
    params = {}
    if bin_id:
        params["binId"] = bin_id
    if request_id:
        params["requestId"] = request_id
    event = {
        "version": "2.0",
        "routeKey": route,
        "headers": all_headers,
        "pathParameters": params or None,
        "queryStringParameters": query,
        "requestContext": {"domainName": DOMAIN, "http": {"sourceIp": ip}},
        "body": json.dumps(body) if body is not None else None,
        "isBase64Encoded": False,
    }
    try:
        reply = api.route_request(event, table, now_ms)
    except api.InvalidRequest as error:  # what handler() turns into a 400
        from hookbox.problems import problem

        reply = problem("invalid-request", detail=str(error))
    method_name, _, path_pattern = route.partition(" ")
    assert_response(reply, path or path_pattern, (method or method_name).lower())
    return reply


def body_of(reply):
    return json.loads(reply["body"])


def new_bin(table, key=None, **kwargs):
    reply = call(
        table, "POST /bins", headers={"idempotency-key": key or str(uuid.uuid4())}, **kwargs
    )
    assert reply["statusCode"] == 201
    return body_of(reply)


def capture_into(table, created, n=1, start_ms=NOW_MS, sub_path="hook"):
    token = created["captureUrl"].rsplit("/", 1)[1]
    for i in range(n):
        now = start_ms + i * 1000
        reply = capture.capture(
            make_event(token, sub_path=f"{sub_path}{i}", now_ms=now), table, now
        )
        assert reply["statusCode"] == 200


# --- M4-1: creating a bin ---


def test_create_bin_returns_capture_url_and_view_token(table):
    created = new_bin(table)
    assert created["captureUrl"].startswith(f"https://{DOMAIN}/h/")
    assert created["requestCount"] == 0
    stored = table.get_item(Key={"PK": f"BIN#{created['binId']}", "SK": "META"})["Item"]
    assert created["viewToken"] not in json.dumps(stored, default=str)  # only its hash is kept


def test_retry_with_the_same_key_returns_the_same_bin(table):
    key = str(uuid.uuid4())
    first = new_bin(table, key=key)
    second = new_bin(table, key=key)
    assert second == first  # same bin, same view token: no second bin (FR-1)


def test_missing_idempotency_key_is_400(table):
    reply = call(table, "POST /bins")
    assert reply["statusCode"] == 400


def test_eleventh_bin_from_one_ip_in_an_hour_is_429(table):
    for _ in range(config.BINS_PER_IP_PER_HOUR):
        new_bin(table)
    reply = call(table, "POST /bins", headers={"idempotency-key": str(uuid.uuid4())})
    assert reply["statusCode"] == 429
    assert int(reply["headers"]["retry-after"]) > 0


# --- M4-2: the view-token check and opening a bin ---


def test_get_bin_restarts_the_idle_timer(table):
    created = new_bin(table)
    later = NOW_MS + 3_600_000
    reply = call(table, "GET /bins/{binId}", created["binId"], created["viewToken"], now_ms=later)
    assert reply["statusCode"] == 200
    assert body_of(reply)["idleExpiresAt"] > created["idleExpiresAt"]  # FR-4


@pytest.mark.parametrize("case", ["no token", "wrong token", "unknown bin", "expired"])
def test_every_failure_is_the_same_404(table, case):
    created = new_bin(table)
    bin_id, token, now = created["binId"], created["viewToken"], NOW_MS
    if case == "no token":
        token = None
    elif case == "wrong token":
        token = "x" * 22
    elif case == "unknown bin":
        bin_id = "nope"
    else:
        now = NOW_MS + (config.GUEST_IDLE_TIMEOUT_S + 1) * 1000
    reply = call(table, "GET /bins/{binId}", bin_id, token, now_ms=now)
    assert reply["statusCode"] == 404
    assert body_of(reply) == {"type": "/problems/not-found", "title": "Not found", "status": 404}


# --- M4-3: listing and getting requests ---


def test_list_newest_and_oldest_first_with_a_cursor(table):
    created = new_bin(table)
    capture_into(table, created, n=3)
    args = ("GET /bins/{binId}/requests", created["binId"], created["viewToken"])

    newest = body_of(call(table, *args))["items"]
    assert [item["path"] for item in newest] == ["/hook2", "/hook1", "/hook0"]

    first = body_of(call(table, *args, query={"order": "oldest", "limit": "2"}))
    assert [item["path"] for item in first["items"]] == ["/hook0", "/hook1"]
    rest = body_of(call(table, *args, query={"order": "oldest", "cursor": first["nextCursor"]}))
    assert [item["path"] for item in rest["items"]] == ["/hook2"]
    assert rest["nextCursor"] is None


@pytest.mark.parametrize(
    "query", [{"limit": "0"}, {"limit": "101"}, {"order": "random"}, {"cursor": "not-a-cursor"}]
)
def test_invalid_list_parameters_are_400(table, query):
    created = new_bin(table)
    reply = call(
        table, "GET /bins/{binId}/requests", created["binId"], created["viewToken"], query=query
    )
    assert reply["statusCode"] == 400


def test_get_one_request_in_full(table):
    created = new_bin(table)
    capture_into(table, created)
    [summary] = body_of(
        call(table, "GET /bins/{binId}/requests", created["binId"], created["viewToken"])
    )["items"]
    reply = call(
        table,
        "GET /bins/{binId}/requests/{requestId}",
        created["binId"],
        created["viewToken"],
        summary["requestId"],
    )
    full = body_of(reply)
    assert full["requestId"] == summary["requestId"]
    assert ["content-type", "application/json"] in full["headers"]
    assert base64.b64decode(full["body"]) == b""


# --- M4-4: rename and delete ---


def test_rename_a_request(table):
    created = new_bin(table)
    capture_into(table, created)
    args = ("GET /bins/{binId}/requests", created["binId"], created["viewToken"])
    [summary] = body_of(call(table, *args))["items"]
    route = "PATCH /bins/{binId}/requests/{requestId}"
    reply = call(
        table,
        route,
        created["binId"],
        created["viewToken"],
        summary["requestId"],
        body={"title": "<b>my deploy</b>"},
    )
    assert body_of(reply)["title"] == "<b>my deploy</b>"  # stored as text; the page escapes it
    too_long = call(
        table,
        route,
        created["binId"],
        created["viewToken"],
        summary["requestId"],
        body={"title": "x" * 129},
    )
    assert too_long["statusCode"] == 400
    extra = call(
        table,
        route,
        created["binId"],
        created["viewToken"],
        summary["requestId"],
        body={"title": "ok", "admin": True},
    )
    assert extra["statusCode"] == 400


def test_delete_one_then_all_requests(table):
    created = new_bin(table)
    capture_into(table, created, n=3)
    bin_id, token = created["binId"], created["viewToken"]
    items = body_of(call(table, "GET /bins/{binId}/requests", bin_id, token))["items"]

    reply = call(
        table, "DELETE /bins/{binId}/requests/{requestId}", bin_id, token, items[0]["requestId"]
    )
    assert reply["statusCode"] == 204
    assert body_of(call(table, "GET /bins/{binId}", bin_id, token))["requestCount"] == 2
    again = call(
        table, "DELETE /bins/{binId}/requests/{requestId}", bin_id, token, items[0]["requestId"]
    )
    assert again["statusCode"] == 404

    assert call(table, "DELETE /bins/{binId}/requests", bin_id, token)["statusCode"] == 204
    assert body_of(call(table, "GET /bins/{binId}/requests", bin_id, token))["items"] == []
    assert body_of(call(table, "GET /bins/{binId}", bin_id, token))["requestCount"] == 0
    bodies = table.scan()["Items"]
    assert not [item for item in bodies if item["SK"].startswith("BODY#")]  # no leftovers


def test_deleting_the_bin_makes_its_capture_url_404(table):
    created = new_bin(table)
    capture_into(table, created)
    token = created["captureUrl"].rsplit("/", 1)[1]
    assert (
        call(table, "DELETE /bins/{binId}", created["binId"], created["viewToken"])["statusCode"]
        == 204
    )
    assert capture.capture(make_event(token), table, NOW_MS)["statusCode"] == 404  # FR-3
    gone = call(table, "GET /bins/{binId}", created["binId"], created["viewToken"])
    assert gone["statusCode"] == 404


# --- M4-5: push tickets ---


def test_ticket_is_unavailable_until_the_websocket_api_exists(table, monkeypatch):
    created = new_bin(table)
    monkeypatch.delenv("WEBSOCKET_URL", raising=False)
    reply = call(
        table,
        "POST /bins/{binId}/tickets",
        created["binId"],
        created["viewToken"],
        path="/bins/{binId}/tickets",
    )
    assert reply["statusCode"] == 503


def test_ticket_is_short_lived_and_points_at_the_websocket(table, monkeypatch):
    monkeypatch.setenv("WEBSOCKET_URL", "wss://ws.example")
    created = new_bin(table)
    reply = call(table, "POST /bins/{binId}/tickets", created["binId"], created["viewToken"])
    ticket = body_of(reply)
    assert reply["statusCode"] == 201
    assert ticket["url"] == f"wss://ws.example?ticket={ticket['ticket']}"
    stored = table.get_item(Key={"PK": f"TICKET#{ticket['ticket']}", "SK": "TICKET"})["Item"]
    assert stored["binId"] == created["binId"]
    assert int(stored["expiresAt"]) == NOW_MS // 1000 + config.TICKET_LIFETIME_S


# --- M4-6: one bin's token never opens another bin (TM-6) ---

ROUTES = [
    ("GET /bins/{binId}", None),
    ("DELETE /bins/{binId}", None),
    ("GET /bins/{binId}/requests", None),
    ("DELETE /bins/{binId}/requests", None),
    ("GET /bins/{binId}/requests/{requestId}", "request"),
    ("PATCH /bins/{binId}/requests/{requestId}", "request"),
    ("DELETE /bins/{binId}/requests/{requestId}", "request"),
    ("POST /bins/{binId}/tickets", None),
]


@pytest.mark.parametrize(("route", "needs_request"), ROUTES)
def test_another_bins_token_gets_404_on_every_route(table, monkeypatch, route, needs_request):
    monkeypatch.setenv("WEBSOCKET_URL", "wss://ws.example")
    victim = new_bin(table)
    attacker = new_bin(table)
    capture_into(table, victim)
    [request] = body_of(
        call(table, "GET /bins/{binId}/requests", victim["binId"], victim["viewToken"])
    )["items"]
    reply = call(
        table,
        route,
        victim["binId"],
        attacker["viewToken"],
        request["requestId"] if needs_request else None,
        body={"title": "pwned"} if route.startswith("PATCH") else None,
    )
    assert reply["statusCode"] == 404
    # ...and the victim's bin is untouched.
    still = body_of(call(table, "GET /bins/{binId}/requests", victim["binId"], victim["viewToken"]))
    assert [item["title"] for item in still["items"]] == [request["title"]]


def test_a_cursor_from_another_bin_reads_only_the_callers_bin(table):
    victim = new_bin(table)
    attacker = new_bin(table)
    capture_into(table, victim, n=2, sub_path="victim")
    capture_into(table, attacker, n=1, sub_path="attacker")
    page = body_of(
        call(
            table,
            "GET /bins/{binId}/requests",
            victim["binId"],
            victim["viewToken"],
            query={"limit": "1"},
        )
    )
    stolen = call(
        table,
        "GET /bins/{binId}/requests",
        attacker["binId"],
        attacker["viewToken"],
        query={"cursor": page["nextCursor"]},
    )
    paths = [item["path"] for item in body_of(stolen)["items"]]
    assert all(path.startswith("/attacker") for path in paths)
