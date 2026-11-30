# Alarms (NFR-12, ADR-0013, ADR-0024): errors, latency and throttling, each
# alerting within about 5 minutes through the alarm topic (email). Only where
# var.alarms_enabled is true: prod. Six alarm metrics, so with the four fuse
# alarms (two per environment) the account stays within CloudWatch's 10 free.
#
# Thresholds are a starting point, to be tuned from what prod really sees.

locals {
  alarms = {
    # Failures in capture or the page API become 5xx (they share the HTTP API).
    "http-5xx" = {
      description = "The HTTP API (capture and page API) is answering with server errors."
      namespace   = "AWS/ApiGateway"
      metric      = "5xx"
      dimensions  = { ApiId = aws_apigatewayv2_api.http.id }
      statistic   = "Sum"
      threshold   = 3 # per minute, in 2 of the last 5 minutes
      datapoints  = 2
    }
    # A flood: throttled (429), refused or unknown-URL requests, sustained.
    "http-4xx-surge" = {
      description = "A surge of client errors on the HTTP API, such as throttling during a flood."
      namespace   = "AWS/ApiGateway"
      metric      = "4xx"
      dimensions  = { ApiId = aws_apigatewayv2_api.http.id }
      statistic   = "Sum"
      threshold   = 300 # per minute (5 per second), in 3 of the last 5 minutes
      datapoints  = 3
    }
    # push failing to run (a crash, a timeout, a permission). Not IntegrationError:
    # that also counts push's deliberate 403 for a bad ticket.
    "ws-execution-errors" = {
      description = "The WebSocket API failed to run push: live connections can't open."
      namespace   = "AWS/ApiGateway"
      metric      = "ExecutionError"
      dimensions  = { ApiId = aws_apigatewayv2_api.ws.id }
      statistic   = "Sum"
      threshold   = 1
      datapoints  = 2
    }
    # fuse has no API in front of it: an error here is otherwise silent, and a
    # fuse that fails to trip doesn't stop the spending (ADR-0017).
    "fuse-errors" = {
      description = "The spend fuse failed: it may not have shut the routes."
      namespace   = "AWS/Lambda"
      metric      = "Errors"
      dimensions  = { FunctionName = aws_lambda_function.fuse.function_name }
      statistic   = "Sum"
      threshold   = 1
      datapoints  = 1
    }
    # NFR-1: warm p95 under 300 ms, cold starts about 2.5 s and accepted
    # (ADR-0019). Above 3 s, something other than cold starts is slow.
    "capture-latency" = {
      description = "Capture's p95 duration is above 3 s: slower than cold starts explain."
      namespace   = "AWS/Lambda"
      metric      = "Duration"
      dimensions  = { FunctionName = aws_lambda_function.capture.function_name }
      statistic   = "p95"
      threshold   = 3000 # milliseconds, in 3 of the last 5 minutes
      datapoints  = 3
    }
    # On-demand tables throttle only on hot partitions or account limits.
    # Writes are the capture path's; reads aren't watched (ADR-0024).
    "dynamodb-write-throttles" = {
      description = "The table is throttling writes: captures may fail with 503."
      namespace   = "AWS/DynamoDB"
      metric      = "WriteThrottleEvents"
      dimensions  = { TableName = aws_dynamodb_table.data.name }
      statistic   = "Sum"
      threshold   = 1
      datapoints  = 1
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "this" {
  for_each = var.alarms_enabled ? local.alarms : {}

  alarm_name        = "${local.name_prefix}-${each.key}"
  alarm_description = each.value.description
  namespace         = each.value.namespace
  metric_name       = each.value.metric
  dimensions        = each.value.dimensions

  # Percentiles (p95) are "extended" statistics; sums and averages aren't.
  statistic          = startswith(each.value.statistic, "p") ? null : each.value.statistic
  extended_statistic = startswith(each.value.statistic, "p") ? each.value.statistic : null

  # One-minute datapoints, judged over the last five: an alert within minutes.
  period              = 60
  evaluation_periods  = 5
  datapoints_to_alarm = each.value.datapoints
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  treat_missing_data  = "notBreaching" # no traffic is not a failure

  # The alarm topic emails the operator (and runs fuse, which acts only on its
  # own two alarms). OK too, so the email says when it's over.
  alarm_actions = [aws_sns_topic.alarms.arn]
  ok_actions    = [aws_sns_topic.alarms.arn]
}
