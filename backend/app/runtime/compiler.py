"""AgentDefinition JSON -> Strands ``Agent`` (one agent) or ``Graph`` (several agents).

This module and ``runner.py`` are the only places that know about Strands' agent API.
"""

from __future__ import annotations

from collections import defaultdict, deque
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from strands import Agent
from strands.models import Model
from strands.multiagent import GraphBuilder
from strands.multiagent.graph import Graph

from app.agents.validation import validate_definition
from app.catalog import registry
from app.catalog.registry import apply_defaults
from app.runtime.models import build_model
from app.schemas import AgentDefinition, NodeDef, ValidationIssue

# (agent node, merged agent config, {tool_name: demo keywords}) -> Model
ModelFactory = Callable[[NodeDef, dict[str, Any], dict[str, tuple[str, ...]]], Model]


class CompileError(Exception):
    def __init__(self, issues: list[ValidationIssue]) -> None:
        super().__init__("; ".join(i.message for i in issues))
        self.issues = issues


@dataclass
class CompiledFlow:
    executor: Agent | Graph
    kind: Literal["single", "graph"]
    agent_ids: list[str]
    entry_ids: list[str]
    # (agent node id, tool name the LLM sees) -> tool node id on the canvas
    tool_nodes: dict[tuple[str, str], str] = field(default_factory=dict)


def _default_model_factory(node: NodeDef, config: dict[str, Any], keywords: dict[str, tuple[str, ...]]) -> Model:
    return build_model(config["model"], temperature=config.get("temperature"), demo_keywords=keywords)


def compile_definition(defn: AgentDefinition, model_factory: ModelFactory | None = None) -> CompiledFlow:
    issues = validate_definition(defn)
    if issues:
        raise CompileError(issues)
    model_factory = model_factory or _default_model_factory

    nodes = {n.id: n for n in defn.nodes}
    kinds = {n.id: registry.resolve(n.type, n.version).kind for n in defn.nodes}
    flow: dict[str, list[str]] = defaultdict(list)
    for edge in defn.edges:
        flow[edge.source[0]].append(edge.target[0])

    triggers = [nid for nid, k in kinds.items() if k == "trigger"]
    if len(triggers) != 1:
        raise CompileError([ValidationIssue(message="the flow needs exactly one trigger")])
    trigger = triggers[0]

    entry_ids = [nid for nid in flow[trigger] if kinds[nid] == "agent"]
    if not entry_ids:
        raise CompileError([ValidationIssue(node_id=trigger, message="the trigger is not connected to an agent")])

    # Only agents reachable from the trigger take part in the run.
    agent_ids: list[str] = []
    queue, seen = deque(entry_ids), set(entry_ids)
    while queue:
        nid = queue.popleft()
        agent_ids.append(nid)
        for nxt in flow[nid]:
            if nxt not in seen and kinds[nxt] == "agent":
                seen.add(nxt)
                queue.append(nxt)

    agents: dict[str, Agent] = {}
    tool_nodes: dict[tuple[str, str], str] = {}
    for aid in agent_ids:
        node = nodes[aid]
        spec = registry.resolve(node.type, node.version)
        config = apply_defaults(spec.config_schema, node.config)
        tools, keywords = [], {}
        for tool_id in node.tools or []:
            tool_node = nodes[tool_id]
            tool_spec = registry.resolve(tool_node.type, tool_node.version)
            built = tool_spec.build_tool(tool_node.config)
            tools.append(built)
            keywords[built.tool_name] = tool_spec.demo_keywords
            tool_nodes[(aid, built.tool_name)] = tool_id
        agents[aid] = Agent(
            model=model_factory(node, config, keywords),
            system_prompt=config["instructions"],
            tools=tools,
            name=aid,
            agent_id=aid,
            callback_handler=None,
        )

    if len(agent_ids) == 1:
        return CompiledFlow(agents[agent_ids[0]], "single", agent_ids, entry_ids, tool_nodes)

    builder = GraphBuilder()
    for aid in agent_ids:
        builder.add_node(agents[aid], aid)
    for src in agent_ids:
        for dst in flow[src]:
            if dst in agents:
                builder.add_edge(src, dst)
    for aid in entry_ids:
        builder.set_entry_point(aid)
    builder.set_max_node_executions(len(agent_ids) * 2)
    builder.set_execution_timeout(300)
    return CompiledFlow(builder.build(), "graph", agent_ids, entry_ids, tool_nodes)
