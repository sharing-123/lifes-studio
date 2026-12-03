"""Local research API. Start with: python -m uvicorn server.api:app --host 127.0.0.1."""
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
import json
import math
import os
import time
from typing import Annotated
from uuid import UUID

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from .db import Case, database_ready, make_database, serialize
from .exports import case_csv, case_pdf
from .schemas import CaseCreate, CaseUpdate, Platform, View, prepare_case

MAX_UPLOAD = 25 * 1024 * 1024
ROOT = Path(__file__).resolve().parents[1]


def finite_json_number(value):
    number = float(value)
    if not math.isfinite(number):
        raise ValueError('Non-finite JSON numbers are not supported')
    return number


def workspace_id(x_workspace: Annotated[str | None, Header()] = None):
    try:
        return str(UUID(x_workspace or ""))
    except (ValueError, AttributeError):
        raise HTTPException(400, "X-Workspace must be a UUID. Create a private browser workspace first.")


async def read_upload(file):
    content = bytearray()
    while chunk := await file.read(1024 * 1024):
        content.extend(chunk)
        if len(content) > MAX_UPLOAD:
            await file.close()
            raise HTTPException(413, "Upload exceeds 25 MB. Export a shorter anonymized cine loop.")
    await file.close()
    if not content:
        raise HTTPException(422, "The uploaded file is empty.")
    return bytes(content)


def create_app(database_url=None, static_dir=None):
    engine, session_factory = make_database(database_url)

    @asynccontextmanager
    async def lifespan(application):
        yield
        engine.dispose()

    application = FastAPI(title="LIFES Studio Research API", version="1.0.0", lifespan=lifespan,
                          max_body_size=MAX_UPLOAD + 128 * 1024)
    application.state.engine = engine
    application.add_middleware(GZipMiddleware,minimum_size=1000,compresslevel=5)
    application.state.rate_limit = 120
    visits = defaultdict(deque)
    allowed_origins = [value.strip() for value in os.getenv(
        "ALLOWED_ORIGINS", "http://127.0.0.1:8010,http://localhost:8010,http://127.0.0.1:8000,http://localhost:8000,http://127.0.0.1:5173,http://localhost:5173"
    ).split(",") if value.strip()]
    application.add_middleware(CORSMiddleware, allow_origins=allowed_origins,
                               allow_methods=["GET", "POST", "PATCH", "DELETE"],
                               allow_headers=["Content-Type", "X-Workspace"])

    @application.middleware("http")
    async def safeguards(request: Request, call_next):
        origin = request.headers.get("origin")
        if origin and origin not in allowed_origins:
            return JSONResponse({"detail": "This origin is not allowed."}, status_code=403)
        try:
            length = int(request.headers.get("content-length", "0"))
        except ValueError:
            return JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)
        if request.url.path == "/api/research/cardiac":
            maximum = 2 * MAX_UPLOAD + 256 * 1024
        else:
            maximum = MAX_UPLOAD + 128 * 1024 if request.url.path in ("/api/analyze", "/api/infer", "/api/research/echonet") else 512 * 1024
        if length < 0:
            return JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)
        if length > maximum:
            return JSONResponse({"detail": "Request is too large."}, status_code=413)
        content_type = request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
        json_body = content_type == 'application/json' or content_type.endswith('+json')
        json_body = json_body or (not content_type and request.method in ('POST', 'PATCH') and request.url.path.startswith('/api/cases'))
        if json_body:
            body = bytearray()
            async for chunk in request.stream():
                body.extend(chunk)
                if len(body) > maximum:
                    return JSONResponse({"detail": "Request is too large."}, status_code=413)
            request._body = bytes(body)
            try:
                json.loads(request._body, parse_constant=finite_json_number, parse_float=finite_json_number)
            except (ValueError, RecursionError):
                return JSONResponse({'detail': 'Request JSON must be valid and contain only finite numbers.'}, status_code=422)
        if request.url.path.startswith("/api/") and request.url.path != "/api/health" and not (request.method == "GET" and request.url.path.startswith("/api/progress/")):
            key = request.headers.get("x-workspace", request.client.host if request.client else "local")
            stamp = time.monotonic()
            if len(visits) > 4096:
                stale = [key for key, entries in visits.items() if not entries or entries[-1] < stamp - 60]
                for key_old in stale:
                    del visits[key_old]
                if len(visits) > 4096:
                    return JSONResponse({"detail": "Server is busy; retry shortly."}, status_code=429)
            entries = visits[key]
            while entries and entries[0] < stamp - 60:
                entries.popleft()
            if len(entries) >= application.state.rate_limit:
                return JSONResponse({"detail": "Too many requests; retry in one minute."}, status_code=429,
                                    headers={"Retry-After": "60"})
            entries.append(stamp)
        response = await call_next(request)
        response.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                                 "Referrer-Policy": "no-referrer", "Cache-Control": "public, max-age=31536000, immutable" if request.url.path.startswith('/assets/') else "no-store",
                                 "Permissions-Policy": "camera=(self), microphone=(), geolocation=()"})
        return response

    def session():
        with session_factory() as db:
            yield db

    Workspace = Annotated[str, Depends(workspace_id)]
    Database = Annotated[Session, Depends(session)]

    def find_case(db, workspace, case_id):
        try:
            case_id = str(UUID(case_id))
        except ValueError:
            raise HTTPException(404, "Case not found in this workspace.")
        record = db.scalar(select(Case).where(Case.id == case_id, Case.workspace == workspace))
        if record is None:
            raise HTTPException(404, "Case not found in this workspace.")
        return record

    @application.get("/api/health")
    def health():
        from .model import health as model_health
        from .echonet import status as echonet_status
        from .cardiac import status as cardiac_status
        ready = database_ready(engine)
        return JSONResponse({"status": "ok" if ready else "degraded", "database": "ready" if ready else "unavailable",
                             "model": model_health(), "research_model": echonet_status(), "cardiac_model": cardiac_status(), "clinical_use": False, "schema_version": 1},
                            status_code=200 if ready else 503)

    @application.get("/api/sample")
    def sample(workspace: Workspace):
        from .sample import synthetic_cine
        return Response(synthetic_cine(), media_type="video/x-msvideo",
                        headers={"Content-Disposition": 'attachment; filename="LIFES-synthetic-phantom.avi"'})

    @application.post("/api/analyze")
    async def analyze(workspace: Workspace, file: Annotated[UploadFile, File()],
                      view: Annotated[View, Form()] = "PLAX",
                      platform: Annotated[Platform, Form()] = "unknown"):
        from .imaging import InvalidMedia, analyze_media
        data = await read_upload(file)
        try:
            return await run_in_threadpool(analyze_media, data, file.filename or "upload", view, platform)
        except InvalidMedia as exc:
            raise HTTPException(422, str(exc))

    @application.post("/api/infer")
    async def infer(workspace: Workspace, file: Annotated[UploadFile, File()],
                    view: Annotated[View, Form()] = "PLAX",
                    platform: Annotated[Platform, Form()] = "unknown"):
        from .imaging import InvalidMedia
        from .model import ModelUnavailable, run_inference
        data = await read_upload(file)
        try:
            return await run_in_threadpool(run_inference, data, file.filename or "upload", view, platform)
        except ModelUnavailable as exc:
            raise HTTPException(503, str(exc))
        except InvalidMedia as exc:
            raise HTTPException(422, str(exc))

    @application.post("/api/research/echonet")
    async def echonet_research(workspace: Workspace, file: Annotated[UploadFile, File()],
                               view: Annotated[View, Form()] = "A4C",
                               platform: Annotated[Platform, Form()] = "unknown",
                               research_ack: Annotated[bool, Form()] = False):
        from .echonet import research_analysis
        from .imaging import InvalidMedia
        from .model import ModelUnavailable
        data = await read_upload(file)
        try:
            return await run_in_threadpool(research_analysis, data, file.filename or "upload", view, platform, research_ack)
        except InvalidMedia as exc:
            raise HTTPException(422, str(exc))
        except ModelUnavailable as exc:
            raise HTTPException(503, str(exc))

    @application.post("/api/research/cardiac", max_body_size=2 * MAX_UPLOAD + 256 * 1024)  # two views
    async def cardiac_research(workspace: Workspace, file: Annotated[UploadFile, File()],
                               view: Annotated[str, Form(pattern="^(A4C|A2C|PLAX|auto)$")] = "auto",
                               platform: Annotated[Platform, Form()] = "unknown",
                               research_ack: Annotated[bool, Form()] = False,
                               second: Annotated[UploadFile | None, File()] = None,
                               mm_per_pixel: Annotated[float | None, Form()] = None,
                               job: Annotated[str | None, Form(max_length=64)] = None):
        from .progress import reporter
        from .cardiac import research_cardiac
        from .imaging import InvalidMedia
        from .model import ModelUnavailable
        data = await read_upload(file)
        other = await read_upload(second) if second is not None else None
        try:
            return await run_in_threadpool(research_cardiac, data, file.filename or "upload", view, platform, research_ack,
                                           other, (second.filename or "second") if second is not None else "",
                                           mm_per_pixel, reporter(workspace, job))
        except InvalidMedia as exc:
            raise HTTPException(422, str(exc))
        except ModelUnavailable as exc:
            raise HTTPException(503, str(exc))

    @application.get("/api/progress/{job}")
    def progress(job: str, workspace: Workspace):
        from .progress import read
        state = read(workspace, job)
        if state is None:
            raise HTTPException(404, "No running analysis with this id.")
        return state

    @application.get("/api/research/model-card")
    def model_card():
        from .cardiac import card
        info = card()
        if info is None:
            raise HTTPException(503, "Research cardiac weights are not installed.")
        return info

    @application.get("/api/demo")
    def demo_list():
        from .demo import catalogue
        return {"items": catalogue()}

    @application.get("/api/demo/{name}")
    def demo_file(name: str, workspace: Workspace):
        from .demo import path_for
        path = path_for(name)
        if path is None:
            raise HTTPException(404, "Demonstration recording not found.")
        return FileResponse(path, media_type="video/x-msvideo", filename=path.name)

    @application.get("/api/cases")
    def list_cases(workspace: Workspace, db: Database, limit: int = 50, offset: int = 0):
        if limit < 1 or limit > 100 or offset < 0:
            raise HTTPException(422, "Use limit 1-100 and offset >= 0.")
        query = select(Case).where(Case.workspace == workspace)
        total = db.scalar(select(func.count()).select_from(Case).where(Case.workspace == workspace))
        cases = db.scalars(query.order_by(Case.created_at.desc()).offset(offset).limit(limit)).all()
        return {"items": [serialize(case) for case in cases], "total": total}

    @application.post("/api/cases", status_code=201)
    def create_case(body: CaseCreate, workspace: Workspace, db: Database):
        try:
            payload = prepare_case(body.model_dump())
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        case = Case(workspace=workspace, **payload)
        db.add(case)
        db.commit()
        return serialize(case)

    @application.get("/api/cases/{case_id}")
    def get_case(case_id: str, workspace: Workspace, db: Database):
        return serialize(find_case(db, workspace, case_id))

    @application.patch("/api/cases/{case_id}")
    def update_case(case_id: str, body: CaseUpdate, workspace: Workspace, db: Database):
        case = find_case(db, workspace, case_id)
        changes = body.model_dump(exclude_unset=True)
        if any(value is None for value in changes.values()):
            raise HTTPException(422, "Case fields cannot be null.")
        original = {field: getattr(case, field) for field in CaseCreate.model_fields}
        try:
            merged = prepare_case({**original, **changes})
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        for field, value in merged.items():
            setattr(case, field, value)
        db.commit()
        return serialize(case)

    @application.delete("/api/cases/{case_id}", status_code=204)
    def delete_case(case_id: str, workspace: Workspace, db: Database):
        case = find_case(db, workspace, case_id)
        db.delete(case)
        db.commit()
        return Response(status_code=204)

    @application.get("/api/cases/{case_id}/export.csv")
    def export_csv(case_id: str, workspace: Workspace, db: Database):
        case = serialize(find_case(db, workspace, case_id))
        return Response(case_csv(case), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="lifes-{case["id"]}.csv"'})

    @application.get("/api/cases/{case_id}/export.pdf")
    def export_pdf(case_id: str, workspace: Workspace, db: Database):
        case = serialize(find_case(db, workspace, case_id))
        return Response(case_pdf(case), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="lifes-{case["id"]}.pdf"'})

    @application.get("/api/{unmatched:path}", include_in_schema=False)
    def unknown_api(unmatched: str):
        raise HTTPException(404, "API endpoint not found.")

    dist = Path(static_dir) if static_dir else ROOT / "web" / "dist"
    if dist.is_dir():
        if (dist / "assets").is_dir():
            application.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @application.get("/{path:path}", include_in_schema=False)
        def frontend(path: str):
            candidate = (dist / path).resolve()
            if candidate.is_relative_to(dist.resolve()) and candidate.is_file():
                return FileResponse(candidate)
            if (dist / "index.html").is_file():
                return FileResponse(dist / "index.html")
            raise HTTPException(404, "Frontend build is not available. The research API documentation is at /docs.")

    return application


app = create_app()
