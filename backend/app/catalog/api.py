"""Catalog endpoints: light list + on-demand detail + batch detail."""

from __future__ import annotations

import base64
import hashlib

from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.catalog import registry
from app.catalog.tools.fake_db import normalize
from app.schemas import BatchRequest, BatchResponse, ToolDetail, ToolList

router = APIRouter(prefix="/api/tools", tags=["catalog"])

DETAIL_CACHE = "public, max-age=31536000, immutable"  # type@version is immutable by contract


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> int:
    try:
        return int(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode())
    except ValueError as exc:
        raise HTTPException(400, "invalid cursor") from exc


@router.get("", response_model=ToolList, response_model_by_alias=True)
def list_tools(
    request: Request,
    response: Response,
    q: str | None = Query(None, max_length=100),
    category: str | None = None,
    kind: str | None = None,
    cursor: str | None = None,
    limit: int = Query(100, ge=1, le=500),
):
    version = registry.catalog_version
    etag = '"' + hashlib.sha256(f"{version}|{q}|{category}|{kind}|{cursor}|{limit}".encode()).hexdigest()[:16] + '"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})

    items = registry.all()
    if q:
        needle = normalize(q)
        items = [n for n in items if needle in normalize(f"{n.name} {n.description} {n.type} {n.category}")]
    if category:
        items = [n for n in items if n.category == category]
    if kind:
        items = [n for n in items if n.kind == kind]

    offset = _decode_cursor(cursor) if cursor else 0
    page = items[offset : offset + limit]
    next_cursor = _encode_cursor(offset + limit) if offset + limit < len(items) else None

    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache"  # always revalidate with If-None-Match
    return ToolList(
        catalog_version=version,
        items=[n.summary() for n in page],
        next_cursor=next_cursor,
        total=len(items),
    )


@router.post("/batch", response_model=BatchResponse, response_model_by_alias=True)
def batch_tools(body: BatchRequest):
    items, missing = [], []
    for ref in dict.fromkeys(body.types):
        node = registry.get(ref)
        if node is None:
            missing.append(ref)
        else:
            items.append(node.detail())
    return BatchResponse(items=items, missing=missing)


@router.get("/{ref}", response_model=ToolDetail, response_model_by_alias=True)
def get_tool(ref: str, response: Response):
    if "@" not in ref:
        raise HTTPException(400, "expected {type}@{version}")
    node = registry.get(ref)
    if node is None:
        raise HTTPException(404, f"unknown tool {ref}")
    response.headers["Cache-Control"] = DETAIL_CACHE
    return node.detail()
