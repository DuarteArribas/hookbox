# The WebSocket API (ADR-0006): API Gateway holds the pages' live connections.
# λ push decides on $connect whether a connection may open; capture sends to
# open connections (M6-3). The page sends no messages: an idle connection is
# closed after 10 minutes and the page reconnects (04 reconnecting).

resource "aws_apigatewayv2_api" "ws" {
  name          = "${local.name_prefix}-ws"
  protocol_type = "WEBSOCKET"
  # Required for a WebSocket API. Only $connect has a route, so no message
  # is ever routed: API Gateway answers one with an error.
  route_selection_expression = "$request.body.action"
}

resource "aws_apigatewayv2_integration" "push" {
  api_id             = aws_apigatewayv2_api.ws.id
  integration_type   = "AWS_PROXY"
  integration_method = "POST" # Lambda is always invoked with POST
  integration_uri    = aws_lambda_function.push.invoke_arn
}

# Every new connection goes to push first: a reply other than 200 refuses it
# before it opens, so nothing is billed per minute for it.
resource "aws_apigatewayv2_route" "connect" {
  api_id    = aws_apigatewayv2_api.ws.id
  route_key = "$connect"
  target    = "integrations/${aws_apigatewayv2_integration.push.id}"
}

resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.ws.id
  name        = "live" # part of the URL: wss://<id>.execute-api.us-east-1.amazonaws.com/live
  auto_deploy = true

  # The stage default also throttles capture's sends to open pages (the
  # @connections API): measured in M6-5, when a default sized for tickets
  # refused about 1 push in 6. Sized for the most pushes there can be: the
  # global capture ceiling × the push fan-out (TM-24).
  default_route_settings {
    throttling_rate_limit  = local.capture_ceiling.rate * local.push_fan_out
    throttling_burst_limit = local.capture_ceiling.burst * local.push_fan_out
  }

  # One connection per ticket, so $connect never needs more than the ticket
  # route's rate. More is someone trying tickets, and each attempt runs push.
  route_settings {
    route_key              = aws_apigatewayv2_route.connect.route_key
    throttling_rate_limit  = local.page_throttles.ticket.rate
    throttling_burst_limit = local.page_throttles.ticket.burst
  }

  # No access logs: a WebSocket API writes them through an account-wide IAM
  # role registered in API Gateway's settings, which we don't keep. push logs
  # every attempt it sees; refused and throttled attempts show in the API's
  # CloudWatch metrics only (TM-15).
}

# --- λ push ---

resource "aws_cloudwatch_log_group" "push" {
  name              = "/aws/lambda/${local.name_prefix}-push"
  retention_in_days = local.log_retention_days
}

resource "aws_lambda_function" "push" {
  function_name = "${local.name_prefix}-push"
  role          = aws_iam_role.push.arn

  filename         = data.archive_file.app.output_path
  source_code_hash = data.archive_file.app.output_base64sha256
  handler          = "hookbox.push.handler"
  runtime          = "python3.15"
  architectures    = ["arm64"]
  memory_size      = 128
  timeout          = 5 # two table writes: the page waits on them to connect

  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.data.name
    }
  }

  depends_on = [aws_cloudwatch_log_group.push]
}

# Only $connect, only from this API.
resource "aws_lambda_permission" "push_from_ws" {
  statement_id  = "AllowWebSocketConnect"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.push.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.ws.execution_arn}/*/$connect"
}

resource "aws_iam_role" "push" {
  name                 = "${local.name_prefix}-push"
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume.json
  permissions_boundary = data.aws_iam_policy.app_boundary.arn
}

# The two writes of M6-2: consume a ticket (AP-24, a conditional DeleteItem)
# and store the connection (AP-25, a PutItem). Nothing else on the table.
data "aws_iam_policy_document" "push" {
  statement {
    sid       = "Table"
    actions   = ["dynamodb:DeleteItem", "dynamodb:PutItem"]
    resources = [aws_dynamodb_table.data.arn]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.push.arn}:*"]
  }
}

resource "aws_iam_role_policy" "push" {
  name   = "push"
  role   = aws_iam_role.push.id
  policy = data.aws_iam_policy_document.push.json
}
