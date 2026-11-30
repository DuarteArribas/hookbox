variable "alert_email" {
  description = "Email address subscribed to prod's alarm topic. The ALERT_EMAIL secret in CI; terraform.tfvars (git-ignored) for a local plan."
  type        = string
  sensitive   = true
}
