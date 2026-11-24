"""λ fuse: shuts every public route when a spend alarm fires (ADR-0017).

Triggered through the alarm topic (SNS). Sets the throttle of every route of
every stage of every Hookbox API (HTTP and WebSocket) to zero, so API Gateway
refuses calls before any code runs. Reset: redeploy with Terraform, which
restores the configured throttles.
"""

import json
import os

import boto3

from hookbox.log import log

_ZERO = {"ThrottlingBurstLimit": 0, "ThrottlingRateLimit": 0}


def handler(event, context):
    # The alarm topic is shared with every alarm (ADR-0013), so only the fuse
    # alarms going INTO alarm may trip it.
    fuse_alarms = set(os.environ["FUSE_ALARMS"].split(","))
    if not any(_is_fuse_alarm(record, fuse_alarms) for record in event.get("Records", [])):
        return
    trip(boto3.client("apigatewayv2"), os.environ["API_IDS"].split(","))


def trip(client, api_ids: list[str]) -> None:
    for api_id in api_ids:
        # Every stage, whatever its name: the HTTP API's is "$default", the
        # WebSocket API's is named.
        for stage in _stages(client, api_id):
            client.update_stage(
                ApiId=api_id,
                StageName=stage["StageName"],
                DefaultRouteSettings=_ZERO,
                RouteSettings={route: _ZERO for route in stage.get("RouteSettings", {})},
            )
        log("fuse_tripped", apiId=api_id)


def _stages(client, api_id: str) -> list[dict]:
    stages, token = [], None
    while True:
        page = client.get_stages(ApiId=api_id, **({"NextToken": token} if token else {}))
        stages.extend(page.get("Items", []))
        token = page.get("NextToken")
        if not token:
            return stages


def _is_fuse_alarm(record: dict, fuse_alarms: set[str]) -> bool:
    try:
        message = json.loads(record["Sns"]["Message"])
    except KeyError, TypeError, ValueError:
        return False  # anything unexpected never trips the switch
    return message.get("NewStateValue") == "ALARM" and message.get("AlarmName") in fuse_alarms
