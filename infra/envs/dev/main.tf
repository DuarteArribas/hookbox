# The dev environment: the hookbox module with dev's inputs (ADR-0011).

module "hookbox" {
  source = "../../modules/hookbox"

  environment  = "dev"
  alert_email  = var.alert_email
  page_origins = ["http://localhost:5173"] # the frontend dev server

  fuse_write_units_per_hour = var.fuse_write_units_per_hour
  fuse_write_units_per_day  = var.fuse_write_units_per_day
}
