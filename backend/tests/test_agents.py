import pytest


def test_round_trip(client, sample):
    created = client.post("/api/agents", json=sample)
    assert created.status_code == 201, created.text
    saved = created.json()
    agent_id = saved["id"]
    assert agent_id.startswith("agt_")

    loaded = client.get(f"/api/agents/{agent_id}").json()
    assert loaded == saved
    assert {k: v for k, v in loaded.items() if k != "id"} == sample

    loaded["name"] = "Renombrado"
    loaded["ui"]["positions"]["n1"] = [10, 20]
    updated = client.put(f"/api/agents/{agent_id}", json=loaded)
    assert updated.status_code == 200
    assert client.get(f"/api/agents/{agent_id}").json() == loaded
    assert client.get("/api/agents").json()[0]["name"] == "Renombrado"

    assert client.delete(f"/api/agents/{agent_id}").status_code == 204
    assert client.get(f"/api/agents/{agent_id}").status_code == 404


def _issues(client, defn):
    res = client.post("/api/agents", json=defn)
    assert res.status_code == 422, res.text
    body = res.json()
    return [i["message"] for i in body.get("issues", [])] or [str(body)]


def test_rejects_unknown_type(client, sample):
    sample["nodes"][3]["version"] = 7
    assert any("unknown node type ideas.tag@7" in m for m in _issues(client, sample))


def test_rejects_invalid_config(client, sample):
    sample["nodes"][2]["config"] = {"limit": 500}
    msgs = _issues(client, sample)
    assert any("'challenge' is a required property" in m for m in msgs)
    assert any("limit" in m for m in msgs)


def test_rejects_cycle(client, sample):
    sample["nodes"].append({"id": "n5", "type": "agent.llm", "version": 1, "config": {"instructions": "x"}})
    sample["edges"] += [{"from": "n2:out", "to": "n5:in"}, {"from": "n5:out", "to": "n2:in"}]
    assert "the flow contains a cycle" in _issues(client, sample)


@pytest.mark.parametrize(
    "edge, expected",
    [
        ({"from": "n2:tools", "to": "n3:agent"}, "belong in the agent's `tools` list"),
        ({"from": "n2:tools", "to": "n1:in"}, "no input port"),
        ({"from": "n1:out", "to": "n3:agent"}, "cannot connect flow -> tool"),
        ({"from": "n1:out", "to": "n9:in"}, "missing node"),
    ],
)
def test_rejects_bad_edges(client, sample, edge, expected):
    sample["edges"].append(edge)
    assert any(expected in m for m in _issues(client, sample))


def test_rejects_bad_tool_attachments(client, sample):
    sample["nodes"][1]["tools"] = ["n3", "n1", "n404"]
    msgs = _issues(client, sample)
    assert any("is not a tool" in m for m in msgs)
    assert any("does not exist" in m for m in msgs)


def test_rejects_secret_shaped_credential(client, sample):
    sample["nodes"].append({"id": "n5", "type": "notify.email", "version": 1,
                            "config": {"to": "a@b.co", "credentialId": "hunter2-plaintext"}})
    assert any("credentialId" in m for m in _issues(client, sample))


def test_structure_errors(client, sample):
    sample["nodes"].append(dict(sample["nodes"][0]))
    assert client.post("/api/agents", json=sample).status_code == 422
