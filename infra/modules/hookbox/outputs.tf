output "table_name" {
  description = "The DynamoDB table that holds every item type."
  value       = aws_dynamodb_table.data.name
}

output "capture_url_prefix" {
  description = "Capture URLs are this prefix followed by a bin's capture token."
  value       = "${aws_apigatewayv2_stage.default.invoke_url}h/"
}

output "api_url" {
  description = "Base URL of the page API: the frontend's VITE_API_URL."
  value       = aws_apigatewayv2_stage.default.invoke_url
}

output "websocket_url" {
  description = "Address of the live connection (WebSocket API). The ticket route hands it out."
  value       = aws_apigatewayv2_stage.live.invoke_url
}

output "site_bucket" {
  description = "The bucket that holds the built site: scripts/deploy-site.sh uploads to it."
  value       = aws_s3_bucket.site.id
}

output "site_url" {
  description = "The site's address."
  value       = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "dashboard_url" {
  description = "The environment's CloudWatch dashboard, in the AWS console."
  value       = "https://${local.region}.console.aws.amazon.com/cloudwatch/home?region=${local.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}
