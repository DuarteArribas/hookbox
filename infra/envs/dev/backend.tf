# Remote state in the bucket created by infra/bootstrap (ADR-0011).
# Backend settings can't use variables: they are read before anything else.

terraform {
  backend "s3" {
    bucket       = "hookbox-tfstate-91f4def97173357bd0c8abe7e1"
    key          = "envs/dev/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # S3-native locking: no DynamoDB lock table
  }
}
