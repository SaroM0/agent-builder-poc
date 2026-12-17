"""In-memory fake data for the mock ideas tools."""

from __future__ import annotations

import unicodedata

IDEAS: list[dict] = [
    {"id": "idea-1", "challenge": "c9", "title": "Solar panels on office rooftops",
     "body": "Install solar panels to cut electricity use and the energy bill."},
    {"id": "idea-2", "challenge": "c9", "title": "Presence sensors for lighting",
     "body": "Switch lights off automatically in empty rooms to save energy."},
    {"id": "idea-3", "challenge": "c9", "title": "Shared solar energy with neighbours",
     "body": "Sell surplus solar energy to nearby buildings."},
    {"id": "idea-4", "challenge": "c9", "title": "Electric bikes for staff",
     "body": "A fleet of electric bikes for short trips and fewer emissions."},
    {"id": "idea-5", "challenge": "c12", "title": "Onboarding with mentors",
     "body": "Assign a mentor to every new hire for their first three months."},
    {"id": "idea-6", "challenge": "c12", "title": "Wellbeing portal",
     "body": "A portal with mental health, sport and nutrition resources."},
    {"id": "idea-7", "challenge": "c9", "title": "Heat pump heating",
     "body": "Replace gas boilers with high-efficiency heat pumps to save energy."},
    {"id": "idea-8", "challenge": "c12", "title": "Meeting-free Fridays",
     "body": "Block Fridays for deep work with no internal meetings."},
]

TAG_RULES: dict[str, tuple[str, ...]] = {
    "energy": ("energy", "solar", "electric", "heat"),
    "sustainability": ("solar", "emission", "bike", "efficien", "save"),
    "people": ("mentor", "staff", "hire", "wellbeing", "health", "meeting"),
    "costs": ("bill", "save", "sell", "cut"),
}


def normalize(text: str) -> str:
    stripped = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in stripped if not unicodedata.combining(c))


def search(query: str, challenge: str | None, limit: int) -> list[dict]:
    terms = [t[:5] for t in normalize(query).split() if len(t) > 2]
    scored = []
    for idea in IDEAS:
        if challenge and idea["challenge"] != challenge:
            continue
        haystack = normalize(f"{idea['title']} {idea['body']}")
        score = sum(haystack.count(t) for t in terms)
        if score:
            scored.append((score, idea))
    scored.sort(key=lambda s: -s[0])
    return [{"id": i["id"], "title": i["title"], "score": s} for s, i in scored[:limit]]


def get(idea_id: str) -> dict | None:
    return next((i for i in IDEAS if i["id"] == idea_id), None)


def classify(idea: dict, allowed: list[str]) -> list[str]:
    haystack = normalize(f"{idea['title']} {idea['body']}")
    return [tag for tag in allowed if any(normalize(k) in haystack for k in TAG_RULES.get(tag, (normalize(tag)[:5],)))]
