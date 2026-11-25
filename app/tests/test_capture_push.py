"""M6-3: capture pushes each new request to the bin's open pages (step 6)."""

import json

from botocore.exceptions import ClientError, ConnectTimeoutError
from conftest import NOW_MS, make_bin, make_event
from contract import assert_schema
from hookbox import capture, config, push


class FakeConnections:
    """The management API: records sends; some connections are gone or slow."""

    def __init__(self, gone=(), slow=(), refused=()):
        self.gone, self.slow, self.refused = set(gone), set(slow), set(refused)
        self.sent = {}
        self.tries = {}

    def post_to_connection(self, ConnectionId, Data):
        self.tries[ConnectionId] = self.tries.get(ConnectionId, 0) + 1
        if ConnectionId in self.gone:
            raise ClientError({"Error": {"Code": "GoneException"}}, "PostToConnection")
        if ConnectionId in self.slow:  # times out every time
            raise ConnectTimeoutError(endpoint_url="https://ws.example")
        if ConnectionId in self.refused:  # the stage's throttle said no (M6-5)
            raise ClientError({"Error": {"Code": "TooManyRequestsException"}}, "PostToConnection")
        self.sent[ConnectionId] = json.loads(Data)


def connect(table, bin_id, connection_id, at_ms=NOW_MS):
    push.store_connection(table, bin_id, connection_id, at_ms)


def connections(table, bin_id):
    items = table.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :conn)",
        ExpressionAttributeValues={":pk": f"BIN#{bin_id}", ":conn": "CONN#"},
    )["Items"]
    return {item["connectionId"] for item in items}


def test_a_capture_reaches_every_open_page_as_a_request_summary(table):
    bin_ = make_bin(table)
    connect(table, bin_["binId"], "tab1=", NOW_MS - 2000)
    connect(table, bin_["binId"], "tab2=", NOW_MS - 1000)
    client = FakeConnections()

    reply = capture.capture(make_event(bin_["token"], body='{"a": 1}'), table, NOW_MS, client)

    assert reply["statusCode"] == 200
    assert set(client.sent) == {"tab1=", "tab2="}
    message = client.sent["tab1="]
    assert message["type"] == "request.captured"
    assert_schema(message["request"], "RequestSummary")  # the same shape the list returns
    assert message["request"]["bodySize"] == len('{"a": 1}')


def test_only_the_newest_connections_are_pushed_to(table):
    bin_ = make_bin(table)
    for n in range(config.PUSH_MAX_CONNECTIONS + 5):
        connect(table, bin_["binId"], f"c{n:02d}=", NOW_MS - 100_000 + n * 1000)
    client = FakeConnections()

    capture.capture(make_event(bin_["token"]), table, NOW_MS, client)

    newest = {f"c{n:02d}=" for n in range(5, config.PUSH_MAX_CONNECTIONS + 5)}
    assert set(client.sent) == newest  # a fixed cost per capture, however many connect


def test_a_gone_connection_is_deleted_and_the_others_kept(table):
    bin_ = make_bin(table)
    connect(table, bin_["binId"], "closed=", NOW_MS - 2000)
    connect(table, bin_["binId"], "open=", NOW_MS - 1000)

    capture.capture(make_event(bin_["token"]), table, NOW_MS, FakeConnections(gone={"closed="}))

    assert connections(table, bin_["binId"]) == {"open="}


def test_expired_connections_are_skipped(table):
    bin_ = make_bin(table)
    two_hours_ago = NOW_MS - config.CONNECTION_MAX_S * 1000
    connect(table, bin_["binId"], "old=", two_hours_ago)
    client = FakeConnections()

    capture.capture(make_event(bin_["token"]), table, NOW_MS, client)

    assert client.sent == {}


def test_a_failed_push_never_fails_the_capture(table, capsys):
    bin_ = make_bin(table)
    connect(table, bin_["binId"], "slow=", NOW_MS - 1000)
    connect(table, bin_["binId"], "fine=", NOW_MS - 500)
    client = FakeConnections(slow={"slow="})

    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS, client)

    assert reply["statusCode"] == 200
    assert set(client.sent) == {"fine="}
    assert connections(table, bin_["binId"]) == {"slow=", "fine="}  # slow isn't gone
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    failed = [line for line in lines if line["event"] == "push_failed"]
    assert [(f["connectionId"], f["error"]) for f in failed] == [("slow=", "ConnectTimeoutError")]
    assert (lines[-1]["event"], lines[-1]["status"], lines[-1]["pushed"]) == ("capture", 200, 1)


def test_a_refused_send_is_logged_with_its_reason(table, capsys):
    bin_ = make_bin(table)
    connect(table, bin_["binId"], "busy=", NOW_MS - 1000)
    client = FakeConnections(refused={"busy="})

    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS, client)

    assert reply["statusCode"] == 200
    assert client.tries["busy="] == 1  # one try: the page catches up at its next re-list
    first = json.loads(capsys.readouterr().out.splitlines()[0])
    assert (first["event"], first["error"]) == ("push_failed", "TooManyRequestsException")


def test_an_unexpected_push_error_still_replies_200(table, capsys):
    class Broken:
        def post_to_connection(self, **kwargs):
            raise RuntimeError("boom")

    bin_ = make_bin(table)
    connect(table, bin_["binId"], "tab=", NOW_MS - 1000)

    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS, Broken())

    assert reply["statusCode"] == 200
    events = [json.loads(line)["event"] for line in capsys.readouterr().out.splitlines()]
    assert events == ["push_failed", "capture"]


def test_no_push_before_the_websocket_api_exists(table, monkeypatch):
    monkeypatch.delenv("WEBSOCKET_ENDPOINT", raising=False)
    monkeypatch.setattr(capture, "_client", None)
    assert capture._connections_client() is None
