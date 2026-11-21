import json

from hookbox import fuse


class FakeApiGateway:
    """Records update_stage calls; a stage with two throttled routes."""

    def __init__(self):
        self.updates = []

    def get_stage(self, ApiId, StageName):
        limits = {"ThrottlingBurstLimit": 50, "ThrottlingRateLimit": 10}
        return {"RouteSettings": {"ANY /h/{proxy+}": limits, "POST /bins": limits}}

    def update_stage(self, **kwargs):
        self.updates.append(kwargs)


def sns_event(state, alarm="hookbox-dev-fuse-hour"):
    message = json.dumps({"AlarmName": alarm, "NewStateValue": state})
    return {"Records": [{"Sns": {"Message": message}}]}


def test_trip_sets_every_route_and_the_default_to_zero():
    client = FakeApiGateway()
    fuse.trip(client, ["api1", "api2"])
    assert [update["ApiId"] for update in client.updates] == ["api1", "api2"]
    update = client.updates[0]
    zero = {"ThrottlingBurstLimit": 0, "ThrottlingRateLimit": 0}
    assert update["DefaultRouteSettings"] == zero
    assert update["RouteSettings"] == {"ANY /h/{proxy+}": zero, "POST /bins": zero}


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
