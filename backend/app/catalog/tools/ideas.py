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
    "description": "The tool always searches inside this challenge",
}


@register(
    type="ideas.search",
    version=1,
    name="Search ideas",
    category="Ideas",
    icon="lightbulb",
    description="Finds ideas similar to a query",
    config_schema={
        "type": "object",
        "required": ["challenge"],
        "properties": {
            "challenge": CHALLENGE_PROP,
            "limit": {"type": "integer", "title": "Max results", "minimum": 1, "maximum": 50, "default": 10},
        },
    },
    demo_keywords=("search", "find", "look"),
)
def make_ideas_search(config: dict[str, Any]):
    @tool(name="ideas_search")
    def search_ideas(query: str) -> list[dict]:
        """Search ideas similar to the query inside the configured challenge.

        Args:
            query: Topic or text to search for, e.g. "energy".
        """
        return fake_db.search(query, config.get("challenge"), config["limit"])

    return search_ideas


@register(
    type="ideas.tag",
    version=1,
    name="Tag ideas",
    category="Ideas",
    icon="sell",
    description="Assigns tags from a taxonomy to existing ideas",
    config_schema={
        "type": "object",
        "properties": {
            "allowedTags": {
                "type": "array",
                "title": "Allowed tags",
                "items": {"type": "string"},
                "default": ["energy", "sustainability", "people", "costs"],
            },
        },
    },
    demo_keywords=("tag", "label", "classify"),
)
def make_ideas_tag(config: dict[str, Any]):
    allowed = list(config["allowedTags"])

    @tool(name="ideas_tag")
    def tag_ideas(idea_ids: list[str]) -> list[dict]:
        """Tag ideas using the configured taxonomy. Returns the tags assigned to each idea.

        Args:
            idea_ids: Ids of the ideas to tag, e.g. ["idea-1"].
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
    name="Summarize ideas",
    category="Ideas",
    icon="summarize",
    description="Returns a short summary of one or more ideas",
    config_schema={
        "type": "object",
        "properties": {
            "maxWords": {"type": "integer", "title": "Max words", "minimum": 5, "maximum": 200, "default": 25},
        },
    },
    demo_keywords=("summar",),
)
def make_ideas_summarize(config: dict[str, Any]):
    max_words = config["maxWords"]

    @tool(name="ideas_summarize")
    def summarize_ideas(idea_ids: list[str]) -> list[dict]:
        """Summarize the content of the given ideas.

        Args:
            idea_ids: Ids of the ideas to summarize.
        """
        out = []
        for idea_id in idea_ids:
            idea = fake_db.get(idea_id)
            if idea:
                words = f"{idea['title']}: {idea['body']}".split()
                out.append({"id": idea_id, "summary": " ".join(words[:max_words])})
        return out

    return summarize_ideas
