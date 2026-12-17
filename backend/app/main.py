"""FastAPI app: catalog, agent definitions, runtime."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import RedirectResponse
from strands import Agent

from app.agents.api import router as agents_router
from app.catalog import registry
from app.catalog.api import router as catalog_router
from app.config import settings
from app.db import init_db
from app.runtime.models import build_model
from app.schemas import PingRequest

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Agent Builder PoC", version="0.1.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["ETag"],
)
app.include_router(catalog_router)
app.include_router(agents_router)


@app.get("/", include_in_schema=False)
def root():
    # The UI lives on the Angular dev server (http://localhost:4200); this is only the API.
    return RedirectResponse("/docs")


@app.get("/api/health")
def health():
    return {"status": "ok", "modelProvider": settings.model_provider, "catalogVersion": registry.catalog_version}


@app.post("/api/ping-agent")
async def ping_agent(body: PingRequest):
    """Phase 0 smoke test: a minimal Strands Agent with no tools."""
    agent = Agent(
        model=build_model(body.model, temperature=0.2, demo_keywords={}),
        system_prompt="You are a concise assistant. Answer in one sentence.",
        callback_handler=None,
    )
    result = await agent.invoke_async(body.message)
    return {"reply": str(result).strip()}
