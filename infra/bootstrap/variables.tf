variable "alert_email" {
  description = "Email address that receives the budget alerts. Set it in terraform.tfvars, which is git-ignored."
  type        = string
  # Not marked sensitive: it isn't a secret, and marking it makes the budget's
  # notifications show as replaced in every plan.
}

variable "github_repository" {
  description = "The GitHub repository CI runs in, as owner/name. Only its workflows may use the CI roles. Set it in terraform.tfvars."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Use owner/name, with no wildcards."
  }
}
