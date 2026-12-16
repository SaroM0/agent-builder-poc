"""Runtime settings, read from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

MODEL_PROVIDERS = ("demo", "anthropic", "bedrock", "ollama")


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL", f"sqlite:///{Path(__file__).parent.parent / 'agent_builder.db'}")
    # "default" in an agent.llm node resolves to this provider.
    # "demo" is an offline, deterministic model: no keys, zero cost.
    model_provider: str = os.getenv("MODEL_PROVIDER", "demo")
    anthropic_model_id: str = os.getenv("ANTHROPIC_MODEL_ID", "claude-sonnet-5-5")
    bedrock_model_id: str = os.getenv("BEDROCK_MODEL_ID", "us.anthropic.claude-sonnet-5-5")
    bedrock_region: str | None = os.getenv("AWS_REGION")
    ollama_host: str = os.getenv("OLLAMA_HOST", "http://localhost:11434")
    ollama_model_id: str = os.getenv("OLLAMA_MODEL_ID", "llama3.1")
    max_tokens: int = int(os.getenv("MODEL_MAX_TOKENS", "2048"))
    cors_origins: tuple[str, ...] = tuple(
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:4200").split(",") if o.strip()
    )


settings = Settings()
