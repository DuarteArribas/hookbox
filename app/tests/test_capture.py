import base64
import json
import time
from datetime import UTC, datetime

from botocore.exceptions import ClientError
from conftest import NOW_MS, make_bin, make_event
from hookbox import capture, config, store


def items(table, bin_id, prefix):
    response = table.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues={":pk": f"BIN#{bin_id}", ":sk": prefix},
    )
    return response["Items"]


def test_unknown_token_is_404_and_stores_nothing(table):
    reply = capture.capture(make_event("no-such-token"), table, NOW_MS)
    assert reply["statusCode"] == 404
    assert json.loads(reply["body"])["type"] == "/problems/not-found"


def test_idle_expired_bin_is_404(table):
    bin_ = make_bin(table, idle_offset_s=-1)  # idle deadline already passed
    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS)
    assert reply["statusCode"] == 404
    assert items(table, bin_["binId"], "REQ#") == []


def test_max_lifetime_expired_bin_is_404(table):
    bin_ = make_bin(table, max_offset_s=-1)  # protects the absolute timeout (FR-4)
    assert capture.capture(make_event(bin_["token"]), table, NOW_MS)["statusCode"] == 404


def test_stores_summary_and_detail(table):
    bin_ = make_bin(table)
    event = make_event(
        bin_["token"],
        sub_path="github/push",
        body='{"a": 1}',
        query="x=1&x=2",
        headers={"content-type": "application/json", "x-github-event": "push"},
        cookies=["a=1", "b=2"],
    )
    reply = capture.capture(event, table, NOW_MS)

    assert reply["statusCode"] == 200
    assert json.loads(reply["body"]) == {"ok": True}
    [summary] = items(table, bin_["binId"], "REQ#")
    [detail] = items(table, bin_["binId"], "BODY#")
    assert summary["SK"][4:] == detail["SK"][5:]  # same request ID
    assert summary["method"] == "POST"
    assert summary["path"] == "/github/push"  # below the capture URL: no token
    assert bin_["token"] not in json.dumps(summary, default=str)
    assert summary["contentType"] == "application/json"
    assert summary["bodySize"] == 8
    assert summary["truncated"] is False
    assert summary["ttl"] == bin_["maxExpiresAt"]
    assert detail["query"] == "x=1&x=2"  # exactly as sent (FR-6)
    assert bytes(detail["body"].value) == b'{"a": 1}'
    assert ["cookie", "a=1; b=2"] in detail["headers"]


def test_binary_body_is_stored_as_received(table):
    bin_ = make_bin(table)
    raw = bytes(range(256))
    event = make_event(bin_["token"], body=base64.b64encode(raw).decode(), base64_body=True)
    capture.capture(event, table, NOW_MS)
    [detail] = items(table, bin_["binId"], "BODY#")
    assert bytes(detail["body"].value) == raw


def test_large_body_is_truncated_and_still_accepted(table):
    bin_ = make_bin(table)
    body = "x" * (config.MAX_BODY_BYTES + 10)
    reply = capture.capture(make_event(bin_["token"], body=body), table, NOW_MS)
    assert reply["statusCode"] == 200  # FR-7: the sender still gets 200
    [summary] = items(table, bin_["binId"], "REQ#")
    [detail] = items(table, bin_["binId"], "BODY#")
    assert summary["truncated"] is True
    assert summary["bodySize"] == config.MAX_BODY_BYTES + 10
    assert len(bytes(detail["body"].value)) == config.MAX_BODY_BYTES


def test_burst_over_50_in_one_second_is_429(table):
    bin_ = make_bin(table)
    for _ in range(50):
        assert capture.capture(make_event(bin_["token"]), table, NOW_MS)["statusCode"] == 200
    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS)
    assert reply["statusCode"] == 429
    assert reply["headers"]["retry-after"] == "1"
    assert len(items(table, bin_["binId"], "REQ#")) == 50  # FR-8: nothing stored


def test_daily_cap_retry_after_is_until_midnight_utc(table):
    bin_ = make_bin(table)
    day_start = NOW_MS // 1000 // 86_400 * 86_400
    day = datetime.fromtimestamp(day_start, UTC).strftime("%Y%m%d")
    table.put_item(
        Item={
            "PK": f"COUNTER#BIN#{bin_['binId']}#D#{day}",
            "SK": "COUNTER",
            "count": 1_000,
        }
    )
    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS)
    assert reply["statusCode"] == 429
    assert int(reply["headers"]["retry-after"]) == day_start + 86_400 - NOW_MS // 1000


def test_storage_failure_is_503(table, monkeypatch):
    bin_ = make_bin(table, now_ms=int(time.time() * 1000))  # handler() uses the real clock

    def failing_put(**kwargs):
        raise ClientError({"Error": {"Code": "InternalServerError"}}, "PutItem")

    monkeypatch.setattr(store.table(), "put_item", failing_put)
    reply = capture.handler(make_event(bin_["token"]), None)
    assert reply["statusCode"] == 503  # never 404: the sender must retry
    assert json.loads(reply["body"])["type"] == "/problems/unavailable"


def test_retried_write_of_the_same_request_counts_as_success(table):
    bin_ = make_bin(table)
    item = {"PK": f"BIN#{bin_['binId']}", "SK": "BODY#X", "ttl": 1}
    capture._put_new(table, item)
    capture._put_new(table, item)  # must not raise
