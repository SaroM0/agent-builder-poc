"""Server-side validation of an AgentDefinition beyond its Pydantic structure."""

from __future__ import annotations

from collections import defaultdict

from jsonschema import Draft202012Validator

from app.catalog import registry
from app.catalog.registry import RegisteredNode
from app.schemas import AgentDefinition, ValidationIssue

_FORMAT_CHECKER = Draft202012Validator.FORMAT_CHECKER


def validate_config(node: RegisteredNode, config: dict) -> list[str]:
    validator = Draft202012Validator(node.config_schema, format_checker=_FORMAT_CHECKER)
    messages = []
    for err in sorted(validator.iter_errors(config), key=lambda e: list(e.path)):
        where = ".".join(str(p) for p in err.path)
        messages.append(f"{where}: {err.message}" if where else err.message)
    return messages


def validate_definition(defn: AgentDefinition) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []

    def add(message: str, node_id: str | None = None) -> None:
        issues.append(ValidationIssue(node_id=node_id, message=message))

    resolved: dict[str, RegisteredNode] = {}
    for node in defn.nodes:
        spec = registry.resolve(node.type, node.version)
        if spec is None:
            add(f"unknown node type {node.type}@{node.version}", node.id)
            continue
        resolved[node.id] = spec
        for msg in validate_config(spec, node.config):
            add(f"config: {msg}", node.id)

    by_id = {n.id: n for n in defn.nodes}

    # --- tool attachments (agent.tools) -----------------------------------
    owner: dict[str, str] = {}
    for node in defn.nodes:
        spec = resolved.get(node.id)
        if node.tools is None:
            continue
        if spec is not None and spec.kind != "agent":
            add("only agent nodes can have tools", node.id)
            continue
        names: set[str] = set()
        for tool_id in node.tools:
            tool_spec = resolved.get(tool_id)
            if tool_id not in by_id:
                add(f"tool {tool_id!r} does not exist", node.id)
            elif tool_spec is None:
                continue  # already reported as unknown type
            elif tool_spec.kind != "tool":
                add(f"node {tool_id!r} is not a tool", node.id)
            elif tool_id in owner:
                add(f"tool {tool_id!r} is already attached to {owner[tool_id]!r}", node.id)
            elif tool_spec.tool_name in names:
                add(f"two tools named {tool_spec.tool_name!r} on the same agent", node.id)
            else:
                owner[tool_id] = node.id
                names.add(tool_spec.tool_name)

    # --- flow edges ---------------------------------------------------------
    graph: dict[str, list[str]] = defaultdict(list)
    seen_edges: set[tuple[str, str]] = set()
    for edge in defn.edges:
        (src, src_port), (dst, dst_port) = edge.source, edge.target
        key = (edge.from_, edge.to)
        if key in seen_edges:
            add(f"duplicate edge {edge.from_} -> {edge.to}")
            continue
        seen_edges.add(key)
        if src not in by_id or dst not in by_id:
            add(f"edge {edge.from_} -> {edge.to} references a missing node")
            continue
        if src == dst:
            add("a node cannot connect to itself", src)
            continue
        if src not in resolved or dst not in resolved:
            continue
        out_port = next((p for p in resolved[src].outputs if p.id == src_port), None)
        in_port = next((p for p in resolved[dst].inputs if p.id == dst_port), None)
        if out_port is None:
            add(f"node has no output port {src_port!r}", src)
        elif in_port is None:
            add(f"node has no input port {dst_port!r}", dst)
        elif out_port.data_type != in_port.data_type:
            add(f"cannot connect {out_port.data_type} -> {in_port.data_type}", dst)
        elif out_port.data_type == "tool":
            add("tool connections belong in the agent's `tools` list, not in `edges`", src)
        else:
            graph[src].append(dst)

    if _has_cycle(graph):
        add("the flow contains a cycle")

    unknown_positions = set(defn.ui.positions) - set(by_id)
    if unknown_positions:
        add(f"ui.positions references unknown nodes: {sorted(unknown_positions)}")

    return issues


def _has_cycle(graph: dict[str, list[str]]) -> bool:
    WHITE, GREY, BLACK = 0, 1, 2
    color: dict[str, int] = defaultdict(int)

    def visit(n: str) -> bool:
        color[n] = GREY
        for m in graph.get(n, []):
            if color[m] == GREY or (color[m] == WHITE and visit(m)):
                return True
        color[n] = BLACK
        return False

    return any(color[n] == WHITE and visit(n) for n in list(graph))
