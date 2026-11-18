# TFLint: Terraform linter. https://github.com/terraform-linters/tflint
# The AWS ruleset is added with the first Terraform code (M2).

plugin "terraform" {
  enabled = true
  preset  = "recommended"
}
