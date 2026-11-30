# The module's inputs: only what differs between environments (ADR-0011).

variable "environment" {
  description = "The environment's name, part of every resource name: hookbox-<environment>-…"
  type        = string

  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "The environment is dev or prod."
  }
}

variable "alert_email" {
  description = "Email address subscribed to the alarm topic."
  type        = string
  sensitive   = true # plans show "(sensitive value)", so CI's plan summary never shows it
}

variable "page_origins" {
  description = "Extra origins allowed to call the page API from a browser (CORS), besides the site's own CloudFront address."
  type        = list(string)
  default     = []
}

# Spend fuse thresholds (limits table, 06 cost estimate): table write units.
# Lowered only for a deliberate test trip.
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

variable "alarms_enabled" {
  description = "Whether to create the alarms in alarms.tf (ADR-0013: alerting for prod only)."
  type        = bool
  default     = false
}
