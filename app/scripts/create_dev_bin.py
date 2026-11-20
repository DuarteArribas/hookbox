"""Dev only: create a bin directly in the table, until the page API exists (M4).

Usage, after `aws login`:  uv run python scripts/create_dev_bin.py hookbox-dev-data
"""

import sys
import time

import boto3

sys.path.insert(0, "src")
from hookbox import config, ids


def main(table_name: str) -> None:
    table = boto3.resource("dynamodb", region_name="us-east-1").Table(table_name)
    now = int(time.time())
    bin_id = ids.new_token()
    capture_token = ids.new_token()
    view_token = ids.new_token()
    idle = now + config.GUEST_IDLE_TIMEOUT_S
    maximum = now + config.GUEST_MAX_LIFETIME_S

    table.put_item(
        Item={
            "PK": f"BIN#{bin_id}",
            "SK": "META",
            "viewTokenHash": ids.hash_token(view_token),
            "captureToken": capture_token,
            "createdAt": now,
            "lastActivityAt": now,
            "idleExpiresAt": idle,
            "maxExpiresAt": maximum,
            "requestCount": 0,
            "ttl": min(idle, maximum),
        }
    )
    table.put_item(
        Item={"PK": f"TOKEN#{capture_token}", "SK": "TOKEN", "binId": bin_id, "ttl": maximum}
    )
    print(f"bin id:        {bin_id}")
    print(f"capture token: {capture_token}")
    print(f"view token:    {view_token}")


if __name__ == "__main__":
    main(sys.argv[1])
