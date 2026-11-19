output "state_bucket" {
  description = "The S3 bucket that holds each environment's Terraform state."
  value       = aws_s3_bucket.state.bucket
}
