# λ capture (ADR-0005, ADR-0014): the function, its code, its logs and its role.

# The code: app/src/hookbox, zipped. Lambda imports hookbox.capture.
data "archive_file" "app" {
  type        = "zip"
  source_dir  = "${path.module}/../../../app/src"
  output_path = "${path.root}/.build/app.zip" # in the environment's folder
  excludes    = ["**/__pycache__/**"]
}

# Created here, before the function, so Lambda doesn't create an unmanaged one
# (M1) and logs are kept for a fixed time only (ADR-0013).
resource "aws_cloudwatch_log_group" "capture" {
  name              = "/aws/lambda/${local.name_prefix}-capture"
  retention_in_days = local.log_retention_days
}

resource "aws_lambda_function" "capture" {
  function_name = "${local.name_prefix}-capture"
  role          = aws_iam_role.capture.arn

  filename         = data.archive_file.app.output_path
  source_code_hash = data.archive_file.app.output_base64sha256 # redeploy when the code changes
  handler          = "hookbox.capture.handler"
  runtime          = "python3.15"
  architectures    = ["arm64"] # cheaper per second (06 cost estimate)

  memory_size = 256 # 06 cost estimate
  timeout     = 5   # capture function timeout (limits table)

  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.data.name
      # The management API of the WebSocket stage: where pushes are sent (M6-3).
      WEBSOCKET_ENDPOINT = replace(aws_apigatewayv2_stage.live.invoke_url, "wss://", "https://")
    }
  }

  depends_on = [aws_cloudwatch_log_group.capture]
}

# The role capture runs as: least privilege (TM-18).
resource "aws_iam_role" "capture" {
  name                 = "${local.name_prefix}-capture"
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume.json
  permissions_boundary = data.aws_iam_policy.app_boundary.arn
}

# Every function role carries this ceiling (ADR-0021). It's created in
# infra/bootstrap, so bootstrap is applied first.
data "aws_iam_policy" "app_boundary" {
  name = "hookbox-app-boundary"
}

# Who may use the role: only the Lambda service.
data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# What the role may do: only the calls capture makes, only on its own table and log group.
data "aws_iam_policy_document" "capture" {
  statement {
    sid = "Table"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
    ]
    resources = [
      aws_dynamodb_table.data.arn,
      "${aws_dynamodb_table.data.arn}/index/byDelivery",
    ]
  }

  # Send to open pages: only our WebSocket API, only its live stage, only POST
  # (send). Not GET (read a connection) or DELETE (close one).
  statement {
    sid       = "Push"
    actions   = ["execute-api:ManageConnections"]
    resources = ["${aws_apigatewayv2_stage.live.execution_arn}/POST/@connections/*"]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.capture.arn}:*"]
  }
}

resource "aws_iam_role_policy" "capture" {
  name   = "capture"
  role   = aws_iam_role.capture.id
  policy = data.aws_iam_policy_document.capture.json
}
