from app.catalog.tools.utility import safe_eval


def test_health_and_ping(client):
    assert client.get("/api/health").json()["status"] == "ok"
    reply = client.post("/api/ping-agent", json={"message": "hello", "model": "demo"}).json()["reply"]
    assert "hello" in reply


def test_list_is_light(client):
    body = client.get("/api/tools").json()
    assert body["catalogVersion"]
    types = {i["type"] for i in body["items"]}
    assert {"ideas.search", "ideas.tag", "ideas.summarize", "notify.email", "calculator", "current_time",
            "trigger.manual", "agent.llm"} <= types
    for item in body["items"]:
        assert "configSchema" not in item and "inputSchema" not in item


def test_detail_has_both_schemas(client):
    res = client.get("/api/tools/ideas.search@1")
    assert res.status_code == 200
    assert "immutable" in res.headers["cache-control"]
    detail = res.json()
    assert set(detail["configSchema"]["properties"]) == {"challenge", "limit"}
    # inputSchema comes from the Strands @tool: only what the LLM fills.
    assert detail["inputSchema"]["required"] == ["query"]
    assert set(detail["inputSchema"]["properties"]) == {"query"}
    assert detail["inputs"] == [{"id": "agent", "dataType": "tool", "multiple": False, "label": "agent"}]


def test_detail_errors(client):
    assert client.get("/api/tools/ideas.search@9").status_code == 404
    assert client.get("/api/tools/ideas.search").status_code == 400


def test_batch(client):
    body = client.post("/api/tools/batch", json={"types": ["ideas.search@1", "ideas.tag@1", "nope@1"]}).json()
    assert [i["type"] for i in body["items"]] == ["ideas.search", "ideas.tag"]
    assert body["missing"] == ["nope@1"]


def test_etag_304(client):
    first = client.get("/api/tools")
    etag = first.headers["etag"]
    again = client.get("/api/tools", headers={"If-None-Match": etag})
    assert again.status_code == 304
    assert client.get("/api/tools?q=x", headers={"If-None-Match": etag}).status_code == 200


def test_filters_and_pagination(client):
    ideas = client.get("/api/tools?category=Ideas").json()
    assert {i["type"] for i in ideas["items"]} == {"ideas.search", "ideas.tag", "ideas.summarize"}
    assert [i["type"] for i in client.get("/api/tools?q=calcul").json()["items"]] == ["calculator"]

    page1 = client.get("/api/tools?limit=3").json()
    assert len(page1["items"]) == 3 and page1["nextCursor"]
    seen = [i["type"] for i in page1["items"]]
    cursor = page1["nextCursor"]
    while cursor:
        page = client.get(f"/api/tools?limit=3&cursor={cursor}").json()
        seen += [i["type"] for i in page["items"]]
        cursor = page["nextCursor"]
    assert len(seen) == len(set(seen)) == page1["total"]


def test_safe_eval():
    assert safe_eval("(2 + 3) * sqrt(16)") == 20
    for bad in ["__import__('os')", "().__class__", "2 ** 1000", "open('x')"]:
        try:
            safe_eval(bad)
        except (ValueError, SyntaxError):
            continue
        raise AssertionError(f"accepted {bad!r}")
