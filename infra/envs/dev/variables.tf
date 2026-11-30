variable "alert_email" {
  description = "Email address subscribed to the alarm topic. Set it in terraform.tfvars, which is git-ignored, and as the ALERT_EMAIL secret for CI."
  type        = string
  sensitive   = true
}

# Spend fuse thresholds: lowered only for a deliberate test trip, with -var.
variable "fuse_write_units_per_hour" {
  description = "Write units in the last hour that trip the fuse (about $1)."
  type        = number
  default     = 1600000
}

variable "fuse_write_units_per_day" {
  description = "Write units in the last 24 hours that trip the fuse (about $2)."
  type        = number
  default     = 3200000
}
