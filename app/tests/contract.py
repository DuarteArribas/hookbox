"""Checks replies against docs/api/openapi.yaml (M4-7), so the code and the contract can't drift.

OpenAPI 3.1 schemas are JSON Schema 2020-12, so a standard validator checks them.
Every schema is reached through a JSON Pointer into the whole spec, so the
spec's own `#/components/...` references resolve.
"""

import json
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

_SPEC = yaml.safe_load((Path(__file__).parents[2] / "docs" / "api" / "openapi.yaml").read_text())
_BASE = "urn:hookbox-openapi"
_REGISTRY = Registry().with_resource(
    _BASE, Resource.from_contents(_SPEC, default_specification=DRAFT202012)
)


def _pointer(*parts: str) -> str:
    """A JSON Pointer: '~' and '/' inside a part are escaped (RFC 6901)."""
    return "/" + "/".join(part.replace("~", "~0").replace("/", "~1") for part in parts)


def _validate(instance, *parts: str) -> None:
    schema = {"$ref": f"{_BASE}#{_pointer(*parts)}"}
    Draft202012Validator(schema, registry=_REGISTRY).validate(instance)


def assert_schema(instance, name: str) -> None:
    """`instance` matches components/schemas/<name>."""
    _validate(instance, "components", "schemas", name)


def assert_response(reply: dict, path: str, method: str) -> None:
    """A Lambda reply matches the documented response for its status code."""
    status = str(reply["statusCode"])
    documented = _SPEC["paths"][path][method]["responses"]
    assert status in documented, f"{method.upper()} {path} doesn't document {status}"
    if status == "204":
        assert reply["body"] == ""
        return
    response = documented[status]
    if "$ref" in response:  # a shared response, e.g. NotFound
        response = _SPEC["components"]["responses"][response["$ref"].rsplit("/", 1)[1]]
    [media_type] = response["content"]
    assert reply["headers"]["content-type"] == media_type
    body = json.loads(reply["body"])
    if media_type == "application/problem+json":
        assert_schema(body, "Problem")
    else:
        _validate(body, "paths", path, method, "responses", status, "content", media_type, "schema")
