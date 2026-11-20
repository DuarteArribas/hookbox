"""Steps 4 and 5 of ADR-0005, retry labels, errors and safe logs (M3-6 to M3-9)."""

import json

import pytest
from botocore.exceptions import ClientError
from conftest import NOW_MS, make_bin, make_event
from hookbox import capture, config
from hookbox.log import log


def summaries(table, bin_id):
    return table.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues={":pk": f"BIN#{bin_id}", ":sk": "REQ#"},
    )["Items"]


def meta(table, bin_id):
    return table.get_item(Key={"PK": f"BIN#{bin_id}", "SK": "META"})["Item"]


def github_event(token, delivery, now_ms):
    headers = {"x-github-event": "push", "x-github-delivery": delivery}
    return make_event(token, headers=headers, now_ms=now_ms)


def test_github_redelivery_is_labelled_retry_of_the_original(table):
    bin_ = make_bin(table)
    capture.capture(github_event(bin_["token"], "d-1", NOW_MS), table, NOW_MS)
    capture.capture(github_event(bin_["token"], "d-1", NOW_MS + 5_000), table, NOW_MS + 5_000)
    first, second = sorted(summaries(table, bin_["binId"]), key=lambda item: item["SK"])
    assert first["title"] == "GitHub · push"
    assert "retryOf" not in first
    assert second["retryOf"] == first["SK"].removeprefix("REQ#")  # FR-34


def test_capture_restarts_the_idle_timer_and_counts(table):
    bin_ = make_bin(table, idle_offset_s=60)  # about to go idle
    capture.capture(make_event(bin_["token"]), table, NOW_MS)
    record = meta(table, bin_["binId"])
    assert record["requestCount"] == 1
    assert record["idleExpiresAt"] == NOW_MS // 1000 + config.GUEST_IDLE_TIMEOUT_S  # FR-4
    assert record["ttl"] == min(record["idleExpiresAt"], bin_["maxExpiresAt"])


def test_oldest_requests_are_evicted_over_the_cap(table, monkeypatch):
    monkeypatch.setattr(config, "GUEST_REQUEST_CAP", 2)
    bin_ = make_bin(table)
    for second in range(3):
        now = NOW_MS + second * 1_000
        capture.capture(make_event(bin_["token"], sub_path=f"n{second}", now_ms=now), table, now)
    kept = sorted(item["path"] for item in summaries(table, bin_["binId"]))
    assert kept == ["/n1", "/n2"]  # FR-5: the oldest one went
    assert meta(table, bin_["binId"])["requestCount"] == 2


def test_failure_after_storing_still_replies_200(table, monkeypatch, capsys):
    bin_ = make_bin(table)

    def failing_update(*args, **kwargs):
        raise ClientError({"Error": {"Code": "InternalServerError"}}, "UpdateItem")

    monkeypatch.setattr(capture, "update_bin", failing_update)
    reply = capture.capture(make_event(bin_["token"]), table, NOW_MS)
    assert reply["statusCode"] == 200  # 200 means stored (ADR-0005)
    assert len(summaries(table, bin_["binId"])) == 1
    assert '"bin_update_failed"' in capsys.readouterr().out


def test_unexpected_error_is_500_without_internals(table, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(capture, "find_bin", broken)
    reply = capture.handler(make_event("any"), None)
    assert reply["statusCode"] == 500
    assert json.loads(reply["body"])["type"] == "/problems/internal"
    assert "secret internal detail" not in reply["body"]


def test_logs_never_contain_captured_content_or_tokens(table, capsys):
    """NFR-9, TM-4: the most important test in this file."""
    bin_ = make_bin(table)
    event = make_event(
        bin_["token"],
        sub_path="path-secret",
        body='{"password": "body-secret"}',
        query="key=query-secret",
        headers={"authorization": "Bearer header-secret", "user-agent": "agent-secret"},
        cookies=["session=cookie-secret"],
    )
    capture.capture(event, table, NOW_MS)
    capture.capture(make_event("unknown-token-secret"), table, NOW_MS)
    output = capsys.readouterr().out
    for secret in (
        bin_["token"],
        "unknown-token-secret",
        "path-secret",
        "body-secret",
        "query-secret",
        "header-secret",
        "agent-secret",
        "cookie-secret",
        "203.0.113.7",
    ):
        assert secret not in output
    lines = [json.loads(line) for line in output.splitlines()]
    assert [line["status"] for line in lines] == [200, 404]


def test_the_logger_refuses_fields_outside_its_allow_list():
    with pytest.raises(ValueError):
        log("capture", headers={"authorization": "x"})
