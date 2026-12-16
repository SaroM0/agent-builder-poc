"""Tool / node registry.

Each entry exposes two schemas:

- ``config_schema``: filled by the *user* in the builder panel and saved in the agent JSON.
- ``input_schema``: filled by the *LLM* at runtime. It is not written by hand: it is taken from
  the Strands ``@tool`` that the factory returns, so UI and runtime cannot drift apart.

A factory receives the node config and returns a Strands tool whose closure captures that
config, so the LLM only sees the remaining arguments.
"""

from __future__ import annotations

import copy
import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cached_property
from typing import Any

from app.schemas import NodeKind, Port, ToolDetail, ToolSummary

ToolFactory = Callable[[dict[str, Any]], Any]

TOOL_INPUT_PORT = Port(id="agent", data_type="tool", label="agent")


@dataclass(frozen=True)
class RegisteredNode:
    type: str
    version: int
    kind: NodeKind
    name: str
    category: str
    icon: str
    description: str
    config_schema: dict[str, Any]
    factory: ToolFactory | None = None
    inputs: tuple[Port, ...] = ()
    outputs: tuple[Port, ...] = ()
    # Only used by the offline demo model to decide when to call the tool.
    demo_keywords: tuple[str, ...] = field(default=(), compare=False)

    @property
    def ref(self) -> str:
        return f"{self.type}@{self.version}"

    def build_tool(self, config: dict[str, Any]) -> Any:
        if self.factory is None:
            raise TypeError(f"{self.ref} is not a tool")
        return self.factory(apply_defaults(self.config_schema, config))

    @cached_property
    def input_schema(self) -> dict[str, Any] | None:
        if self.factory is None:
            return None
        spec = self.build_tool({}).tool_spec
        return spec["inputSchema"]["json"]

    @cached_property
    def tool_name(self) -> str | None:
        return None if self.factory is None else self.build_tool({}).tool_name

    def summary(self) -> ToolSummary:
        return ToolSummary(
            type=self.type,
            version=self.version,
            kind=self.kind,
            name=self.name,
            category=self.category,
            icon=self.icon,
            description=self.description,
        )

    def detail(self) -> ToolDetail:
        return ToolDetail(
            **self.summary().model_dump(),
            config_schema=self.config_schema,
            input_schema=self.input_schema,
            inputs=list(self.inputs),
            outputs=list(self.outputs),
        )


def apply_defaults(schema: dict[str, Any], config: dict[str, Any]) -> dict[str, Any]:
    """Fill top-level ``default`` values from a JSON Schema into a copy of ``config``."""
    result = copy.deepcopy(config)
    for key, prop in schema.get("properties", {}).items():
        if key not in result and "default" in prop:
            result[key] = copy.deepcopy(prop["default"])
    return result


class Registry:
    def __init__(self) -> None:
        self._nodes: dict[str, RegisteredNode] = {}

    def add(self, node: RegisteredNode) -> RegisteredNode:
        if node.ref in self._nodes:
            raise ValueError(f"{node.ref} already registered")
        self._nodes[node.ref] = node
        self.__dict__.pop("catalog_version", None)
        return node

    def register(
        self,
        *,
        type: str,
        version: int,
        name: str,
        category: str,
        icon: str,
        description: str,
        config_schema: dict[str, Any] | None = None,
        demo_keywords: tuple[str, ...] = (),
    ) -> Callable[[ToolFactory], ToolFactory]:
        """Decorator for tool factories (``kind="tool"``)."""

        def decorator(factory: ToolFactory) -> ToolFactory:
            self.add(
                RegisteredNode(
                    type=type,
                    version=version,
                    kind="tool",
                    name=name,
                    category=category,
                    icon=icon,
                    description=description,
                    config_schema=config_schema or {"type": "object", "properties": {}},
                    factory=factory,
                    inputs=(TOOL_INPUT_PORT,),
                    outputs=(),
                    demo_keywords=demo_keywords,
                )
            )
            return factory

        return decorator

    def get(self, ref: str) -> RegisteredNode | None:
        return self._nodes.get(ref)

    def resolve(self, type: str, version: int) -> RegisteredNode | None:
        return self._nodes.get(f"{type}@{version}")

    def all(self) -> list[RegisteredNode]:
        return sorted(self._nodes.values(), key=lambda n: (n.category, n.name, n.version))

    @cached_property
    def catalog_version(self) -> str:
        payload = [n.detail().model_dump(by_alias=True, mode="json") for n in self.all()]
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:10]


registry = Registry()
register = registry.register
