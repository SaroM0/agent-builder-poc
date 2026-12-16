"""Run a compiled flow and translate Strands stream events into the builder's event protocol.

Events (all carry ``nodeId`` so the canvas can highlight what is running):

- ``agent_start`` / ``agent_end``   {nodeId}
- ``text``                          {nodeId, text}
- ``tool_call``                     {nodeId (tool node), agentNodeId, name, toolUseId, input}
- ``tool_result``                   {nodeId (tool node), agentNodeId, name, toolUseId, status, output}
- ``done``                          {output}
- ``error``                         {message}
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from app.runtime.compiler import CompiledFlow


def _decode(content: list[dict]) -> Any:
    values = []
    for c in content:
        if "json" in c:
            values.append(c["json"])
        elif "text" in c:
            try:
                values.append(json.loads(c["text"]))
            except ValueError:
                values.append(c["text"])
    return values[0] if len(values) == 1 else values


class _Translator:
    def __init__(self, flow: CompiledFlow) -> None:
        self.flow = flow
        self.tool_names: dict[str, str] = {}  # toolUseId -> tool name

    def tool_node(self, agent_id: str, name: str) -> str | None:
        return self.flow.tool_nodes.get((agent_id, name))

    def agent_event(self, ev: dict[str, Any], agent_id: str) -> list[tuple[str, dict]]:
        out: list[tuple[str, dict]] = []
        if isinstance(ev.get("data"), str) and "delta" in ev:
            out.append(("text", {"nodeId": agent_id, "text": ev["data"]}))
        message = ev.get("message")
        if isinstance(message, dict):
            for block in message.get("content", []):
                if "toolUse" in block and message.get("role") == "assistant":
                    use = block["toolUse"]
                    self.tool_names[use["toolUseId"]] = use["name"]
                    out.append(("tool_call", {
                        "nodeId": self.tool_node(agent_id, use["name"]),
                        "agentNodeId": agent_id,
                        "name": use["name"],
                        "toolUseId": use["toolUseId"],
                        "input": use.get("input", {}),
                    }))
                elif "toolResult" in block:
                    res = block["toolResult"]
                    name = self.tool_names.get(res["toolUseId"], "")
                    out.append(("tool_result", {
                        "nodeId": self.tool_node(agent_id, name),
                        "agentNodeId": agent_id,
                        "name": name,
                        "toolUseId": res["toolUseId"],
                        "status": res.get("status", "success"),
                        "output": _decode(res.get("content", [])),
                    }))
        return out


async def run_flow(flow: CompiledFlow, prompt: str) -> AsyncIterator[tuple[str, dict]]:
    """Yield ``(event_name, payload)``. Exceptions propagate; the caller turns them into ``error``."""
    tr = _Translator(flow)

    if flow.kind == "single":
        agent_id = flow.agent_ids[0]
        yield "agent_start", {"nodeId": agent_id}
        output = ""
        async for ev in flow.executor.stream_async(prompt):
            for item in tr.agent_event(ev, agent_id):
                yield item
            if "result" in ev:
                output = str(ev["result"]).strip()
        yield "agent_end", {"nodeId": agent_id}
        yield "done", {"output": output}
        return

    outputs: dict[str, str] = {}
    async for ev in flow.executor.stream_async(prompt):
        kind = ev.get("type")
        if kind == "multiagent_node_start":
            yield "agent_start", {"nodeId": ev["node_id"]}
        elif kind == "multiagent_node_stream":
            inner = ev.get("event", {})
            for item in tr.agent_event(inner, ev["node_id"]):
                yield item
            if "result" in inner:
                outputs[ev["node_id"]] = str(inner["result"]).strip()
        elif kind == "multiagent_node_stop":
            yield "agent_end", {"nodeId": ev["node_id"]}
        elif "result" in ev:
            result = ev["result"]
            status = getattr(getattr(result, "status", None), "value", str(getattr(result, "status", "")))
            if status and status.lower() == "failed":
                raise RuntimeError("graph execution failed")
    # Final answer = output of the last agent(s) that ran (sinks of the graph).
    sinks = [a for a in flow.agent_ids if a in outputs and not _has_agent_successor(flow, a)]
    final = "\n\n".join(outputs[a] for a in sinks) or "\n\n".join(outputs.values())
    yield "done", {"output": final, "outputs": outputs}


def _has_agent_successor(flow: CompiledFlow, agent_id: str) -> bool:
    graph = flow.executor
    return any(edge.from_node.node_id == agent_id for edge in getattr(graph, "edges", ()))
