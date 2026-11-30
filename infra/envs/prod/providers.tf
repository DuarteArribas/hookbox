# The prod environment (ADR-0011). Changed only through the pipeline (NFR-13).

provider "aws" {
  region = "us-east-1" # ADR-0010

  default_tags {
    tags = {
      project    = "hookbox"
      managed-by = "terraform"
      env        = "prod"
    }
  }
}
