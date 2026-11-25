# CI's identity in AWS (ADR-0012, ADR-0021): GitHub Actions signs in with
# OIDC, with no stored keys. Two roles: plan (pull requests, read-only, no
# data) and deploy (main only, bounded so it can't escalate).

locals {
  github_oidc = "token.actions.githubusercontent.com"
  # Every role an environment creates is named like this (ADR-0011), and the
  # deploy role may change only these. The CI roles below don't match.
  app_role_arns = [
    "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/hookbox-dev-*",
    "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/hookbox-prod-*",
  ]
}

data "aws_caller_identity" "current" {}

# "Trust tokens signed by GitHub Actions, meant for AWS STS." One per account.
# No thumbprint: AWS checks GitHub's certificate against trusted authorities.
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://${local.github_oidc}"
  client_id_list = ["sts.amazonaws.com"]
}

# Who may become each role: a token from this repository only, for exactly one
# trigger. Never a wildcard: GitHub's provider is shared by every repository.
data "aws_iam_policy_document" "github_trust" {
  for_each = {
    plan   = "repo:${var.github_repository}:pull_request"
    deploy = "repo:${var.github_repository}:ref:refs/heads/main"
  }

  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.github_oidc}:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.github_oidc}:sub"
      values   = [each.value]
    }
  }
}

# --- The plan role: pull requests ---

resource "aws_iam_role" "ci_plan" {
  name               = "hookbox-ci-plan"
  description        = "GitHub Actions, pull requests: terraform plan. Reads configuration, never data."
  assume_role_policy = data.aws_iam_policy_document.github_trust["plan"].json
}

resource "aws_iam_role_policy_attachment" "ci_plan_read_only" {
  role       = aws_iam_role.ci_plan.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

data "aws_iam_policy_document" "ci_plan" {
  statement {
    sid       = "ReadState"
    actions   = ["s3:GetObject", "s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]
  }

  # S3-native state locking writes a lock file next to the state (ADR-0012).
  statement {
    sid       = "StateLock"
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/*.tflock"]
  }

  # ReadOnlyAccess also reads data: table items, log lines, objects. Code that
  # runs in a pull request (including a dependency in a Dependabot update)
  # mustn't be able to read captured requests or logs (TM-20).
  statement {
    sid    = "DenyData"
    effect = "Deny"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:BatchGetItem",
      "dynamodb:Query",
      "dynamodb:Scan",
      "dynamodb:PartiQLSelect",
      "dynamodb:GetRecords",
      "logs:GetLogEvents",
      "logs:FilterLogEvents",
      "logs:StartQuery",
      "logs:GetQueryResults",
      "logs:StartLiveTail",
      "logs:GetLogRecord",
      "ssm:GetParameter",
      "ssm:GetParameters",
      "ssm:GetParametersByPath",
      "secretsmanager:GetSecretValue",
    ]
    resources = ["*"]
  }

  statement {
    sid           = "DenyObjectsExceptState"
    effect        = "Deny"
    actions       = ["s3:GetObject", "s3:GetObjectVersion"]
    not_resources = ["${aws_s3_bucket.state.arn}/*"]
  }
}

resource "aws_iam_role_policy" "ci_plan" {
  name   = "plan"
  role   = aws_iam_role.ci_plan.id
  policy = data.aws_iam_policy_document.ci_plan.json
}

# --- The ceiling for every role the environments create ---

# A permissions boundary: whatever policies a Hookbox function role is given,
# it can never do more than this. These are the services the functions use.
data "aws_iam_policy_document" "app_boundary" {
  statement {
    sid = "FunctionServices"
    actions = [
      "dynamodb:*",
      "logs:*",
      "execute-api:ManageConnections", # capture sends to open pages
      "apigateway:GET",                # fuse reads and zeroes stage throttles
      "apigateway:PATCH",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_policy" "app_boundary" {
  name        = "hookbox-app-boundary"
  description = "Permissions boundary for Hookbox function roles: the most they can ever do (ADR-0021)."
  policy      = data.aws_iam_policy_document.app_boundary.json
}

# --- The deploy role: main only ---

resource "aws_iam_role" "ci_deploy" {
  name               = "hookbox-ci-deploy"
  description        = "GitHub Actions, main branch: terraform apply and site deploy. Can't escalate (ADR-0021)."
  assume_role_policy = data.aws_iam_policy_document.github_trust["deploy"].json
}

data "aws_iam_policy_document" "ci_deploy" {
  # The services Hookbox is built from, and only those: no EC2, no users.
  statement {
    sid = "HookboxServices"
    actions = [
      "lambda:*",
      "apigateway:*",
      "dynamodb:*",
      "s3:*",
      "cloudfront:*",
      "sns:*",
      "cloudwatch:*",
      "logs:*",
    ]
    resources = ["*"]
  }

  # Function roles: created and changed only if they carry the boundary.
  statement {
    sid = "BoundedRoles"
    actions = [
      "iam:CreateRole",
      "iam:PutRolePolicy",
      "iam:DeleteRolePolicy",
      "iam:AttachRolePolicy",
      "iam:DetachRolePolicy",
      "iam:PutRolePermissionsBoundary",
    ]
    resources = local.app_role_arns
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.app_boundary.arn]
    }
  }

  # Changes that don't widen a role's permissions. Not UpdateAssumeRolePolicy:
  # changing who may use a role is done by hand (ADR-0021).
  statement {
    sid       = "RoleHousekeeping"
    actions   = ["iam:DeleteRole", "iam:UpdateRole", "iam:UpdateRoleDescription", "iam:TagRole", "iam:UntagRole"]
    resources = local.app_role_arns
  }

  # Handing a function role to Lambda, and nothing else.
  statement {
    sid       = "PassRolesToLambda"
    actions   = ["iam:PassRole"]
    resources = local.app_role_arns
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com"]
    }
  }

  statement {
    sid       = "ReadIam"
    actions   = ["iam:Get*", "iam:List*"]
    resources = ["*"]
  }

  # The boundary only works if it can't be removed or edited.
  statement {
    sid       = "KeepTheBoundary"
    effect    = "Deny"
    actions   = ["iam:DeleteRolePermissionsBoundary"]
    resources = ["*"]
  }

  statement {
    sid       = "LockTheBoundaryPolicy"
    effect    = "Deny"
    actions   = ["iam:CreatePolicyVersion", "iam:DeletePolicy", "iam:DeletePolicyVersion", "iam:SetDefaultPolicyVersion"]
    resources = [aws_iam_policy.app_boundary.arn]
  }
}

resource "aws_iam_role_policy" "ci_deploy" {
  name   = "deploy"
  role   = aws_iam_role.ci_deploy.id
  policy = data.aws_iam_policy_document.ci_deploy.json
}
