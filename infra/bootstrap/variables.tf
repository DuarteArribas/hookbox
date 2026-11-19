variable "alert_email" {
  description = "Email address that receives the budget alerts. Set it in terraform.tfvars, which is git-ignored."
  type        = string
  # Not marked sensitive: it isn't a secret, and marking it makes the budget's
  # notifications show as replaced in every plan.
}
