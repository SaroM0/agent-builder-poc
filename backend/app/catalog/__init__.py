"""Catalog: importing this package registers every built-in node and tool."""

from app.catalog import builtin  # noqa: F401
from app.catalog.registry import registry
from app.catalog.tools import ideas, utility  # noqa: F401

__all__ = ["registry"]
