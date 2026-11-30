# M8-1: the resources moved into the hookbox module. Each block tells
# Terraform it's the same resource at a new address, so nothing is destroyed
# or re-created. Keep them: they're harmless after the move, and removing
# them is only safe once every state that had the old addresses has moved.

moved {
  from = aws_cloudwatch_log_group.capture
  to   = module.hookbox.aws_cloudwatch_log_group.capture
}

moved {
  from = aws_lambda_function.capture
  to   = module.hookbox.aws_lambda_function.capture
}

moved {
  from = aws_iam_role.capture
  to   = module.hookbox.aws_iam_role.capture
}

moved {
  from = aws_iam_role_policy.capture
  to   = module.hookbox.aws_iam_role_policy.capture
}

moved {
  from = aws_cloudwatch_log_group.api
  to   = module.hookbox.aws_cloudwatch_log_group.api
}

moved {
  from = aws_lambda_function.api
  to   = module.hookbox.aws_lambda_function.api
}

moved {
  from = aws_iam_role.api
  to   = module.hookbox.aws_iam_role.api
}

moved {
  from = aws_iam_role_policy.api
  to   = module.hookbox.aws_iam_role_policy.api
}

moved {
  from = aws_apigatewayv2_integration.api
  to   = module.hookbox.aws_apigatewayv2_integration.api
}

moved {
  from = aws_apigatewayv2_route.page
  to   = module.hookbox.aws_apigatewayv2_route.page
}

moved {
  from = aws_lambda_permission.api_from_http
  to   = module.hookbox.aws_lambda_permission.api_from_http
}

moved {
  from = aws_sns_topic.alarms
  to   = module.hookbox.aws_sns_topic.alarms
}

moved {
  from = aws_sns_topic_subscription.alarms_email
  to   = module.hookbox.aws_sns_topic_subscription.alarms_email
}

moved {
  from = aws_sns_topic_subscription.alarms_fuse
  to   = module.hookbox.aws_sns_topic_subscription.alarms_fuse
}

moved {
  from = aws_cloudwatch_metric_alarm.fuse_hour
  to   = module.hookbox.aws_cloudwatch_metric_alarm.fuse_hour
}

moved {
  from = aws_cloudwatch_metric_alarm.fuse_day
  to   = module.hookbox.aws_cloudwatch_metric_alarm.fuse_day
}

moved {
  from = aws_cloudwatch_log_group.fuse
  to   = module.hookbox.aws_cloudwatch_log_group.fuse
}

moved {
  from = aws_lambda_function.fuse
  to   = module.hookbox.aws_lambda_function.fuse
}

moved {
  from = aws_lambda_permission.fuse_from_sns
  to   = module.hookbox.aws_lambda_permission.fuse_from_sns
}

moved {
  from = aws_iam_role.fuse
  to   = module.hookbox.aws_iam_role.fuse
}

moved {
  from = aws_iam_role_policy.fuse
  to   = module.hookbox.aws_iam_role_policy.fuse
}

moved {
  from = aws_apigatewayv2_api.http
  to   = module.hookbox.aws_apigatewayv2_api.http
}

moved {
  from = aws_apigatewayv2_integration.capture
  to   = module.hookbox.aws_apigatewayv2_integration.capture
}

moved {
  from = aws_apigatewayv2_route.capture
  to   = module.hookbox.aws_apigatewayv2_route.capture
}

moved {
  from = aws_apigatewayv2_stage.default
  to   = module.hookbox.aws_apigatewayv2_stage.default
}

moved {
  from = aws_cloudwatch_log_group.http_access
  to   = module.hookbox.aws_cloudwatch_log_group.http_access
}

moved {
  from = aws_lambda_permission.capture_from_http
  to   = module.hookbox.aws_lambda_permission.capture_from_http
}

moved {
  from = aws_dynamodb_table.data
  to   = module.hookbox.aws_dynamodb_table.data
}

moved {
  from = aws_s3_bucket.site
  to   = module.hookbox.aws_s3_bucket.site
}

moved {
  from = aws_s3_bucket_server_side_encryption_configuration.site
  to   = module.hookbox.aws_s3_bucket_server_side_encryption_configuration.site
}

moved {
  from = aws_s3_bucket_public_access_block.site
  to   = module.hookbox.aws_s3_bucket_public_access_block.site
}

moved {
  from = aws_s3_bucket_ownership_controls.site
  to   = module.hookbox.aws_s3_bucket_ownership_controls.site
}

moved {
  from = aws_s3_bucket_policy.site
  to   = module.hookbox.aws_s3_bucket_policy.site
}

moved {
  from = aws_cloudfront_origin_access_control.site
  to   = module.hookbox.aws_cloudfront_origin_access_control.site
}

moved {
  from = aws_cloudfront_response_headers_policy.site
  to   = module.hookbox.aws_cloudfront_response_headers_policy.site
}

moved {
  from = aws_cloudfront_distribution.site
  to   = module.hookbox.aws_cloudfront_distribution.site
}

moved {
  from = aws_apigatewayv2_api.ws
  to   = module.hookbox.aws_apigatewayv2_api.ws
}

moved {
  from = aws_apigatewayv2_integration.push
  to   = module.hookbox.aws_apigatewayv2_integration.push
}

moved {
  from = aws_apigatewayv2_route.connect
  to   = module.hookbox.aws_apigatewayv2_route.connect
}

moved {
  from = aws_apigatewayv2_stage.live
  to   = module.hookbox.aws_apigatewayv2_stage.live
}

moved {
  from = aws_cloudwatch_log_group.push
  to   = module.hookbox.aws_cloudwatch_log_group.push
}

moved {
  from = aws_lambda_function.push
  to   = module.hookbox.aws_lambda_function.push
}

moved {
  from = aws_lambda_permission.push_from_ws
  to   = module.hookbox.aws_lambda_permission.push_from_ws
}

moved {
  from = aws_iam_role.push
  to   = module.hookbox.aws_iam_role.push
}

moved {
  from = aws_iam_role_policy.push
  to   = module.hookbox.aws_iam_role_policy.push
}
