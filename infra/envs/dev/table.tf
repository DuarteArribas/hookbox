# The single table for every item type (docs/04-detailed-design.md#key-design).

resource "aws_dynamodb_table" "data" {
  name         = "${local.name_prefix}-data"
  billing_mode = "PAY_PER_REQUEST" # on-demand: no cost while idle (ADR-0004)

  hash_key  = "PK"
  range_key = "SK"

  # Only attributes used as keys (of the table or an index) are declared here.
  # Every other attribute is schemaless and simply written by the code.
  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  attribute {
    name = "deliveryKey"
    type = "S"
  }

  # Sparse: only requests with a delivery ID have deliveryKey (AP-4).
  global_secondary_index {
    name            = "byDelivery"
    projection_type = "KEYS_ONLY"

    key_schema {
      attribute_name = "deliveryKey"
      key_type       = "HASH" # partition key
    }
  }

  # TTL removes expired items some time after `ttl` (epoch seconds);
  # reads hide them before that (ADR-0007).
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  # No point-in-time recovery: all data is temporary, with no backups by design.
  # Encryption at rest uses the default AWS-owned key (NFR-8), at no cost.
}
