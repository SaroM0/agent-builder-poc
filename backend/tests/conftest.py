import copy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, create_engine

from app import db
from app.main import app

SAMPLE = {
    "schemaVersion": 1,
    "name": "Triage de ideas",
    "nodes": [
        {"id": "n1", "type": "trigger.manual", "version": 1, "config": {}},
        {
            "id": "n2", "type": "agent.llm", "version": 1,
            "config": {"model": "demo", "instructions": "Clasifica la idea y detecta duplicados", "temperature": 0.2},
            "tools": ["n3", "n4"],
        },
        {"id": "n3", "type": "ideas.search", "version": 1, "config": {"challenge": "c9", "limit": 10}},
        {"id": "n4", "type": "ideas.tag", "version": 1, "config": {}},
    ],
    "edges": [{"from": "n1:out", "to": "n2:in"}],
    "ui": {"positions": {"n1": [80, 120], "n2": [320, 120], "n3": [300, 300], "n4": [420, 300]}},
}


@pytest.fixture
def sample() -> dict:
    return copy.deepcopy(SAMPLE)


@pytest.fixture
def client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    db.init_db(engine)
    monkeypatch.setattr(db, "engine", engine)

    def session_override():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[db.get_session] = session_override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
