"""Pydantic models for the public JSON contracts (catalog + agent definition).

Everything on the wire is camelCase; Python code uses snake_case via aliases.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

NodeKind = Literal["trigger", "agent", "tool"]
DataType = Literal["flow", "tool"]

SCHEMA_VERSION = 1


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


# --------------------------------------------------------------------------- catalog


class Port(ApiModel):
    id: str
    data_type: DataType
    multiple: bool = False
    label: str | None = None


class ToolSummary(ApiModel):
    """Light-weight item for the palette: no schemas."""

    type: str
    version: int
    kind: NodeKind
    name: str
    category: str
    icon: str
    description: str


class ToolDetail(ToolSummary):
    config_schema: dict[str, Any]
    input_schema: dict[str, Any] | None = None
    inputs: list[Port] = []
    outputs: list[Port] = []


class ToolList(ApiModel):
    catalog_version: str
    items: list[ToolSummary]
    next_cursor: str | None = None
    total: int


class BatchRequest(ApiModel):
    types: list[str] = Field(max_length=200)


class BatchResponse(ApiModel):
    items: list[ToolDetail]
    missing: list[str] = []


# --------------------------------------------------------------------------- agent definition


class NodeDef(ApiModel):
    id: str = Field(min_length=1, max_length=64)
    type: str
    version: int = Field(ge=1)
    config: dict[str, Any] = {}
    # Only for agent nodes: ids of the tool nodes hooked to the agent's `tools` port.
    tools: list[str] | None = None


class EdgeDef(ApiModel):
    from_: str = Field(alias="from", pattern=r"^[^:]+:[^:]+$")
    to: str = Field(pattern=r"^[^:]+:[^:]+$")

    @property
    def source(self) -> tuple[str, str]:
        node, port = self.from_.split(":")
        return node, port

    @property
    def target(self) -> tuple[str, str]:
        node, port = self.to.split(":")
        return node, port


class UiDef(ApiModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="allow")

    positions: dict[str, tuple[float, float]] = {}


class AgentDefinition(ApiModel):
    schema_version: Literal[1] = SCHEMA_VERSION
    id: str | None = None
    name: str = Field(min_length=1, max_length=200)
    nodes: list[NodeDef]
    edges: list[EdgeDef] = []
    ui: UiDef = UiDef()

    @field_validator("nodes")
    @classmethod
    def unique_node_ids(cls, nodes: list[NodeDef]) -> list[NodeDef]:
        seen: set[str] = set()
        for n in nodes:
            if n.id in seen:
                raise ValueError(f"duplicate node id {n.id!r}")
            seen.add(n.id)
        return nodes

    def dump(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="json", exclude_none=True)


class AgentSummary(ApiModel):
    id: str
    name: str
    updated_at: str


class ValidationIssue(ApiModel):
    node_id: str | None = None
    message: str


# --------------------------------------------------------------------------- runs


class RunRequest(ApiModel):
    input: str = Field(min_length=1, max_length=20_000)


class PingRequest(ApiModel):
    message: str = "Hello"
    model: str = "default"


class RunRecord(ApiModel):
    id: str
    agent_id: str
    status: str
    input: str
    output: str | None
    tool_calls: list[dict[str, Any]]
    error: str | None
    created_at: str
    finished_at: str | None
