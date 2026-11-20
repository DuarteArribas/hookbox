"""DynamoDB access shared by the functions."""

import boto3
from botocore.config import Config

from hookbox import config

_table = None


def table():
    """The table, created once per execution environment and reused while warm."""
    global _table
    if _table is None:
        sdk_config = Config(
            connect_timeout=config.SDK_CONNECT_TIMEOUT_S,
            read_timeout=config.SDK_READ_TIMEOUT_S,
            retries={"max_attempts": config.SDK_MAX_ATTEMPTS, "mode": "standard"},
        )
        _table = boto3.resource("dynamodb", config=sdk_config).Table(config.table_name())
    return _table


def reset() -> None:
    """For tests: forget the cached table."""
    global _table
    _table = None
