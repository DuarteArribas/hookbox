# The spend fuse (ADR-0017): two alarms on the table's write units notify the
# alarm topic, which emails the operator and runs λ fuse. fuse sets every
# route's throttle to zero. Reset: redeploy (terraform apply restores them).

# --- The alarm topic (ADR-0013) ---

resource "aws_sns_topic" "alarms" {
  name = "${local.name_prefix}-alarms"
}

# AWS emails a confirmation link first: alarms reach the inbox only after it's clicked.
resource "aws_sns_topic_subscription" "alarms_email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_sns_topic_subscription" "alarms_fuse" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.fuse.arn
}

# --- The two alarms ---
# Each sums the table's write units over its period. CloudWatch re-evaluates
# every minute over the latest window, so each trips as soon as its total passes.

resource "aws_cloudwatch_metric_alarm" "fuse_hour" {
  alarm_name          = "${local.name_prefix}-fuse-hour"
  alarm_description   = "About $1 of table writes in the last hour: shut every public route (ADR-0017)."
  namespace           = "AWS/DynamoDB"
  metric_name         = "ConsumedWriteCapacityUnits"
  dimensions          = { TableName = aws_dynamodb_table.data.name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.fuse_write_units_per_hour
  treat_missing_data  = "notBreaching" # no writes is not an attack
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_metric_alarm" "fuse_day" {
  alarm_name          = "${local.name_prefix}-fuse-day"
  alarm_description   = "About $2 of table writes in the last 24 hours: shut every public route (ADR-0017)."
  namespace           = "AWS/DynamoDB"
  metric_name         = "ConsumedWriteCapacityUnits"
  dimensions          = { TableName = aws_dynamodb_table.data.name }
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.fuse_write_units_per_day
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# --- λ fuse ---

resource "aws_cloudwatch_log_group" "fuse" {
  name              = "/aws/lambda/${local.name_prefix}-fuse"
  retention_in_days = local.log_retention_days
}

resource "aws_lambda_function" "fuse" {
  function_name = "${local.name_prefix}-fuse"
  role          = aws_iam_role.fuse.arn

  filename         = data.archive_file.app.output_path
  source_code_hash = data.archive_file.app.output_base64sha256
  handler          = "hookbox.fuse.handler"
  runtime          = "python3.15"
  architectures    = ["arm64"]
  memory_size      = 128
  timeout          = 30

  environment {
    variables = {
      API_IDS = join(",", [aws_apigatewayv2_api.http.id, aws_apigatewayv2_api.ws.id])
      # The topic is shared with every alarm: only these two may trip the fuse.
      FUSE_ALARMS = join(",", [
        aws_cloudwatch_metric_alarm.fuse_hour.alarm_name,
        aws_cloudwatch_metric_alarm.fuse_day.alarm_name,
      ])
    }
  }

  depends_on = [aws_cloudwatch_log_group.fuse]
}

resource "aws_lambda_permission" "fuse_from_sns" {
  statement_id  = "AllowAlarmTopicInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fuse.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.alarms.arn
}

# fuse may only list, read and change the stages of Hookbox's own APIs.
resource "aws_iam_role" "fuse" {
  name                 = "${local.name_prefix}-fuse"
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume.json
  permissions_boundary = data.aws_iam_policy.app_boundary.arn
}

data "aws_iam_policy_document" "fuse" {
  # ".../stages" is the list (GetStages), ".../stages/*" each stage (UpdateStage).
  statement {
    sid     = "Stages"
    actions = ["apigateway:GET", "apigateway:PATCH"]
    resources = flatten([
      for id in [aws_apigatewayv2_api.http.id, aws_apigatewayv2_api.ws.id] : [
        "arn:aws:apigateway:us-east-1::/apis/${id}/stages",
        "arn:aws:apigateway:us-east-1::/apis/${id}/stages/*",
      ]
    ])
  }

  # The stage has access logging, so API Gateway re-checks the caller's log
  # delivery permissions on every UpdateStage, even one that only changes
  # throttles. These actions don't support resource-level restrictions.
  # https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-logging.html
  statement {
    sid = "AccessLogDelivery"
    actions = [
      "logs:CreateLogDelivery",
      "logs:GetLogDelivery",
      "logs:UpdateLogDelivery",
      "logs:DeleteLogDelivery",
      "logs:ListLogDeliveries",
      "logs:PutResourcePolicy",
      "logs:DescribeResourcePolicies",
      "logs:DescribeLogGroups",
    ]
    resources = ["*"]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fuse.arn}:*"]
  }
}

resource "aws_iam_role_policy" "fuse" {
  name   = "fuse"
  role   = aws_iam_role.fuse.id
  policy = data.aws_iam_policy_document.fuse.json
}
