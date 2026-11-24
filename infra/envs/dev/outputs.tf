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
