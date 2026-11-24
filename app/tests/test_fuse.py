import json

from hookbox import fuse

LIMITS = {"ThrottlingBurstLimit": 50, "ThrottlingRateLimit": 10}
ZERO = {"ThrottlingBurstLimit": 0, "ThrottlingRateLimit": 0}


class FakeApiGateway:
    """Records update_stage calls. Each API's stages, listed in pages."""

    def __init__(self, stages):
        self.stages = stages  # api ID -> list of pages, each a list of stages
        self.updates = []

    def get_stages(self, ApiId, NextToken=None):
        pages = self.stages[ApiId]
        index = int(NextToken or 0)
        reply = {"Items": pages[index]}
        if index + 1 < len(pages):
            reply["NextToken"] = str(index + 1)
        return reply

    def update_stage(self, **kwargs):
        self.updates.append(kwargs)


HTTP_STAGE = {
    "StageName": "$default",
    "RouteSettings": {"ANY /h/{proxy+}": LIMITS, "POST /bins": LIMITS},
}
WS_STAGE = {"StageName": "live", "RouteSettings": {"$connect": LIMITS}}


def sns_event(state, alarm="hookbox-dev-fuse-hour"):
    message = json.dumps({"AlarmName": alarm, "NewStateValue": state})
    return {"Records": [{"Sns": {"Message": message}}]}


def test_trip_sets_every_route_and_the_default_to_zero():
    client = FakeApiGateway({"http": [[HTTP_STAGE]], "ws": [[WS_STAGE]]})
    fuse.trip(client, ["http", "ws"])
    assert [(u["ApiId"], u["StageName"]) for u in client.updates] == [
        ("http", "$default"),
        ("ws", "live"),  # a named stage is shut too
    ]
    for update in client.updates:
        assert update["DefaultRouteSettings"] == ZERO
    assert client.updates[0]["RouteSettings"] == {"ANY /h/{proxy+}": ZERO, "POST /bins": ZERO}
    assert client.updates[1]["RouteSettings"] == {"$connect": ZERO}


def test_trip_follows_every_page_of_stages():
    other = {"StageName": "old"}  # no route settings: only its default is zeroed
    client = FakeApiGateway({"ws": [[WS_STAGE], [other]]})
    fuse.trip(client, ["ws"])
    assert [u["StageName"] for u in client.updates] == ["live", "old"]
    assert client.updates[1]["RouteSettings"] == {}


def test_only_an_alarm_state_trips(monkeypatch):
    tripped = []
    monkeypatch.setattr(fuse, "trip", lambda client, api_ids: tripped.append(api_ids))
    monkeypatch.setattr(fuse.boto3, "client", lambda name: None)
    monkeypatch.setenv("API_IDS", "api1")
    monkeypatch.setenv("FUSE_ALARMS", "hookbox-dev-fuse-hour,hookbox-dev-fuse-day")

    fuse.handler(sns_event("OK"), None)
    fuse.handler(sns_event("ALARM", alarm="hookbox-dev-capture-latency"), None)
    fuse.handler({"Records": [{"Sns": {"Message": "not json"}}]}, None)
    assert tripped == []  # recoveries, other alarms on the shared topic, junk

    fuse.handler(sns_event("ALARM"), None)
    assert tripped == [["api1"]]
