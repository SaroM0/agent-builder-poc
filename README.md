# Agent Builder PoC

Prueba de concepto de un builder visual de agentes, estilo n8n/Zapier: **Angular 21**
(standalone + signals, Foblex Flow, ngx-formly) en el frontend y **Python + FastAPI + Strands Agents**
en el backend.

![demo](docs/demo.gif)

Funciona sin claves de API: el modelo por defecto es `demo`, un modelo determinista y offline que
implementa el protocolo de streaming de Strands. Elige las herramientas conectadas según palabras
clave del prompt. Así, el loop real de Strands (tool calls, mensajes, Graph) corre igual que con
Bedrock, Anthropic u Ollama.

## Arranque rápido

Requisitos: Python 3.12 + [uv](https://docs.astral.sh/uv/), Node 20.19+ (probado con 22).

```bash
cd backend && uv sync && cd ..
cd frontend && npm install && cd ..
./dev.sh               # backend :8000 + frontend :4200 (proxy /api → :8000)
```

Abre http://localhost:4200. En **Ejemplos…** carga *Triage de ideas*, ve a **Prueba** y escribe
«Busca ideas sobre energía y etiquétalas».

### Usar un LLM real

| `MODEL_PROVIDER` | Variables |
|---|---|
| `demo` (por defecto) | — |
| `anthropic` | `ANTHROPIC_API_KEY`, opcional `ANTHROPIC_MODEL_ID` (por defecto `claude-sonnet-5-5`) |
| `bedrock` | credenciales AWS, `AWS_REGION`, opcional `BEDROCK_MODEL_ID` |
| `ollama` | `OLLAMA_HOST` (por defecto `http://localhost:11434`), `OLLAMA_MODEL_ID` |

`MODEL_PROVIDER` define a qué resuelve `"model": "default"` en un nodo `agent.llm`. Cada nodo también
puede fijar el proveedor explícitamente desde el panel de configuración. Otras variables:
`DATABASE_URL` (por defecto `backend/agent_builder.db`), `CORS_ORIGINS`, `MODEL_MAX_TOKENS`.

## Tests

```bash
cd backend && uv run pytest              # 25 tests: catálogo, CRUD/validación, compilador, runtime, SSE
cd frontend && npx ng test --watch=false # 12 tests (Vitest): serializador round-trip, store, SSE
cd frontend && npx playwright test       # e2e en Chrome: arma, guarda, recarga y ejecuta; multi-agente
```

El e2e levanta su propio backend (:8100, SQLite temporal) y su propio `ng serve` (:4300). Usa el
Google Chrome instalado (`channel: 'chrome'`), así que no descarga navegadores.
`node frontend/e2e/record-demo.mjs` regenera `docs/demo.gif` (necesita los servidores de `dev.sh`
y `ffmpeg`).

## Estructura

```
backend/app/
  main.py               FastAPI: /api/health, /api/ping-agent, routers
  schemas.py            Contratos Pydantic (camelCase en el wire)
  config.py             Settings por variables de entorno
  db.py                 SQLModel: tablas agents y runs
  catalog/
    registry.py         @register, RegisteredNode, catalogVersion
    builtin.py          trigger.manual, agent.llm
    tools/              ideas.search|tag|summarize, notify.email, calculator, current_time
    api.py              GET /api/tools, GET /api/tools/{type}@{version}, POST /api/tools/batch
  agents/
    validation.py       validación semántica (jsonschema, puertos, ciclos, catálogo)
    api.py              CRUD /api/agents + POST /api/agents/{id}/run (SSE) + /runs
  runtime/              lo único que conoce la API de agentes de Strands
    compiler.py         JSON → Agent (1 agente) o GraphBuilder (varios)
    runner.py           eventos Strands → text / tool_call / tool_result / agent_start|end / done / error
    models.py           perfil → BedrockModel / AnthropicModel / OllamaModel / DemoModel
    fake_models.py      DemoModel (demo offline) y ScriptedModel (tests)
frontend/src/app/
  core/                 ApiService, ToolCatalogService (signals + caché type@version), SSE
  builder/              paleta, canvas Foblex, panel Formly, GraphStore, serializador
  runner/               panel de prueba (chat SSE) + RunStateService (resaltado en vivo)
```

## Diseño

**`configSchema` vs `inputSchema`.** Cada herramienta registrada es una *factory*. Recibe la config del
usuario y devuelve un `@tool` de Strands cuya closure captura esa config. El `inputSchema` (lo que llena
el LLM) no se escribe a mano: se obtiene del `tool_spec` que genera Strands. Así UI y runtime no se
desincronizan. Ejemplo: `ideas.search` tiene `configSchema = {challenge, limit}` e `inputSchema = {query}`.

**Puertos y conexiones.** El conector de Foblex se llama `nodeId:portId`, el mismo formato que
`edges[].from/to`. Los puertos `flow` (`out → in`) forman `edges`. Los puertos `tool`
(`agent.tools → tool.agent`) se guardan como `tools: [...]` en el nodo agente. La conexión se valida por
`dataType` en el canvas (`fCanBeConnectedTo`), en el `GraphStore` (multiplicidad, ciclos) y otra vez en
el servidor.

**Definición guardada.** Usa el formato del plan: `schemaVersion`, `nodes` con `type`+`version`, `edges`
y `ui.positions` separado de la lógica. Los secretos van por referencia (`credentialId` validado con
`pattern: ^cred_…`). En el servidor, Pydantic valida la estructura y `jsonschema` valida cada `config`
contra su `configSchema`. También se comprueba que no haya ciclos, que los puertos existan y que cada
`type@version` esté en el catálogo.

**Runtime.** Un solo agente alcanzable desde el trigger se compila a `Agent(...)`. Si hay varios, se
compila a un `Graph` de `strands.multiagent` (nodo por agente, edges `agent → agent`, entry point = el
agente conectado al trigger). Los eventos SSE llevan el `nodeId` del nodo de canvas, de agente y de
herramienta, para resaltar en vivo. Cada ejecución queda en la tabla `runs`: input, tool calls con
input/output, output y estado. Se consulta en `GET /api/agents/{id}/runs`.

**Catálogo escalable.** La lista es liviana (sin schemas) y lleva `ETag` + `Cache-Control: no-cache`:
el navegador revalida con `If-None-Match` y recibe 304. Soporta `?q=`, `?category=`, `?kind=` y
paginación con `cursor`. El detalle `type@version` se sirve con `Cache-Control: immutable`. Al abrir un
agente guardado, los detalles se piden en lote (`/batch`). Respuestas con gzip.

## Diferencias respecto al plan

- **`calculator` y `current_time` son locales.** `strands-agents-tools` 0.9.0 eliminó ambas
  herramientas. En vez de fijar una versión vieja, el PoC las implementa en `catalog/tools/utility.py`:
  la calculadora usa una allowlist de AST y la hora usa `zoneinfo`. Por eso no hay dependencia de
  `strands-agents-tools`.
- **Versiones fijadas:** `strands-agents[anthropic,ollama]==1.70.0`, FastAPI 0.168, Angular 21.2,
  `@foblex/flow` 19.5, `@ngx-formly` 10.1. El frontend usa `legacy-peer-deps` (`frontend/.npmrc`) por un
  bug de npm 10 al resolver los peers opcionales de Vitest.
- **El puerto `in` de los agentes admite varias conexiones** (fan-in en el Graph).
- **Iconos:** el catálogo usa nombres de Material Symbols y el frontend los muestra como emoji. Así no
  hace falta una fuente de iconos ni un CDN.

## Pendiente / fuera de alcance

- Filtrado del catálogo por permisos (y revalidación en runtime).
- `$ref` compartidos y opciones dinámicas `x-options-source` en los schemas.
- Expresiones `{{ }}` para mapear datos entre nodos. Por ahora el LLM pasa los datos (modelo
  agente + herramientas).
- Patrón "tool search" para agentes con acceso a muchas herramientas.
- Probado solo con el modelo `demo`. Los proveedores reales están cableados, pero no se ejecutaron en
  esta PoC por falta de credenciales.
