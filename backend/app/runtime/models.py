"""Model profile name (from the agent.llm config) -> Strands model instance."""

from __future__ import annotations

from typing import Any

from strands.models import Model

from app.config import MODEL_PROVIDERS, settings
from app.runtime.fake_models import DemoModel


def build_model(profile: str, *, temperature: float | None, demo_keywords: dict[str, tuple[str, ...]]) -> Model:
    provider = settings.model_provider if profile == "default" else profile
    if provider not in MODEL_PROVIDERS:
        raise ValueError(f"unknown model provider {provider!r}")

    if provider == "demo":
        return DemoModel(keywords=demo_keywords)

    params: dict[str, Any] = {}
    if temperature is not None:
        params["temperature"] = temperature

    if provider == "anthropic":
        from strands.models.anthropic import AnthropicModel

        return AnthropicModel(model_id=settings.anthropic_model_id, max_tokens=settings.max_tokens, params=params)

    if provider == "bedrock":
        from strands.models.bedrock import BedrockModel

        return BedrockModel(
            model_id=settings.bedrock_model_id,
            region_name=settings.bedrock_region,
            max_tokens=settings.max_tokens,
            **params,
        )

    from strands.models.ollama import OllamaModel

    return OllamaModel(host=settings.ollama_host, model_id=settings.ollama_model_id, **params)
