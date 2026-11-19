# Bootstrap: what must exist before the remote state and CI can work (ADR-0011).
# Its own state is local, on the maintainer's machine.

provider "aws" {
  region = "us-east-1" # ADR-0010

  default_tags {
    tags = {
      project    = "hookbox"
      managed-by = "terraform"
      stack      = "bootstrap"
    }
  }
}
