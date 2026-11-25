variable "alert_email" {
  description = "Email address that receives the budget alerts. Set it in terraform.tfvars, which is git-ignored."
  type        = string
  # Not marked sensitive: it isn't a secret, and marking it makes the budget's
  # notifications show as replaced in every plan.
}

variable "github_subject_prefix" {
  description = <<-EOT
    How GitHub's identity tokens name the repository CI runs in. Only its
    workflows may use the CI roles. Set it in terraform.tfvars, from:
    gh api repos/<owner>/<name>/actions/oidc/customization/sub --jq .sub_claim_prefix
    With immutable subjects (GitHub's default for new repositories) it includes
    the owner's and the repository's IDs, so a renamed or re-created repository
    with the same name doesn't match.
  EOT
  type        = string

  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.@-]+/[A-Za-z0-9_.@-]+$", var.github_subject_prefix))
    error_message = "Use the prefix GitHub reports, e.g. repo:owner@123/name@456, with no wildcards."
  }
}
