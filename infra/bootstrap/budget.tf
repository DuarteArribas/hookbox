# The billing alert (NFR-11): a $1 monthly budget. Details and checks are in
# docs/aws-account.md. Created by hand in M0-9 and imported into this state
# on 2026-11-19 (an import block, removed after the apply).

resource "aws_budgets_budget" "monthly" {
  name         = "hookbox-monthly"
  budget_type  = "COST"
  limit_amount = "1.0"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # On the Free plan, credits pay for all usage: counting them would hide it.
  cost_types {
    include_credit = false
  }

  notification {
    notification_type          = "FORECASTED"
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    notification_type          = "ACTUAL"
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alert_email]
  }
}
