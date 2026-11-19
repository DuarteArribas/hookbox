# TFLint: Terraform linter. https://github.com/terraform-linters/tflint
# Install the plugins once with `tflint --init`.

plugin "terraform" {
  enabled = true
  preset  = "recommended"
}

# AWS-specific checks, such as invalid instance types or regions.
plugin "aws" {
  enabled = true
  version = "0.50.0"
  source  = "github.com/terraform-linters/tflint-ruleset-aws"
}
