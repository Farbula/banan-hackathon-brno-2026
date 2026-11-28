"""Nahrání vlastních sešitů pojišťoven: z .xlsx postaví data simulátoru stejným kódem jako tools/build_data.py.

Uživatel nahraje sešity (náklady na zdravotní služby, základní fond) pojmenované jako v data/config.json,
jako .xlsx nebo jako .csv (jeden list = jeden soubor: „<sešit>.csv“ je první list, „<sešit>__<list>.csv“ list
s daným názvem, např. „Základní fond zdravotního pojištění - VZ 2025__2 ZFZP.csv“).
Volitelně i vlastní config.json (jiný cílový rok, jiné názvy souborů) a parametry MZ (uv<rok>.json).
Co nenahraje, vezme se z data/ v repozitáři. Nic se neukládá, vše se zpracuje v dočasné složce.
"""
import csv
import io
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


def _csv_rows(name, content):
    """CSV → řádky; oddělovač ; , nebo tabulátor, kódování UTF-8 nebo Windows-1250 (Excel)."""
    for enc in ("utf-8-sig", "cp1250"):
        try:
            text = content.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise UploadError(f"Soubor {name}: neznámé kódování (uložte CSV jako UTF-8).")
    head = text.split("\n", 1)[0]
    sep = max(";,\t", key=head.count)
    return [[c if c.strip() != "" else None for c in r] for r in csv.reader(io.StringIO(text), delimiter=sep)]


def _csv_workbooks(csvs, need):
    """Z CSV souborů sestaví sešity .xlsx s názvy, které chce config. Vrací {název sešitu: bajty}."""
    import openpyxl
    out = {}
    for f in need:
        stem = _norm(f[:-5] if f.lower().endswith(".xlsx") else f)
        sheets = []
        for name, content in csvs.items():
            base = name[:-4]
            wb_part, _, sheet_name = base.partition("__")
            if _norm(wb_part) == stem:
                sheets.append((sheet_name.strip(), name, content))
        if not sheets:
            continue
        sheets.sort(key=lambda x: x[0] != "")  # bez názvu listu = první list
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        for i, (sheet_name, name, content) in enumerate(sheets):
            ws = wb.create_sheet((sheet_name or f"List{i + 1}")[:31])
            for r in _csv_rows(name, content):
                ws.append(r)
        buf = io.BytesIO()
        wb.save(buf)
        out[f] = (buf.getvalue(), [n for _, n, _ in sheets])
    return out


def build(files, year=None):
    """files: seznam (název, bajty), year: rok vyhlášky zadaný uživatelem (kontrola proti configu).
    Vrátí {data, warnings, files, target}."""
    if not files:
        raise UploadError("Nenahráli jste žádný soubor.")
    if len(files) > MAX_FILES:
        raise UploadError(f"Najednou jde nahrát nejvýš {MAX_FILES} souborů.")
    xlsx, jsons, csvs = {}, {}, {}
    for name, content in files:
        name = _safe_name(name)
        if len(content) > MAX_FILE_MB * 1024 * 1024:
            raise UploadError(f"Soubor {name} je větší než {MAX_FILE_MB} MB.")
        low = name.lower()
        if low.endswith(".xlsx"):
            xlsx[name] = content
        elif low.endswith(".csv"):
            csvs[name] = content
        elif low.endswith(".json"):
            jsons[name] = content
        else:
            raise UploadError(f"Soubor {name}: nahrajte sešity .xlsx nebo .csv (případně config.json nebo uv<rok>.json).")
    if not xlsx and not csvs:
        raise UploadError("Mezi soubory není žádný sešit .xlsx ani .csv.")

    # konfigurace: nahraná, jinak ta z repozitáře
    cfg_name = next((n for n in jsons if n.lower() == "config.json"), None)
    try:
        cfg = json.loads(jsons.pop(cfg_name) if cfg_name else (ROOT / "data" / "config.json").read_text(encoding="utf-8"))
    except ValueError as e:
        raise UploadError(f"config.json není platný JSON: {e}")

    if year is not None and int(cfg.get("target", 0)) != int(year):
        raise UploadError(
            f"Zadali jste rok {year}, ale {'nahraný config.json' if cfg_name else 'data/config.json'} počítá úhradovou vyhlášku {cfg.get('target')}. "
            + ("Opravte rok, nebo upravte „target“ v config.json." if cfg_name else f"Pro ÚV {year} nahrajte i vlastní config.json s „target“: {year} (vzor v SIMULATOR.md)."))

    # které sešity konfigurace potřebuje a které z nahraných jim odpovídají
    need = sorted({p[part]["file"] for p in cfg.get("periods", []) for part in ("costs", "fund")})
    by_norm = {_norm(n): n for n in xlsx}
    from_csv = _csv_workbooks(csvs, [f for f in need if not (f in xlsx or by_norm.get(_norm(f)))]) if csvs else {}
    used_csv = {n for _, names in from_csv.values() for n in names}
    match, missing = {}, []
    for f in need:
        hit = f if f in xlsx else by_norm.get(_norm(f))
        if hit:
            match[f] = hit
        elif f in from_csv:
            xlsx[f] = from_csv[f][0]
            match[f] = f
        else:
            missing.append(f)
    if missing:
        unused = sorted((set(xlsx) - set(match.values())) | (set(csvs) - used_csv))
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
        "files": sorted(set(match.values()) - set(from_csv)) + sorted(used_csv),
        "target": cfg.get("target"),
    }


def insurer_report(pdf_bytes, filename, extract, year=None):
    """Výroční zpráva jedné pojišťovny (PDF) → náklady po segmentech pro období skutečnosti daného roku.

    extract(pdf, name) vrátí {insurer, year, rows: [{code, label, value}]} (AI z server/ai.py).
    Řádky se převedou na segmenty stejným kódem jako sešity (build_data.Builder.to_segments),
    takže sedí-li součet segmentů s řádkem „náklady celkem“, je vytěžení kontrolované."""
    cfg = json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))
    got = extract(pdf_bytes, filename)
    ins, got_year = str(got.get("insurer") or "").strip()[:3], got.get("year")
    if year is not None and got_year != int(year):
        raise UploadError(f"Zadali jste rok {year}, ale výroční zpráva je za rok {got_year}. Opravte rok, nebo nahrajte zprávu za {year}.")
    year = got_year
    if not (len(ins) == 3 and ins.isdigit()):
        raise UploadError(f"Ve zprávě jsem nenašel kód pojišťovny (111, 201 …), AI vrátila „{got.get('insurer')}“.")
    periods = [p for p in cfg["periods"] if p["year"] == year and p["kind"] == "actual"]
    if not periods:
        have = ", ".join(str(p["year"]) for p in cfg["periods"] if p["kind"] == "actual")
        raise UploadError(f"Zpráva je za rok {year}, simulátor ale počítá se skutečností jen za roky {have}.")
    p = periods[0]
    raw = {}
    for r in got.get("rows", []):
        code = str(r.get("code") or "").strip()
        if code and code not in raw:
            raw[code] = {ins: float(r.get("value") or 0)}
    total_row = cfg.get("totalRow", "I.")
    if total_row not in raw:
        raise UploadError(f"Ve vytěžené tabulce chybí řádek „{total_row}“ (náklady na zdravotní služby celkem). Je to výroční zpráva zdravotní pojišťovny?")
    b = build_data.Builder(dict(cfg, aggregates={}), ROOT / "data")
    b.insurers = [ins]
    layouts = [p["costs"].get("rowLayout", "new")] + [k for k in cfg["rowLayouts"] if k != p["costs"].get("rowLayout", "new")]
    err = None
    with _lock:
        build_data.WARNINGS = warnings = []
        try:
            for lay in layouts:  # číslování řádků se mezi roky mění, zkusíme i druhé rozložení
                try:
                    res = b.to_segments(raw, {r.get("code"): r.get("label", "") for r in got.get("rows", [])}, lay, f"{filename}")
                    break
                except build_data.BuildError as e:
                    err = err or e
            else:
                raise UploadError(f"Čísla ze zprávy nedávají dohromady celkové náklady: {err}")
        finally:
            build_data.WARNINGS = None
    return {"insurer": ins, "name": got.get("insurer_name") or cfg.get("insurerNames", {}).get(ins, ins), "year": year,
            "period": p["key"], "costs": res[ins], "aggregates": cfg["aggregates"], "warnings": warnings[:10],
            "page": got.get("table_page")}
