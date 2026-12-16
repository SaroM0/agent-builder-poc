"""Offline Strands models.

- ``DemoModel``: deterministic "LLM" for the demo without API keys. It picks the attached tools
  whose keywords appear in the prompt, calls them one per turn, then writes a summary.
- ``ScriptedModel``: replays a fixed list of turns; used by tests.

Both speak the Strands ``StreamEvent`` protocol, so the real agent loop (tool execution,
messages, streaming) runs exactly as it would with Bedrock/Anthropic/Ollama.
"""

from __future__ import annotations

import asyncio
import json
import re
import uuid
from collections.abc import AsyncGenerator, AsyncIterable
from typing import Any

from strands.models import Model

from app.catalog.tools.fake_db import normalize


def _text_of(message: dict) -> str:
    parts = []
    for block in message.get("content", []):
        if "text" in block:
            parts.append(block["text"])
    return "\n".join(parts)


def _maybe_json(text: str | None) -> Any:
    try:
        return json.loads(text) if text else text
    except ValueError:
        return text


def _tool_results(messages: list[dict]) -> list[tuple[str, Any]]:
    """(tool name, result payload) for each toolResult in the conversation, in order."""
    names = {}
    out = []
    for msg in messages:
        for block in msg.get("content", []):
            if "toolUse" in block:
                names[block["toolUse"]["toolUseId"]] = block["toolUse"]["name"]
            if "toolResult" in block:
                res = block["toolResult"]
                payload = []
                for c in res.get("content", []):
                    payload.append(c["json"] if "json" in c else _maybe_json(c.get("text")))
                out.append((names.get(res["toolUseId"], "?"), payload[0] if len(payload) == 1 else payload))
    return out


class _FakeModelBase(Model):
    chunk_delay = 0.0

    def __init__(self, model_id: str = "fake", **config: Any) -> None:
        self.config = {"model_id": model_id, **config}

    def update_config(self, **model_config: Any) -> None:
        self.config.update(model_config)

    def get_config(self) -> dict[str, Any]:
        return self.config

    def structured_output(self, output_model, prompt, system_prompt=None, **kwargs):  # pragma: no cover
        raise NotImplementedError("structured output is not supported by fake models")

    async def _emit_text(self, text: str) -> AsyncGenerator[dict, None]:
        yield {"contentBlockStart": {"start": {}}}
        for i, word in enumerate(re.split(r"(\s+)", text)):
            if word:
                yield {"contentBlockDelta": {"delta": {"text": word}}}
                if self.chunk_delay and i % 2 == 0:
                    await asyncio.sleep(self.chunk_delay)
        yield {"contentBlockStop": {}}

    async def _emit_tool(self, name: str, tool_input: dict) -> AsyncGenerator[dict, None]:
        tool_use_id = f"tooluse_{uuid.uuid4().hex[:12]}"
        yield {"contentBlockStart": {"start": {"toolUse": {"name": name, "toolUseId": tool_use_id}}}}
        yield {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(tool_input)}}}}
        yield {"contentBlockStop": {}}

    async def _emit_turn(self, turn: str | dict | list) -> AsyncGenerator[dict, None]:
        blocks = turn if isinstance(turn, list) else [turn]
        yield {"messageStart": {"role": "assistant"}}
        has_tool = False
        for block in blocks:
            if isinstance(block, str):
                async for ev in self._emit_text(block):
                    yield ev
            else:
                has_tool = True
                async for ev in self._emit_tool(block["tool"], block.get("input", {})):
                    yield ev
        yield {"messageStop": {"stopReason": "tool_use" if has_tool else "end_turn"}}
        yield {"metadata": {"usage": {"inputTokens": 0, "outputTokens": 0, "totalTokens": 0}, "metrics": {"latencyMs": 0}}}


class ScriptedModel(_FakeModelBase):
    """Replays ``turns`` in order. A turn is a string, a ``{"tool", "input"}`` dict, or a list of both."""

    def __init__(self, turns: list[str | dict | list], **config: Any) -> None:
        super().__init__(**config)
        self.turns = list(turns)
        self.calls: list[dict[str, Any]] = []

    async def stream(self, messages, tool_specs=None, system_prompt=None, **kwargs) -> AsyncIterable[dict]:
        self.calls.append({"messages": messages, "tool_specs": tool_specs, "system_prompt": system_prompt})
        turn = self.turns.pop(0) if self.turns else "(sin más turnos)"
        async for ev in self._emit_turn(turn):
            yield ev


class DemoModel(_FakeModelBase):
    """Keyword-driven stand-in for an LLM so the builder can be demoed with zero cost."""

    chunk_delay = 0.015

    def __init__(self, keywords: dict[str, tuple[str, ...]] | None = None, **config: Any) -> None:
        super().__init__(model_id="demo", **config)
        self.keywords = {name: tuple(normalize(k) for k in kws) for name, kws in (keywords or {}).items()}

    def _plan(self, prompt: str, tool_names: list[str]) -> list[str]:
        words = re.findall(r"\w+", normalize(prompt))
        hits = []
        for name in tool_names:
            positions = [i for i, w in enumerate(words) for k in self.keywords.get(name, ()) if w.startswith(k)]
            if positions:
                hits.append((min(positions), name))
        return [name for _, name in sorted(hits)]

    @staticmethod
    def _topic(prompt: str) -> str:
        m = re.search(r"\b(?:sobre|about|de)\s+(.+?)(?:\s+y\s+|\s+and\s+|[,.;]|$)", prompt, re.IGNORECASE)
        return (m.group(1) if m else prompt).strip()

    def _args(self, spec: dict, prompt: str, results: list[tuple[str, Any]]) -> dict:
        schema = spec["inputSchema"]["json"]
        required = set(schema.get("required", []))
        results_text = json.dumps([r for _, r in results], ensure_ascii=False)
        args: dict[str, Any] = {}
        for prop, pschema in schema.get("properties", {}).items():
            if prop == "query":
                args[prop] = self._topic(prompt)
            elif pschema.get("type") == "array":
                ids = list(dict.fromkeys(re.findall(r"idea-\d+", results_text + " " + prompt)))
                args[prop] = ids or ["idea-1"]
            elif prop == "expression":
                exprs = sorted(re.findall(r"[\d\s+\-*/().]{3,}", prompt), key=len)
                args[prop] = exprs[-1].strip() if exprs else "0"
            elif prop == "subject":
                args[prop] = "Resultado del agente"
            elif prop == "body":
                args[prop] = self._summary(results) or prompt
            elif prop in required:
                args[prop] = prompt
        return args

    @staticmethod
    def _summary(results: list[tuple[str, Any]]) -> str:
        lines = []
        for name, payload in results:
            text = json.dumps(payload, ensure_ascii=False)
            lines.append(f"- {name}: {text[:300]}{'…' if len(text) > 300 else ''}")
        return "\n".join(lines)

    async def stream(self, messages, tool_specs=None, system_prompt=None, **kwargs) -> AsyncIterable[dict]:
        user_texts = [_text_of(m) for m in messages if m["role"] == "user" and _text_of(m)]
        prompt = user_texts[-1] if user_texts else ""
        results = _tool_results(messages)
        specs = {s["name"]: s for s in tool_specs or []}
        called = {name for name, _ in results}
        pending = [n for n in self._plan(prompt, list(specs)) if n not in called]

        if pending:
            name = pending[0]
            turn: str | dict | list = {"tool": name, "input": self._args(specs[name], prompt, results)}
        elif results:
            turn = f"Listo (modelo demo). Usé {len(results)} herramienta(s):\n{self._summary(results)}"
        else:
            role = (system_prompt or "").strip().splitlines()[0][:160] if system_prompt else "asistente"
            available = ", ".join(specs) or "ninguna"
            turn = (
                f"Hola, soy el modelo demo actuando como «{role}». "
                f"Recibí: «{prompt[:300]}». Herramientas disponibles: {available}. "
                "Ninguna coincide con la petición, así que respondo sin llamarlas."
            )
        async for ev in self._emit_turn(turn):
            yield ev
