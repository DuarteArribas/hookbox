"""DynamoDB access shared by the functions."""

import boto3
from botocore.config import Config

from hookbox import config

_resource = None
_table = None


def resource():
    """The DynamoDB resource, created once per execution environment."""
    global _resource
    if _resource is None:
        sdk_config = Config(
            connect_timeout=config.SDK_CONNECT_TIMEOUT_S,
            read_timeout=config.SDK_READ_TIMEOUT_S,
            retries={"max_attempts": config.SDK_MAX_ATTEMPTS, "mode": "standard"},
        )
        _resource = boto3.resource("dynamodb", config=sdk_config)
    return _resource


def table():
    """The table, reused while the environment is warm."""
    global _table
    if _table is None:
        _table = resource().Table(config.table_name())
    return _table


def reset() -> None:
    """For tests: forget the cached resource and table."""
    global _resource, _table
    _resource = None
    _table = None
