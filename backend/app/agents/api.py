"""CRUD for agent definitions + run endpoint (SSE)."""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlmodel import Session, col, select
from sse_starlette.sse import EventSourceResponse

from app import db
from app.agents.validation import validate_definition
from app.db import AgentRow, RunRow, get_session, new_id, utcnow
from app.runtime.compiler import CompileError, compile_definition
from app.runtime.runner import run_flow
from app.schemas import AgentDefinition, AgentSummary, RunRecord, RunRequest

log = logging.getLogger("agent_builder.runs")

router = APIRouter(prefix="/api/agents", tags=["agents"])


def _invalid(issues) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": "invalid agent definition", "issues": [i.model_dump(by_alias=True) for i in issues]},
    )


def _load(session: Session, agent_id: str) -> AgentRow:
    row = session.get(AgentRow, agent_id)
    if row is None:
        raise HTTPException(404, f"agent {agent_id} not found")
    return row


@router.get("", response_model=list[AgentSummary], response_model_by_alias=True)
def list_agents(session: Session = Depends(get_session)):
    rows = session.exec(select(AgentRow).order_by(col(AgentRow.updated_at).desc())).all()
    return [AgentSummary(id=r.id, name=r.name, updated_at=r.updated_at.isoformat()) for r in rows]


@router.post("", status_code=201)
def create_agent(defn: AgentDefinition, session: Session = Depends(get_session)):
    if issues := validate_definition(defn):
        return _invalid(issues)
    defn.id = new_id("agt")
    row = AgentRow(id=defn.id, name=defn.name, definition=defn.dump())
    session.add(row)
    session.commit()
    return row.definition


@router.get("/{agent_id}")
def get_agent(agent_id: str, session: Session = Depends(get_session)):
    return _load(session, agent_id).definition


@router.put("/{agent_id}")
def update_agent(agent_id: str, defn: AgentDefinition, session: Session = Depends(get_session)):
    row = _load(session, agent_id)
    if defn.id not in (None, agent_id):
        raise HTTPException(400, "id in body does not match the URL")
    if issues := validate_definition(defn):
        return _invalid(issues)
    defn.id = agent_id
    row.name = defn.name
    row.definition = defn.dump()
    row.updated_at = utcnow()
    session.add(row)
    session.commit()
    return row.definition


@router.delete("/{agent_id}", status_code=204)
def delete_agent(agent_id: str, session: Session = Depends(get_session)):
    row = _load(session, agent_id)
    for run in session.exec(select(RunRow).where(RunRow.agent_id == agent_id)).all():
        session.delete(run)
    session.delete(row)
    session.commit()


@router.get("/{agent_id}/runs", response_model=list[RunRecord], response_model_by_alias=True)
def list_runs(agent_id: str, limit: int = 20, session: Session = Depends(get_session)):
    _load(session, agent_id)
    rows = session.exec(
        select(RunRow).where(RunRow.agent_id == agent_id).order_by(col(RunRow.created_at).desc()).limit(limit)
    ).all()
    return [
        RunRecord(
            id=r.id, agent_id=r.agent_id, status=r.status, input=r.input, output=r.output,
            tool_calls=r.tool_calls, error=r.error, created_at=r.created_at.isoformat(),
            finished_at=r.finished_at.isoformat() if r.finished_at else None,
        )
        for r in rows
    ]


@router.post("/{agent_id}/run")
async def run_agent(agent_id: str, body: RunRequest, session: Session = Depends(get_session)):
    row = _load(session, agent_id)
    defn = AgentDefinition.model_validate(row.definition)
    try:
        flow = compile_definition(defn)
    except CompileError as exc:
        return _invalid(exc.issues)

    run = RunRow(id=new_id("run"), agent_id=agent_id, input=body.input)
    session.add(run)
    session.commit()
    run_id = run.id

    async def events():
        tool_calls: list[dict] = []
        output, status, error = None, "done", None
        yield {"event": "run", "data": json.dumps({"runId": run_id, "kind": flow.kind})}
        try:
            async for name, payload in run_flow(flow, body.input):
                if name == "tool_call":
                    tool_calls.append({**payload, "output": None})
                elif name == "tool_result":
                    for call in tool_calls:
                        if call["toolUseId"] == payload["toolUseId"]:
                            call["output"], call["status"] = payload["output"], payload["status"]
                elif name == "done":
                    output = payload["output"]
                yield {"event": name, "data": json.dumps(payload, ensure_ascii=False, default=str)}
        except Exception as exc:  # surface any model/tool failure to the UI
            log.exception("run %s failed", run_id)
            status, error = "error", f"{type(exc).__name__}: {exc}"
            yield {"event": "error", "data": json.dumps({"message": error})}
        finally:
            # A new session: the request-scoped one may already be closed when streaming ends.
            with Session(db.engine) as s:
                record = s.get(RunRow, run_id)
                if record is not None:
                    if status == "done" and output is None:
                        status = "cancelled"
                    record.status, record.output, record.error = status, output, error
                    record.tool_calls = tool_calls
                    record.finished_at = utcnow()
                    s.add(record)
                    s.commit()

    return EventSourceResponse(events(), ping=15)
