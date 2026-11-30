# The HTTP API in front of the functions (ADR-0002): capture's route here, the
# page routes in api.tf.

resource "aws_apigatewayv2_api" "http" {
  name            = "${local.name_prefix}-http"
  protocol_type   = "HTTP"
  ip_address_type = "ipv4" # IPv4 only: per-IP limits assume one address per client (Phase 5)

  # The page is served from another origin (ADR-0003), so the browser needs the
  # API's permission to call it. API Gateway answers the CORS preflight itself.
  cors_configuration {
    allow_origins  = concat(["https://${aws_cloudfront_distribution.site.domain_name}"], var.page_origins)
    allow_methods  = ["GET", "POST", "PATCH", "DELETE"]
    allow_headers  = ["authorization", "content-type", "idempotency-key"]
    expose_headers = ["retry-after"]
    max_age        = 3600
  }
}

resource "aws_apigatewayv2_integration" "capture" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.capture.invoke_arn
  payload_format_version = "2.0" # 04 platform choices
}

# One route for every capture URL and sub-path. Throttling is per route, so a
# single route makes the global capture ceiling one shared limit.
resource "aws_apigatewayv2_route" "capture" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "ANY /h/{proxy+}"
  target    = "integrations/${aws_apigatewayv2_integration.capture.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true

  # Routes without their own setting get the same ceiling, never the account maximum.
  default_route_settings {
    throttling_rate_limit  = local.capture_ceiling.rate
    throttling_burst_limit = local.capture_ceiling.burst
  }

  # The global capture ceiling (NFR-10, ADR-0008): refused with 429 before any code runs.
  route_settings {
    route_key              = aws_apigatewayv2_route.capture.route_key
    throttling_rate_limit  = local.capture_ceiling.rate
    throttling_burst_limit = local.capture_ceiling.burst
  }

  # The page API throttle: one block per page route, from its throttle class.
  dynamic "route_settings" {
    for_each = aws_apigatewayv2_route.page
    content {
      route_key              = route_settings.value.route_key
      throttling_rate_limit  = local.page_throttles[local.page_routes[route_settings.key]].rate
      throttling_burst_limit = local.page_throttles[local.page_routes[route_settings.key]].burst
    }
  }

  # Access logs with no request headers, query strings or paths: paths hold
  # capture tokens (TM-4).
  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.http_access.arn
    format = jsonencode({
      requestId          = "$context.requestId"
      time               = "$context.requestTime"
      ip                 = "$context.identity.sourceIp"
      method             = "$context.httpMethod"
      routeKey           = "$context.routeKey"
      status             = "$context.status"
      responseLength     = "$context.responseLength"
      latencyMs          = "$context.responseLatency"
      integrationLatency = "$context.integrationLatency"
      integrationError   = "$context.integrationErrorMessage"
    })
  }
}

resource "aws_cloudwatch_log_group" "http_access" {
  name              = "/aws/apigateway/${local.name_prefix}-http"
  retention_in_days = local.log_retention_days
}

# Lets API Gateway invoke capture, and nothing else invoke it through this permission.
resource "aws_lambda_permission" "capture_from_http" {
  statement_id  = "AllowHttpApiInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.capture.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}
