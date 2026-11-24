import json

import pytest
from botocore.exceptions import ClientError
from conftest import NOW_MS, make_bin
from hookbox import api, config, push, store

CONNECTION = "AbCdEfGhIjKlMnO="


def connect_event(ticket=None, connection_id=CONNECTION):
    """A $connect event (Lambda proxy, payload 1.0), as the WebSocket API sends it."""
    return {
        "queryStringParameters": None if ticket is None else {"ticket": ticket},
        "requestContext": {
            "routeKey": "$connect",
            "eventType": "CONNECT",
            "connectionId": connection_id,
        },
    }


@pytest.fixture
def ticket(table, monkeypatch):
    """A ticket issued by the real ticket route (AP-23) for a new bin."""
    monkeypatch.setenv("WEBSOCKET_URL", "wss://ws.example/live")
    bin_ = make_bin(table)
    reply = api.create_ticket(table, {"binId": bin_["binId"]}, NOW_MS)
    return {"ticket": json.loads(reply["body"])["ticket"], "binId": bin_["binId"]}


def connection_item(table, bin_id, connection_id=CONNECTION):
    key = {"PK": f"BIN#{bin_id}", "SK": f"CONN#{NOW_MS:013d}#{connection_id}"}
    return table.get_item(Key=key).get("Item")


def test_a_valid_ticket_opens_the_connection_and_is_used_up(table, ticket):
    reply = push.connect(connect_event(ticket["ticket"]), table, NOW_MS)
    assert reply == {"statusCode": 200}

    stored = connection_item(table, ticket["binId"])
    assert stored["connectionId"] == CONNECTION
    assert int(stored["connectedAt"]) == NOW_MS // 1000
    assert int(stored["expiresAt"]) == NOW_MS // 1000 + config.CONNECTION_MAX_S
    assert int(stored["ttl"]) == int(stored["expiresAt"])
    ticket_key = {"PK": f"TICKET#{ticket['ticket']}", "SK": "TICKET"}
    assert "Item" not in table.get_item(Key=ticket_key)


def test_a_ticket_works_only_once(table, ticket):
    assert push.connect(connect_event(ticket["ticket"]), table, NOW_MS)["statusCode"] == 200
    again = push.connect(connect_event(ticket["ticket"], "Other="), table, NOW_MS)
    assert again == {"statusCode": 403}
    assert connection_item(table, ticket["binId"], "Other=") is None


def test_an_expired_ticket_is_refused_even_before_ttl_removes_it(table, ticket):
    later = NOW_MS + config.TICKET_LIFETIME_S * 1000
    assert push.connect(connect_event(ticket["ticket"]), table, later) == {"statusCode": 403}
    assert connection_item(table, ticket["binId"]) is None


@pytest.mark.parametrize("value", [None, "", "never-issued", "x" * 65])
def test_a_missing_unknown_or_oversized_ticket_is_refused(table, value):
    assert push.connect(connect_event(value), table, NOW_MS) == {"statusCode": 403}


def test_every_attempt_is_logged_without_the_ticket(table, ticket, capsys):
    push.connect(connect_event(ticket["ticket"]), table, NOW_MS)
    push.connect(connect_event(ticket["ticket"], "Other="), table, NOW_MS)
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    events = [line for line in lines if line["event"] == "connect"]
    assert [(e["status"], e.get("error")) for e in events] == [
        (200, None),
        (403, "unknown-ticket"),
    ]
    assert events[0]["binId"] == ticket["binId"]
    assert all(ticket["ticket"] not in json.dumps(line) for line in lines)


def test_storage_failure_refuses_with_503(table, monkeypatch):
    class BrokenTable:
        def delete_item(self, **kwargs):
            raise ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}}, "x")

    monkeypatch.setattr(store, "table", lambda: BrokenTable())
    assert push.handler(connect_event("some-ticket"), None) == {"statusCode": 503}
