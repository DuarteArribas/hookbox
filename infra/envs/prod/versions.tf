terraform {
  # 1.15+ lets the S3 backend use `aws login` credentials.
  required_version = ">= 1.15"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # 6.23+ reads `aws login` credentials. "~>" allows 6.x, never 7.0.
      version = "~> 6.23"
    }
    # Zips the function code for Lambda.
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}
