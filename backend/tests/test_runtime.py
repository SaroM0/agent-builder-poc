import json

import pytest

from app.catalog.tools.utility import SENT_EMAILS
from app.runtime.compiler import CompileError, compile_definition
from app.runtime.fake_models import ScriptedModel
from app.runtime.runner import run_flow
from app.schemas import AgentDefinition


def scripted(turns_by_agent):
    models = {}

    def factory(node, config, keywords):
        models[node.id] = ScriptedModel(turns_by_agent[node.id])
        return models[node.id]

    return factory, models


async def collect(flow, prompt):
    return [(name, payload) async for name, payload in run_flow(flow, prompt)]


async def test_compile_binds_config_and_hides_it_from_llm(sample):
    sample["nodes"][2]["config"]["limit"] = 2
    factory, models = scripted({"n2": [
        {"tool": "ideas_search", "input": {"query": "energía"}},
        "ok",
    ]})
    flow = compile_definition(AgentDefinition.model_validate(sample), model_factory=factory)
    assert flow.kind == "single"
    assert flow.tool_nodes == {("n2", "ideas_search"): "n3", ("n2", "ideas_tag"): "n4"}

    events = await collect(flow, "busca")
    first_call = models["n2"].calls[0]
    assert first_call["system_prompt"] == "Clasifica la idea y detecta duplicados"
    search_spec = next(s for s in first_call["tool_specs"] if s["name"] == "ideas_search")
    assert set(search_spec["inputSchema"]["json"]["properties"]) == {"query"}  # no challenge/limit

    result = next(p for n, p in events if n == "tool_result")
    assert result["nodeId"] == "n3" and result["agentNodeId"] == "n2"
    assert len(result["output"]) == 2  # limit from config was applied
    assert {i["id"] for i in result["output"]} <= {"idea-1", "idea-2", "idea-3", "idea-4", "idea-7"}  # challenge c9
    assert events[-1] == ("done", {"output": "ok"})


async def test_event_order_and_text(sample):
    factory, _ = scripted({"n2": [["Voy a buscar. ", {"tool": "ideas_search", "input": {"query": "solar"}}], "Hecho"]})
    flow = compile_definition(AgentDefinition.model_validate(sample), model_factory=factory)
    events = await collect(flow, "x")
    names = [n for n, _ in events if n != "text"]
    assert names == ["agent_start", "tool_call", "tool_result", "agent_end", "done"]
    text = "".join(p["text"] for n, p in events if n == "text")
    assert text == "Voy a buscar. Hecho"
    call = next(p for n, p in events if n == "tool_call")
    assert call == {**call, "nodeId": "n3", "name": "ideas_search", "input": {"query": "solar"}}


async def test_multi_agent_graph(sample):
    sample["nodes"][1]["tools"] = ["n3"]
    sample["nodes"].append({"id": "n5", "type": "agent.llm", "version": 1,
                            "config": {"instructions": "Etiqueta"}, "tools": ["n4"]})
    sample["edges"].append({"from": "n2:out", "to": "n5:in"})
    factory, models = scripted({
        "n2": [{"tool": "ideas_search", "input": {"query": "energía"}}, "Encontré idea-1"],
        "n5": [{"tool": "ideas_tag", "input": {"idea_ids": ["idea-1"]}}, "Etiquetada"],
    })
    flow = compile_definition(AgentDefinition.model_validate(sample), model_factory=factory)
    assert flow.kind == "graph" and flow.entry_ids == ["n2"]
    events = await collect(flow, "busca y etiqueta")
    starts = [p["nodeId"] for n, p in events if n == "agent_start"]
    assert starts == ["n2", "n5"]
    calls = [(p["agentNodeId"], p["nodeId"]) for n, p in events if n == "tool_call"]
    assert calls == [("n2", "n3"), ("n5", "n4")]
    assert events[-1][1]["output"] == "Etiquetada"
    # The downstream agent receives the upstream output.
    downstream_input = json.dumps(models["n5"].calls[0]["messages"], ensure_ascii=False)
    assert "Encontré idea-1" in downstream_input


def test_compile_requires_trigger_connection(sample):
    sample["edges"] = []
    with pytest.raises(CompileError, match="not connected to an agent"):
        compile_definition(AgentDefinition.model_validate(sample))


def _sse(text: str) -> list[tuple[str, dict]]:
    out, event = [], None
    for line in text.splitlines():
        if line.startswith("event:"):
            event = line.split(":", 1)[1].strip()
        elif line.startswith("data:") and event:
            out.append((event, json.loads(line.split(":", 1)[1])))
    return out


def test_run_endpoint_with_demo_model(client, sample):
    sample["nodes"][1]["tools"] = ["n3", "n4", "n5"]
    sample["nodes"].append({"id": "n5", "type": "notify.email", "version": 1, "config": {"to": "team@example.com"}})
    agent_id = client.post("/api/agents", json=sample).json()["id"]
    SENT_EMAILS.clear()

    with client.stream("POST", f"/api/agents/{agent_id}/run",
                       json={"input": "Busca ideas sobre energía y etiquétalas"}) as res:
        assert res.status_code == 200
        events = _sse(res.read().decode())

    names = [n for n, _ in events]
    assert names[0] == "run" and names[-1] == "done"
    calls = [p for n, p in events if n == "tool_call"]
    assert [(c["name"], c["nodeId"]) for c in calls] == [("ideas_search", "n3"), ("ideas_tag", "n4")]
    assert calls[0]["input"] == {"query": "energía"}
    tagged = next(p for n, p in events if n == "tool_result" and p["name"] == "ideas_tag")["output"]
    assert all("energía" in t["tags"] for t in tagged)
    assert not SENT_EMAILS  # not requested in the prompt -> the demo model does not call it

    runs = client.get(f"/api/agents/{agent_id}/runs").json()
    assert runs[0]["status"] == "done"
    assert runs[0]["input"] == "Busca ideas sobre energía y etiquétalas"
    assert [c["name"] for c in runs[0]["toolCalls"]] == ["ideas_search", "ideas_tag"]
    assert runs[0]["output"].startswith("Listo")


def test_run_endpoint_rejects_unrunnable(client, sample):
    sample["edges"] = []
    agent_id = client.post("/api/agents", json=sample).json()["id"]
    res = client.post(f"/api/agents/{agent_id}/run", json={"input": "hola"})
    assert res.status_code == 422
