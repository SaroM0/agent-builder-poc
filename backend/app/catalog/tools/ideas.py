"""Mock ideas tools backed by in-memory data."""

from __future__ import annotations

from typing import Any

from strands import tool

from app.catalog.registry import register
from app.catalog.tools import fake_db

CHALLENGE_PROP = {
    "type": "string",
    "title": "Challenge",
    "enum": ["c9", "c12"],
    "description": "La herramienta siempre busca dentro de este challenge",
}


@register(
    type="ideas.search",
    version=1,
    name="Buscar ideas",
    category="Ideas",
    icon="lightbulb",
    description="Busca ideas similares a una consulta",
    config_schema={
        "type": "object",
        "required": ["challenge"],
        "properties": {
            "challenge": CHALLENGE_PROP,
            "limit": {"type": "integer", "title": "Máximo de resultados", "minimum": 1, "maximum": 50, "default": 10},
        },
    },
    demo_keywords=("busca", "buscar", "search", "encuentra", "find"),
)
def make_ideas_search(config: dict[str, Any]):
    @tool(name="ideas_search")
    def search_ideas(query: str) -> list[dict]:
        """Busca ideas similares a la consulta dentro del challenge configurado.

        Args:
            query: Tema o texto a buscar, por ejemplo "energía".
        """
        return fake_db.search(query, config.get("challenge"), config["limit"])

    return search_ideas


@register(
    type="ideas.tag",
    version=1,
    name="Etiquetar ideas",
    category="Ideas",
    icon="sell",
    description="Asigna etiquetas de una taxonomía a ideas existentes",
    config_schema={
        "type": "object",
        "properties": {
            "allowedTags": {
                "type": "array",
                "title": "Etiquetas permitidas",
                "items": {"type": "string"},
                "default": ["energía", "sostenibilidad", "personas", "costos"],
            },
        },
    },
    demo_keywords=("etiqueta", "etiquetalas", "etiquetar", "tag", "clasifica"),
)
def make_ideas_tag(config: dict[str, Any]):
    allowed = list(config["allowedTags"])

    @tool(name="ideas_tag")
    def tag_ideas(idea_ids: list[str]) -> list[dict]:
        """Etiqueta ideas usando la taxonomía configurada. Devuelve las etiquetas asignadas a cada idea.

        Args:
            idea_ids: Identificadores de las ideas a etiquetar, por ejemplo ["idea-1"].
        """
        out = []
        for idea_id in idea_ids:
            idea = fake_db.get(idea_id)
            if idea is None:
                out.append({"id": idea_id, "error": "not found"})
            else:
                out.append({"id": idea_id, "tags": fake_db.classify(idea, allowed)})
        return out

    return tag_ideas


@register(
    type="ideas.summarize",
    version=1,
    name="Resumir ideas",
    category="Ideas",
    icon="summarize",
    description="Devuelve un resumen corto de una o varias ideas",
    config_schema={
        "type": "object",
        "properties": {
            "maxWords": {"type": "integer", "title": "Máximo de palabras", "minimum": 5, "maximum": 200, "default": 25},
        },
    },
    demo_keywords=("resume", "resumen", "resumelas", "summarize", "summary"),
)
def make_ideas_summarize(config: dict[str, Any]):
    max_words = config["maxWords"]

    @tool(name="ideas_summarize")
    def summarize_ideas(idea_ids: list[str]) -> list[dict]:
        """Resume el contenido de las ideas indicadas.

        Args:
            idea_ids: Identificadores de las ideas a resumir.
        """
        out = []
        for idea_id in idea_ids:
            idea = fake_db.get(idea_id)
            if idea:
                words = f"{idea['title']}: {idea['body']}".split()
                out.append({"id": idea_id, "summary": " ".join(words[:max_words])})
        return out

    return summarize_ideas
