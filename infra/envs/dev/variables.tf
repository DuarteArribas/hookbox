variable "alert_email" {
  description = "Email address subscribed to the alarm topic. Set it in terraform.tfvars, which is git-ignored, and as the ALERT_EMAIL secret for CI."
  type        = string
  sensitive   = true # plans show "(sensitive value)", so CI's plan summary never shows it
}

# Spend fuse thresholds (limits table, 06 cost estimate): table write units.
# Lowered only for a deliberate test trip, with -var on the command line.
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

variable "page_origins" {
  description = "Extra origins allowed to call the page API from a browser (CORS), besides the site's own CloudFront address."
  type        = list(string)
  default     = ["http://localhost:5173"] # the frontend dev server
}
