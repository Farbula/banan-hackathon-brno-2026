"""Server simulátoru: obsluhuje web/ a AI endpointy /api/*.

Spuštění (ze složky Úhradovka):
    export ANTHROPIC_API_KEY=...
    .venv/bin/uvicorn server.main:app --port 8765
"""
import time
from pathlib import Path
from typing import Any, Dict, List

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ai

ROOT = Path(__file__).resolve().parent.parent
PDFS = {
    "dz2027": ("Důvodová zpráva k ÚV 2027", ROOT / "data/vyhlasky/2027/Duvodova_zprava_k_UV_2027.pdf"),
    "dz2026": ("Důvodová zpráva k ÚV 2026", ROOT / "data/vyhlasky/2026/Duvodova_zprava_k_UV_2026.pdf"),
    "dz2025": ("Odůvodnění k ÚV 2025", ROOT / "data/vyhlasky/2025/Oduvodneni-k-Uhradove-vyhlasce-2025.pdf"),
}

app = FastAPI(title="Simulátor dopadů úhradové vyhlášky")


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


def run(fn, *args):
    try:
        return fn(*args)
    except ai.AIError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/api/health")
def health():
    import os
    return {"ok": True, "api_key": bool(os.environ.get("ANTHROPIC_API_KEY")), "model": ai.MODEL,
            "pdfs": {k: v[0] for k, v in PDFS.items()}}


@app.post("/api/scenario")
def scenario(req: ScenarioReq):
    if not req.question.strip():
        raise HTTPException(400, "Prázdná otázka.")
    return run(ai.scenario, req.question, req.groups, req.sensitivity, req.insurers, req.current_ins)


@app.post("/api/explain")
def explain(req: ExplainReq):
    return run(ai.explain, req.question, req.scenario, req.results)


@app.post("/api/why")
def why(req: WhyReq):
    if not req.question.strip():
        raise HTTPException(400, "Prázdná otázka.")
    # strop na velikost vstupu (celá stránka má desítky tisíc znaků)
    return run(ai.why, req.question, req.section_name, req.context[:60000], req.methodology[:20000])


def _extract(pdf_bytes, name):
    t0 = time.time()
    data = run(ai.extract, pdf_bytes, name)
    res = {"extracted": data, "seconds": round(time.time() - t0, 1)}
    truth = ai.load_truth().get(str(data.get("year")))
    if truth:
        res["comparison"] = ai.compare(data, truth)
    return res


@app.post("/api/extract/{doc_id}")
def extract_bundled(doc_id: str):
    if doc_id not in PDFS:
        raise HTTPException(404, "Neznámý dokument.")
    name, path = PDFS[doc_id]
    return _extract(path.read_bytes(), name)


@app.post("/api/extract-upload")
async def extract_upload(file: UploadFile = File(...)):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Nahrajte PDF.")
    data = await file.read()
    if len(data) > 30 * 1024 * 1024:
        raise HTTPException(400, "PDF je větší než 30 MB.")
    return _extract(data, file.filename)


# statická stránka až nakonec, aby nepřekryla /api
app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
