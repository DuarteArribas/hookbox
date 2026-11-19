# The dev environment (ADR-0011). Its backend (remote state) is added in M2-3.

provider "aws" {
  region = "us-east-1" # ADR-0010

  default_tags {
    tags = {
      project    = "hookbox"
      managed-by = "terraform"
      env        = "dev"
    }
  }
}
