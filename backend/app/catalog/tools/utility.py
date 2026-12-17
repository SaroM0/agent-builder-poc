"""Notification mock + utility tools.

``calculator`` and ``current_time`` were removed from ``strands-agents-tools`` in v0.9.0,
so the PoC ships small local versions instead of pinning an old release.
"""

from __future__ import annotations

import ast
import logging
import math
import operator
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from strands import tool

from app.catalog.registry import register

log = logging.getLogger("agent_builder.notify")

# Kept in memory so tests and the demo can inspect "sent" emails.
SENT_EMAILS: list[dict[str, Any]] = []


@register(
    type="notify.email",
    version=1,
    name="Send email",
    category="Notifications",
    icon="mail",
    description="Sends an email (mock: only logs it)",
    config_schema={
        "type": "object",
        "required": ["to"],
        "properties": {
            "to": {"type": "string", "title": "Recipient", "format": "email"},
            "credentialId": {
                "type": "string",
                "title": "SMTP credential",
                "description": "Reference to a credential, never the secret itself",
                "pattern": "^cred_[a-z0-9]+$",
                "default": "cred_demo",
            },
        },
    },
    demo_keywords=("email", "mail", "notify"),
)
def make_notify_email(config: dict[str, Any]):
    @tool(name="notify_email")
    def send_email(subject: str, body: str) -> dict:
        """Send an email to the configured recipient.

        Args:
            subject: Email subject.
            body: Plain-text email body.
        """
        msg = {"to": config.get("to"), "subject": subject, "body": body, "credentialId": config.get("credentialId")}
        SENT_EMAILS.append(msg)
        log.info("mock email sent: %s", msg)
        return {"status": "sent", "to": msg["to"]}

    return send_email


_BIN_OPS = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow,
}
_UNARY_OPS = {ast.UAdd: operator.pos, ast.USub: operator.neg}
_FUNCS = {"sqrt": math.sqrt, "log": math.log, "sin": math.sin, "cos": math.cos, "abs": abs, "round": round}
_CONSTS = {"pi": math.pi, "e": math.e}


def safe_eval(expression: str) -> float:
    """Evaluate arithmetic with an AST allowlist (no names, attributes or calls outside _FUNCS)."""

    def ev(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return ev(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in _BIN_OPS:
            if isinstance(node.op, ast.Pow) and abs(ev(node.right)) > 100:
                raise ValueError("exponent too large")
            return _BIN_OPS[type(node.op)](ev(node.left), ev(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
            return _UNARY_OPS[type(node.op)](ev(node.operand))
        if isinstance(node, ast.Name) and node.id in _CONSTS:
            return _CONSTS[node.id]
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS and not node.keywords:
            return _FUNCS[node.func.id](*(ev(a) for a in node.args))
        raise ValueError(f"unsupported expression element: {type(node).__name__}")

    if len(expression) > 500:
        raise ValueError("expression too long")
    return ev(ast.parse(expression, mode="eval"))


@register(
    type="calculator",
    version=1,
    name="Calculator",
    category="Utilities",
    icon="calculate",
    description="Evaluates arithmetic expressions",
    config_schema={
        "type": "object",
        "properties": {
            "precision": {"type": "integer", "title": "Decimals", "minimum": 0, "maximum": 12, "default": 4},
        },
    },
    demo_keywords=("calculat", "compute"),
)
def make_calculator(config: dict[str, Any]):
    precision = config["precision"]

    @tool(name="calculator")
    def calculator(expression: str) -> dict:
        """Evaluate an arithmetic expression, e.g. "(2 + 3) * sqrt(16)".

        Args:
            expression: Numbers, + - * / // % **, parentheses, pi, e, sqrt, log, sin, cos, abs, round.
        """
        try:
            value = safe_eval(expression)
        except (ValueError, SyntaxError, ZeroDivisionError, OverflowError) as exc:
            return {"expression": expression, "error": str(exc)}
        return {"expression": expression, "result": round(value, precision)}

    return calculator


@register(
    type="current_time",
    version=1,
    name="Current time",
    category="Utilities",
    icon="schedule",
    description="Returns the current date and time in a timezone",
    config_schema={
        "type": "object",
        "properties": {
            "timezone": {"type": "string", "title": "Timezone", "default": "UTC"},
        },
    },
    demo_keywords=("time", "date", "today"),
)
def make_current_time(config: dict[str, Any]):
    default_tz = config["timezone"]

    @tool(name="current_time")
    def current_time(timezone: str | None = None) -> str:
        """Return the current date and time in ISO 8601 format.

        Args:
            timezone: Optional IANA timezone (e.g. "Europe/Madrid"); defaults to the configured one.
        """
        try:
            tz = ZoneInfo(timezone or default_tz)
        except (ZoneInfoNotFoundError, ValueError):
            tz = ZoneInfo("UTC")
        return datetime.now(tz).isoformat(timespec="seconds")

    return current_time
