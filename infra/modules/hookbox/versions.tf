terraform {
  required_version = ">= 1.15"

  # The environment that calls this module configures the providers.
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.23"
    }
    # Zips the function code for Lambda.
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}
