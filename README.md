# Agent Builder PoC

Proof of concept of a visual agent builder in the style of n8n/Zapier: **Angular 21** (standalone +
signals, Foblex Flow, ngx-formly) on the frontend and **Python + FastAPI + Strands Agents** on the
backend.

![demo](docs/demo.gif)

It runs without API keys. The default model is `demo`: a deterministic, offline model that speaks the
Strands streaming protocol and picks the attached tools by keywords in the prompt. The real Strands loop
(tool calls, messages, Graph) runs exactly as it would with Bedrock, Anthropic or Ollama.

## Quick start

Requirements: Python 3.12 + [uv](https://docs.astral.sh/uv/), Node 20.19+ (tested with 22).

```bash
cd backend && uv sync && cd ..
cd frontend && npm install && cd ..
./dev.sh               # backend :8000 + frontend :4200 (proxy /api → :8000)
```

Open http://localhost:4200 (port 8000 is only the API; its root redirects to `/docs`). Under
**Examples…** load *Idea triage*, open the **Test** tab and type "Search ideas about energy and tag them".

### Using a real LLM

| `MODEL_PROVIDER` | Variables |
|---|---|
| `demo` (default) | — |
| `anthropic` | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL_ID` (default `claude-sonnet-5-5`) |
| `bedrock` | AWS credentials, `AWS_REGION`, optional `BEDROCK_MODEL_ID` |
| `ollama` | `OLLAMA_HOST` (default `http://localhost:11434`), `OLLAMA_MODEL_ID` |

`MODEL_PROVIDER` sets what `"model": "default"` resolves to in an `agent.llm` node. Each node can also
pick a provider explicitly in the config panel. Other variables: `DATABASE_URL` (default
`backend/agent_builder.db`), `CORS_ORIGINS`, `MODEL_MAX_TOKENS`.

## Tests

```bash
cd backend && uv run pytest              # 25 tests: catalog, CRUD/validation, compiler, runtime, SSE
cd frontend && npx ng test --watch=false # 12 tests (Vitest): serializer round-trip, store, SSE
cd frontend && npx playwright test       # e2e in Chrome: build, save, reload and run; multi-agent
```

The e2e suite starts its own backend (:8100, temporary SQLite) and its own `ng serve` (:4300). It uses
the locally installed Google Chrome (`channel: 'chrome'`), so no browser download is needed.
`node frontend/e2e/record-demo.mjs` regenerates `docs/demo.gif` (needs the `dev.sh` servers and
`ffmpeg`).

## Layout

```
backend/app/
  main.py               FastAPI: /api/health, /api/ping-agent, routers
  schemas.py            Pydantic contracts (camelCase on the wire)
  config.py             Settings from environment variables
  db.py                 SQLModel: agents and runs tables
  catalog/
    registry.py         @register, RegisteredNode, catalogVersion
    builtin.py          trigger.manual, agent.llm
    tools/              ideas.search|tag|summarize, notify.email, calculator, current_time
    api.py              GET /api/tools, GET /api/tools/{type}@{version}, POST /api/tools/batch
  agents/
    validation.py       semantic validation (jsonschema, ports, cycles, catalog)
    api.py              CRUD /api/agents + POST /api/agents/{id}/run (SSE) + /runs
  runtime/              the only code that knows the Strands agent API
    compiler.py         JSON → Agent (one agent) or GraphBuilder (several)
    runner.py           Strands events → text / tool_call / tool_result / agent_start|end / done / error
    models.py           profile → BedrockModel / AnthropicModel / OllamaModel / DemoModel
    fake_models.py      DemoModel (offline demo) and ScriptedModel (tests)
frontend/src/app/
  core/                 ApiService, ToolCatalogService (signals + type@version cache), SSE
  builder/              palette, Foblex canvas, Formly panel, GraphStore, serializer
  runner/               test panel (SSE chat) + RunStateService (live highlighting)
```

## Design

**`configSchema` vs `inputSchema`.** Each registered tool is a *factory*. It receives the user's config
and returns a Strands `@tool` whose closure captures that config. The `inputSchema` (what the LLM fills)
is not written by hand: it comes from the `tool_spec` Strands generates, so the UI and the runtime cannot
drift apart. Example: `ideas.search` has `configSchema = {challenge, limit}` and `inputSchema = {query}`.

**Ports and connections.** A Foblex connector id is `nodeId:portId`, the same format as
`edges[].from/to`. `flow` ports (`out → in`) become `edges`. `tool` ports (`agent.tools → tool.agent`)
are stored as `tools: [...]` on the agent node. Connections are validated by `dataType` on the canvas
(`fCanBeConnectedTo`), in the `GraphStore` (multiplicity, cycles), and again on the server.

**Saved definition.** Uses the plan's format: `schemaVersion`, `nodes` with `type`+`version`, `edges`
and `ui.positions` kept apart from the logic. Secrets go by reference (`credentialId`, validated with
`pattern: ^cred_…`). On the server, Pydantic validates the structure and `jsonschema` validates each
`config` against its `configSchema`. It also checks that there are no cycles, that ports exist and that
every `type@version` is in the catalog.

**Runtime.** A single agent reachable from the trigger compiles to `Agent(...)`. Several agents compile
to a `strands.multiagent` `Graph` (one node per agent, `agent → agent` edges, entry point = the agent
connected to the trigger). SSE events carry the canvas `nodeId` of the agent and of the tool, for live
highlighting. Every run is stored in the `runs` table (input, tool calls with input/output, output,
status) and can be read at `GET /api/agents/{id}/runs`.

**Scalable catalog.** The list is light (no schemas) and returns `ETag` + `Cache-Control: no-cache`, so
the browser revalidates with `If-None-Match` and gets a 304. It supports `?q=`, `?category=`, `?kind=`
and `cursor` pagination. The `type@version` detail is served with `Cache-Control: immutable`. Opening a
saved agent fetches the details in one batch (`/batch`). Responses are gzipped.

## Deviations from the plan

- **`calculator` and `current_time` are local.** `strands-agents-tools` 0.9.0 removed both tools.
  Instead of pinning an old release, the PoC implements them in `catalog/tools/utility.py`: the
  calculator uses an AST allowlist and the clock uses `zoneinfo`. So there is no dependency on
  `strands-agents-tools`.
- **Pinned versions:** `strands-agents[anthropic,ollama]==1.70.0`, FastAPI 0.168, Angular 21.2,
  `@foblex/flow` 19.5, `@ngx-formly` 10.1. The frontend uses `legacy-peer-deps` (`frontend/.npmrc`)
  because of an npm 10 bug when resolving Vitest's optional peers.
- **An agent's `in` port accepts several connections** (fan-in in the Graph).
- **Icons:** the catalog uses Material Symbol names and the frontend renders them as emoji, so no icon
  font or CDN is needed.

## Not done / out of scope

- Filtering the catalog by permissions (and re-checking at runtime).
- Shared `$ref` schemas and dynamic `x-options-source` options.
- `{{ }}` expressions to map data between nodes. For now the LLM passes the data (agent + tools model).
- A "tool search" pattern for agents with access to many tools.
- Only tested with the `demo` model. The real providers are wired in but were not run in this PoC for
  lack of credentials.
