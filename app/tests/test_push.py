from hookbox import push


def test_every_connection_is_refused_until_tickets_are_checked():
    # Fail closed: until M6-2 checks tickets, nobody can open a connection.
    event = {"requestContext": {"routeKey": "$connect", "connectionId": "c1"}}
    assert push.handler(event, None) == {"statusCode": 403}
