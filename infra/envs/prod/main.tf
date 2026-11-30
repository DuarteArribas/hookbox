# The prod environment: the hookbox module with prod's inputs (ADR-0011).
# No extra CORS origins: only the site itself calls prod's API.

module "hookbox" {
  source = "../../modules/hookbox"

  environment    = "prod"
  alert_email    = var.alert_email
  alarms_enabled = true # ADR-0013: errors, latency and throttling alert in prod
}
