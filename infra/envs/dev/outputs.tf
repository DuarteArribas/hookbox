# The module's outputs, under the names scripts and CI read.

output "table_name" {
  description = "The DynamoDB table that holds every item type."
  value       = module.hookbox.table_name
}

output "capture_url_prefix" {
  description = "Capture URLs are this prefix followed by a bin's capture token."
  value       = module.hookbox.capture_url_prefix
}

output "api_url" {
  description = "Base URL of the page API: the frontend's VITE_API_URL."
  value       = module.hookbox.api_url
}

output "websocket_url" {
  description = "Address of the live connection (WebSocket API). The ticket route hands it out."
  value       = module.hookbox.websocket_url
}

output "site_bucket" {
  description = "The bucket that holds the built site: scripts/deploy-site.sh uploads to it."
  value       = module.hookbox.site_bucket
}

output "site_url" {
  description = "The site's address."
  value       = module.hookbox.site_url
}

output "dashboard_url" {
  description = "The environment's CloudWatch dashboard, in the AWS console."
  value       = module.hookbox.dashboard_url
}
