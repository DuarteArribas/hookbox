output "state_bucket" {
  description = "The S3 bucket that holds each environment's Terraform state."
  value       = aws_s3_bucket.state.bucket
}

output "ci_plan_role_arn" {
  description = "Role for pull request workflows (terraform plan). A GitHub repository variable in M7-2."
  value       = aws_iam_role.ci_plan.arn
}

output "ci_deploy_role_arn" {
  description = "Role for the main workflow (apply and deploy). A GitHub repository variable in M7-3."
  value       = aws_iam_role.ci_deploy.arn
}
