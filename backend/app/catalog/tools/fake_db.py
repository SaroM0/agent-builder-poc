"""In-memory fake data for the mock ideas tools."""

from __future__ import annotations

import unicodedata

IDEAS: list[dict] = [
    {"id": "idea-1", "challenge": "c9", "title": "Paneles solares en los techos de las oficinas",
     "body": "Instalar paneles solares para reducir el consumo eléctrico y la factura de energía."},
    {"id": "idea-2", "challenge": "c9", "title": "Sensores de presencia para la iluminación",
     "body": "Apagar luces automáticamente en salas vacías para ahorrar energía."},
    {"id": "idea-3", "challenge": "c9", "title": "Energía solar compartida con vecinos",
     "body": "Vender el excedente de energía solar a los edificios cercanos."},
    {"id": "idea-4", "challenge": "c9", "title": "Bicicletas eléctricas para el personal",
     "body": "Flota de bicicletas eléctricas para trayectos cortos y menos emisiones."},
    {"id": "idea-5", "challenge": "c12", "title": "Onboarding con mentores",
     "body": "Asignar un mentor a cada persona nueva durante sus primeros tres meses."},
    {"id": "idea-6", "challenge": "c12", "title": "Portal de bienestar",
     "body": "Un portal con recursos de salud mental, deporte y nutrición."},
    {"id": "idea-7", "challenge": "c9", "title": "Calefacción con bomba de calor",
     "body": "Sustituir las calderas de gas por bombas de calor de alta eficiencia energética."},
    {"id": "idea-8", "challenge": "c12", "title": "Viernes sin reuniones",
     "body": "Bloquear los viernes para trabajo profundo sin reuniones internas."},
]

TAG_RULES: dict[str, tuple[str, ...]] = {
    "energía": ("energ", "solar", "eléctric", "electric", "calor"),
    "sostenibilidad": ("solar", "emision", "bicicleta", "eficien", "ahorr"),
    "personas": ("mentor", "personal", "bienestar", "salud", "reunion"),
    "costos": ("factura", "ahorr", "vender", "reducir"),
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
