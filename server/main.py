"""Server simulátoru: obsluhuje web/ a AI endpointy /api/*.

Spuštění (ze složky Úhradovka):
    export ANTHROPIC_API_KEY=...
    .venv/bin/uvicorn server.main:app --port 8765
"""
import time
from pathlib import Path
from typing import Any, Dict, List

from typing import Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ai, limits

ROOT = Path(__file__).resolve().parent.parent


def _pdfs():
    """Důvodové zprávy z data/config.json → decrees (id dz<rok>, nejnovější první)."""
    import json
    try:
        cfg = json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {f"dz{y}": (d.get("name", f"Důvodová zpráva k ÚV {y}"), ROOT / "data" / d["pdf"])
            for y, d in sorted(cfg.get("decrees", {}).items(), reverse=True) if d.get("pdf")}


PDFS = _pdfs()

app = FastAPI(title="Simulátor dopadů úhradové vyhlášky")


@app.middleware("http")
async def no_stale_files(request, call_next):
    """Prohlížeč se u souborů stránky vždy zeptá, jestli se nezměnily (ETag -> 304), takže po
    stažení nové verze nikdy nepoužije starý app.js nebo data.js z mezipaměti."""
    resp = await call_next(request)
    if not request.url.path.startswith("/api"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


def ai_limit(request: Request):
    """Limit otázek na AI (server/limits.py): na veřejné adrese nesmí kdokoli utrácet kredity."""
    try:
        limits.AI.check(limits.client_ip(request))
    except limits.LimitExceeded as e:
        raise HTTPException(429, str(e))


def upload_limit(request: Request):
    try:
        limits.UPLOAD.check(limits.client_ip(request))
    except limits.LimitExceeded as e:
        raise HTTPException(429, str(e))


class ScenarioReq(BaseModel):
    question: str
    groups: List[str]
    sensitivity: List[Dict[str, Any]]
    insurers: List[str]
    current_ins: str


class ExplainReq(BaseModel):
    question: str
    scenario: Dict[str, Any]
    results: Dict[str, Any]


class WhyReq(BaseModel):
    question: str
    section: str
    section_name: str
    context: str
    methodology: str


class AskReq(BaseModel):
    question: str
    history: List[Dict[str, Any]] = []
    context: Dict[str, Any] = {}
    page_text: str = ""
    methodology: str = ""
    enums: Dict[str, Any] = {}


def run(fn, *args):
    try:
        return fn(*args)
    except ai.AIError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/api/health")
def health():
    import os
    return {"ok": True, "api_key": bool(os.environ.get("ANTHROPIC_API_KEY")), "model": ai.MODEL,
            "pdfs": {k: v[0] for k, v in PDFS.items()}, "limits": limits.AI.status()}


@app.post("/api/scenario", dependencies=[Depends(ai_limit)])
def scenario(req: ScenarioReq):
    if not req.question.strip():
        raise HTTPException(400, "Prázdná otázka.")
    return run(ai.scenario, req.question, req.groups, req.sensitivity, req.insurers, req.current_ins)


@app.post("/api/explain", dependencies=[Depends(ai_limit)])
def explain(req: ExplainReq):
    return run(ai.explain, req.question, req.scenario, req.results)


@app.post("/api/ask", dependencies=[Depends(ai_limit)])
def ask(req: AskReq):
    q = req.question.strip()
    if not q:
        raise HTTPException(400, "Prázdná otázka.")
    if len(q) > 2000:
        raise HTTPException(400, "Otázka je příliš dlouhá (nejvýš 2000 znaků).")
    return run(ai.ask, q, req.history[-4:], req.context, req.page_text[:40000], req.methodology[:20000], req.enums)


@app.post("/api/why", dependencies=[Depends(ai_limit)])
def why(req: WhyReq):
    if not req.question.strip():
        raise HTTPException(400, "Prázdná otázka.")
    # strop na velikost vstupu (celá stránka má desítky tisíc znaků)
    return run(ai.why, req.question, req.section_name, req.context[:60000], req.methodology[:20000])


def _extract(pdf_bytes, name):
    t0 = time.time()
    data = run(ai.extract, pdf_bytes, name)
    res = {"extracted": data, "seconds": round(time.time() - t0, 1)}
    # segmenty simulátoru z vytěžených řádků – z nich jde uložit data/mz/uv<rok>.json
    seg, total = ai.derive_segments(data.get("rows", []))
    res["segments"] = {k: list(v) for k, v in seg.items()}
    res["total"] = list(total) if total else None
    truth = ai.load_truth().get(str(data.get("year")))
    if truth:
        res["comparison"] = ai.compare(data, truth)
    return res


@app.post("/api/extract/{doc_id}", dependencies=[Depends(ai_limit)])
def extract_bundled(doc_id: str):
    if doc_id not in PDFS:
        raise HTTPException(404, "Neznámý dokument.")
    name, path = PDFS[doc_id]
    if not path.exists():
        raise HTTPException(404, f"Soubor {path.relative_to(ROOT)} chybí. Doplňte ho do data/ nebo nahrajte PDF ručně.")
    return _extract(path.read_bytes(), name)


@app.post("/api/extract-upload", dependencies=[Depends(ai_limit)])
async def extract_upload(file: UploadFile = File(...)):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Nahrajte PDF.")
    data = await file.read()
    if len(data) > 30 * 1024 * 1024:
        raise HTTPException(400, "PDF je větší než 30 MB.")
    return _extract(data, file.filename)


@app.post("/api/build-data", dependencies=[Depends(upload_limit)])
def build_data_upload(files: List[UploadFile] = File(...), year: Optional[int] = Form(None)):
    """Vlastní sešity pojišťoven (.xlsx / .csv) → data simulátoru. Nic se neukládá.
    year = rok úhradové vyhlášky, pro kterou data jsou (stránka ho vyžaduje); musí sedět s cílovým rokem configu."""
    from . import upload
    items = []
    for f in files:
        content = f.file.read(upload.MAX_FILE_MB * 1024 * 1024 + 1)
        items.append((f.filename or "", content))
    try:
        return upload.build(items, year)
    except upload.UploadError as e:
        raise HTTPException(400, str(e))


@app.post("/api/xlsx-table", dependencies=[Depends(upload_limit)])
def xlsx_table(file: UploadFile = File(...)):
    """První list sešitu .xlsx jako řádky (pro „Přidat vyhlášku“: indexy nebo základ a odhad po segmentech)."""
    import io
    import openpyxl
    content = file.file.read(20 * 1024 * 1024 + 1)
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(400, "Sešit je větší než 20 MB.")
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
    except Exception as e:
        raise HTTPException(400, f"Soubor nejde otevřít jako .xlsx: {e}")
    ws = wb.worksheets[0]
    out = [["" if c is None else c for c in r] for r in ws.iter_rows(values_only=True)][:500]
    return {"sheet": ws.title, "rows": [r for r in out if any(str(c).strip() for c in r)]}


@app.post("/api/insurer-report", dependencies=[Depends(ai_limit)])
async def insurer_report(file: UploadFile = File(...), year: Optional[int] = Form(None)):
    """Výroční zpráva pojišťovny (PDF) → náklady po segmentech za rok zprávy. Potřebuje API klíč."""
    from . import upload
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Nahrajte PDF.")
    data = await file.read()
    if len(data) > 30 * 1024 * 1024:
        raise HTTPException(400, "PDF je větší než 30 MB.")
    try:
        return upload.insurer_report(data, file.filename, lambda b, n: run(ai.extract_insurer, b, n), year)
    except upload.UploadError as e:
        raise HTTPException(400, str(e))


# statická stránka až nakonec, aby nepřekryla /api
app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
