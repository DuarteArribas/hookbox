import json

from hookbox.senders import detect


def test_github_title_and_delivery_id():
    result = detect(
        "POST", "/", {"x-github-event": "push", "x-github-delivery": "d-1"}, b"{}", False
    )
    assert (result.sender, result.title, result.delivery_id) == ("github", "GitHub · push", "d-1")


def test_stripe_title_and_event_id_from_the_body():
    body = json.dumps({"id": "evt_1", "type": "invoice.paid"}).encode()
    result = detect("POST", "/", {"stripe-signature": "t=1,v1=x"}, body, False)
    assert (result.sender, result.title, result.delivery_id) == (
        "stripe",
        "Stripe · invoice.paid",
        "evt_1",
    )


def test_stripe_truncated_body_gets_no_delivery_id():
    body = json.dumps({"id": "evt_1", "type": "invoice.paid"}).encode()
    result = detect("POST", "/", {"stripe-signature": "x"}, body, True)
    assert (result.title, result.delivery_id) == ("Stripe", None)


def test_slack_curl_and_unknown_senders():
    assert detect("POST", "/", {"x-slack-signature": "v0=x"}, b"", False).title == "Slack"
    assert detect("GET", "/", {"user-agent": "curl/8.7.1"}, b"", False).sender == "curl"
    other = detect("PUT", "/orders/1", {"user-agent": "python"}, b"", False)
    assert (other.sender, other.title) == (None, "PUT /orders/1")


def test_long_titles_are_cut_to_128_characters():
    result = detect("POST", "/", {"x-github-event": "e" * 300}, b"", False)
    assert len(result.title) == 128
