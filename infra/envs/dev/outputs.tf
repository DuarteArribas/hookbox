output "table_name" {
  description = "The DynamoDB table that holds every item type."
  value       = aws_dynamodb_table.data.name
}
