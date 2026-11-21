import os

import boto3
import pytest
from hookbox import config, ids, store
from moto import mock_aws

NOW_MS = 1_795_000_000_000  # a fixed "now" so tests never depend on the clock


@pytest.fixture
def table(monkeypatch):
    """A fake DynamoDB table with the real key schema (infra/envs/dev/table.tf)."""
    monkeypatch.setenv("TABLE_NAME", "test-data")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with mock_aws():
        boto3.client("dynamodb").create_table(
            TableName=os.environ["TABLE_NAME"],
            BillingMode="PAY_PER_REQUEST",
            KeySchema=[
                {"AttributeName": "PK", "KeyType": "HASH"},
                {"AttributeName": "SK", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "PK", "AttributeType": "S"},
                {"AttributeName": "SK", "AttributeType": "S"},
                {"AttributeName": "deliveryKey", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "byDelivery",
                    "KeySchema": [{"AttributeName": "deliveryKey", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "KEYS_ONLY"},
                }
            ],
        )
        store.reset()
        yield store.table()
        store.reset()


def make_bin(table, now_ms=NOW_MS, idle_offset_s=None, max_offset_s=None) -> dict:
    """A bin and its token pointer, as M4's bin creation will write them."""
    now_s = now_ms // 1000
    bin_id = ids.new_token()
    token = ids.new_token()
    idle = now_s + (config.GUEST_IDLE_TIMEOUT_S if idle_offset_s is None else idle_offset_s)
    maximum = now_s + (config.GUEST_MAX_LIFETIME_S if max_offset_s is None else max_offset_s)
    table.put_item(
        Item={
            "PK": f"BIN#{bin_id}",
            "SK": "META",
            "captureToken": token,
            "idleExpiresAt": idle,
            "maxExpiresAt": maximum,
            "requestCount": 0,
            "ttl": min(idle, maximum),
        }
    )
    table.put_item(Item={"PK": f"TOKEN#{token}", "SK": "TOKEN", "binId": bin_id, "ttl": maximum})
    return {"binId": bin_id, "token": token, "maxExpiresAt": maximum}


def make_event(
    token,
    method="POST",
    sub_path=None,
    body="",
    base64_body=False,
    headers=None,
    cookies=None,
    query="",
    now_ms=NOW_MS,
) -> dict:
    """An HTTP API (payload format 2.0) event, as API Gateway sends it."""
    # The deployed route is ANY /h/{proxy+} (infra/envs/dev/http_api.tf).
    path_parameters = {"proxy": f"{token}/{sub_path}" if sub_path else token}
    event = {
        "version": "2.0",
        "rawPath": f"/h/{token}" + (f"/{sub_path}" if sub_path else ""),
        "rawQueryString": query,
        "headers": headers or {"content-type": "application/json", "user-agent": "curl/8.7.1"},
        "pathParameters": path_parameters,
        "requestContext": {
            "http": {"method": method, "sourceIp": "203.0.113.7", "protocol": "HTTP/1.1"},
            "timeEpoch": now_ms,
        },
        "body": body,
        "isBase64Encoded": base64_body,
    }
    if cookies:
        event["cookies"] = cookies
    return event
