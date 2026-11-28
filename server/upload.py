"""Nahrání vlastních sešitů pojišťoven: z .xlsx postaví data simulátoru stejným kódem jako tools/build_data.py.

Uživatel nahraje sešity (náklady na zdravotní služby, základní fond) pojmenované jako v data/config.json.
Volitelně i vlastní config.json (jiný cílový rok, jiné názvy souborů) a parametry MZ (uv<rok>.json).
Co nenahraje, vezme se z data/ v repozitáři. Nic se neukládá, vše se zpracuje v dočasné složce.
"""
import json
import re
import sys
import tempfile
import threading
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import build_data  # noqa: E402

MAX_FILES = 24
MAX_FILE_MB = 20
_lock = threading.Lock()  # build_data.WARNINGS je globální, sestavení jedno po druhém


class UploadError(Exception):
    """Chyba nahraných souborů se srozumitelným popisem pro uživatele."""


def _norm(name):
    """Název souboru pro porovnání: bez diakritiky, velikosti písmen, mezer a pomlček."""
    s = unicodedata.normalize("NFKD", Path(name).name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9.]", "", s)


def _safe_name(name):
    return Path(name or "").name.replace("\\", "/").split("/")[-1]


def build(files):
    """files: seznam (název, bajty). Vrátí {data, warnings, files, target}."""
    if not files:
        raise UploadError("Nenahráli jste žádný soubor.")
    if len(files) > MAX_FILES:
        raise UploadError(f"Najednou jde nahrát nejvýš {MAX_FILES} souborů.")
    xlsx, jsons = {}, {}
    for name, content in files:
        name = _safe_name(name)
        if len(content) > MAX_FILE_MB * 1024 * 1024:
            raise UploadError(f"Soubor {name} je větší než {MAX_FILE_MB} MB.")
        low = name.lower()
        if low.endswith(".xlsx"):
            xlsx[name] = content
        elif low.endswith(".json"):
            jsons[name] = content
        else:
            raise UploadError(f"Soubor {name}: nahrajte sešity .xlsx (případně config.json nebo uv<rok>.json).")
    if not xlsx:
        raise UploadError("Mezi soubory není žádný sešit .xlsx.")

    # konfigurace: nahraná, jinak ta z repozitáře
    cfg_name = next((n for n in jsons if n.lower() == "config.json"), None)
    try:
        cfg = json.loads(jsons.pop(cfg_name) if cfg_name else (ROOT / "data" / "config.json").read_text(encoding="utf-8"))
    except ValueError as e:
        raise UploadError(f"config.json není platný JSON: {e}")

    # které sešity konfigurace potřebuje a které z nahraných jim odpovídají
    need = sorted({p[part]["file"] for p in cfg.get("periods", []) for part in ("costs", "fund")})
    by_norm = {_norm(n): n for n in xlsx}
    match, missing = {}, []
    for f in need:
        hit = f if f in xlsx else by_norm.get(_norm(f))
        if hit:
            match[f] = hit
        else:
            missing.append(f)
    if missing:
        unused = sorted(set(xlsx) - set(match.values()))
        raise UploadError(
            "Chybí sešity: " + "; ".join(missing) + "."
            + (f" Nahrané, ale nepoužité: {'; '.join(unused)}." if unused else "")
            + " Názvy musí odpovídat data/config.json (velikost písmen a diakritika nevadí), nebo nahrajte i vlastní config.json.")

    with tempfile.TemporaryDirectory(prefix="uv-upload-") as tmp:
        root = Path(tmp)
        ddir = root / cfg.get("dataDir", "ucty-pojistoven")
        ddir.mkdir(parents=True)
        for f, n in match.items():
            (ddir / f).write_bytes(xlsx[n])
        # parametry MZ: nahrané se stejným názvem souboru, jinak z data/ v repozitáři
        for y, d in cfg.get("decrees", {}).items():
            rel = d.get("params")
            if not rel:
                continue
            dst = root / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            up = next((c for n, c in jsons.items() if n.lower() == Path(rel).name.lower()), None)
            src = ROOT / "data" / rel
            if up is not None:
                dst.write_bytes(up)
            elif src.exists():
                dst.write_bytes(src.read_bytes())

        with _lock:
            build_data.WARNINGS = warnings = []
            try:
                data = build_data.Builder(cfg, root).build()
            except build_data.BuildError as e:
                raise UploadError(str(e).replace(str(root), "").replace("\\", "/").lstrip("/"))
            except (KeyError, TypeError, ValueError) as e:
                raise UploadError(f"Sešity nebo config.json mají neočekávaný tvar ({type(e).__name__}: {e}).")
            finally:
                build_data.WARNINGS = None

    return {
        "data": data,
        "warnings": [w.replace(str(root), "").replace("\\", "/") for w in warnings][:30],
        "files": sorted(match.values()),
        "target": cfg.get("target"),
    }
