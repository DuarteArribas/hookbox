# One CloudWatch dashboard per environment (ADR-0013): the same signals the
# alarms watch, split per function and per API, so "which part is failing?"
# is one look (the gap ADR-0024 accepts). About 30 metrics: within the free
# tier's 3 dashboards of up to 50 metrics each.

locals {
  region    = "us-east-1" # ADR-0010
  functions = ["capture", "api", "push", "fuse"]

  # Each function's full name. A metric line below is
  # [namespace, metric, dimension, value, {options}].
  fn_metric = { for f in local.functions : f => "${local.name_prefix}-${f}" }

  # Every alarm on the topic in this environment: the fuse's two, plus the
  # alarms when enabled (prod).
  alarm_arns = concat(
    [aws_cloudwatch_metric_alarm.fuse_hour.arn, aws_cloudwatch_metric_alarm.fuse_day.arn],
    [for alarm in aws_cloudwatch_metric_alarm.this : alarm.arn],
  )

  widgets = [
    {
      type       = "alarm", x = 0, y = 0, width = 24, height = 3
      properties = { title = "Alarms", alarms = local.alarm_arns }
    },
    {
      type = "metric", x = 0, y = 3, width = 12, height = 6
      properties = {
        title  = "HTTP API: requests and errors (per minute)"
        region = local.region, period = 60, stat = "Sum", view = "timeSeries"
        metrics = [
          ["AWS/ApiGateway", "Count", "ApiId", aws_apigatewayv2_api.http.id, { label = "requests" }],
          ["AWS/ApiGateway", "4xx", "ApiId", aws_apigatewayv2_api.http.id, { label = "4xx (incl. throttled)" }],
          ["AWS/ApiGateway", "5xx", "ApiId", aws_apigatewayv2_api.http.id, { label = "5xx" }],
        ]
      }
    },
    {
      type = "metric", x = 12, y = 3, width = 12, height = 6
      properties = {
        title  = "HTTP API: latency (ms)"
        region = local.region, period = 60, view = "timeSeries"
        metrics = [
          ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.http.id, { stat = "p50", label = "p50" }],
          ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.http.id, { stat = "p95", label = "p95" }],
        ]
      }
    },
    {
      type = "metric", x = 0, y = 9, width = 12, height = 6
      properties = {
        title   = "Functions: errors (per minute)"
        region  = local.region, period = 60, stat = "Sum", view = "timeSeries"
        metrics = [for f in local.functions : ["AWS/Lambda", "Errors", "FunctionName", local.fn_metric[f], { label = f }]]
      }
    },
    {
      type = "metric", x = 12, y = 9, width = 12, height = 6
      properties = {
        title   = "Functions: duration p95 (ms)"
        region  = local.region, period = 60, stat = "p95", view = "timeSeries"
        metrics = [for f in local.functions : ["AWS/Lambda", "Duration", "FunctionName", local.fn_metric[f], { label = f }]]
      }
    },
    {
      type = "metric", x = 0, y = 15, width = 12, height = 6
      properties = {
        title  = "Functions: invocations and throttles (per minute)"
        region = local.region, period = 60, stat = "Sum", view = "timeSeries"
        metrics = concat(
          [for f in local.functions : ["AWS/Lambda", "Invocations", "FunctionName", local.fn_metric[f], { label = "${f} calls" }]],
          [for f in local.functions : ["AWS/Lambda", "Throttles", "FunctionName", local.fn_metric[f], { label = "${f} throttled" }]],
        )
      }
    },
    {
      type = "metric", x = 12, y = 15, width = 12, height = 6
      properties = {
        title  = "Live connections (per minute)"
        region = local.region, period = 60, stat = "Sum", view = "timeSeries"
        metrics = [
          ["AWS/ApiGateway", "ConnectCount", "ApiId", aws_apigatewayv2_api.ws.id, { label = "connect attempts" }],
          ["AWS/ApiGateway", "MessageCount", "ApiId", aws_apigatewayv2_api.ws.id, { label = "messages" }],
          ["AWS/ApiGateway", "ClientError", "ApiId", aws_apigatewayv2_api.ws.id, { label = "refused by API Gateway" }],
          ["AWS/ApiGateway", "ExecutionError", "ApiId", aws_apigatewayv2_api.ws.id, { label = "push failed to run" }],
        ]
      }
    },
    {
      type = "metric", x = 0, y = 21, width = 24, height = 6
      properties = {
        title  = "Table: capacity used and throttling (per minute). The fuse trips on write units (ADR-0017)"
        region = local.region, period = 60, stat = "Sum", view = "timeSeries"
        metrics = [
          ["AWS/DynamoDB", "ConsumedWriteCapacityUnits", "TableName", aws_dynamodb_table.data.name, { label = "write units" }],
          ["AWS/DynamoDB", "ConsumedReadCapacityUnits", "TableName", aws_dynamodb_table.data.name, { label = "read units" }],
          ["AWS/DynamoDB", "WriteThrottleEvents", "TableName", aws_dynamodb_table.data.name, { label = "write throttles" }],
          ["AWS/DynamoDB", "ReadThrottleEvents", "TableName", aws_dynamodb_table.data.name, { label = "read throttles" }],
        ]
      }
    },
  ]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = local.name_prefix
  dashboard_body = jsonencode({ widgets = local.widgets })
}
