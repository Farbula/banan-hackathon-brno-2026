"""Kontrola nahrání vlastních sešitů (.xlsx) přes /api/build-data.

Sešity vyrobí tests/make_workbooks.py z web/data.js, takže výsledek musí sedět se současnými daty.
Spuštění:  python tests/test_import.py
"""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from fastapi.testclient import TestClient  # noqa: E402

import make_workbooks  # noqa: E402
from server.main import app  # noqa: E402

from server import limits  # noqa: E402

limits.UPLOAD = limits.RateLimiter(0)  # testy posílají víc sešitů za minutu, limit má vlastní test
client = TestClient(app)
DATA = make_workbooks.load_data(ROOT / "web" / "data.js")


def workbooks(tmp, shift=0):
    cfg_path = make_workbooks.make(tmp, shift)
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    ddir = Path(tmp) / cfg.get("dataDir", "ucty-pojistoven")
    return cfg_path, sorted(ddir.glob("*.xlsx"))


def post(paths):
    files = [("files", (p.name, p.read_bytes(), "application/octet-stream")) for p in paths]
    return client.post("/api/build-data", files=files)


def test_same_data_from_workbooks():
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        r = post(xl)
        assert r.status_code == 200, r.text
        out = r.json()
        d = out["data"]
        assert out["target"] == DATA["meta"]["target"]
        assert d["insurers"] == DATA["insurers"]
        for p, c in DATA["costs"].items():
            for ins in ("ALL", "201"):
                assert abs(d["costs"][p][ins]["total"] - c[ins]["total"]) < 1, (p, ins)
        for p, f in DATA["fund"].items():
            assert abs(d["fund"][p]["ALL"]["saldo"] - f["ALL"]["saldo"]) < 1, p


def test_names_without_diacritics():
    """Soubor přejmenovaný bez diakritiky a malými písmeny se pořád přiřadí."""
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        renamed = []
        for p in xl:
            q = p.with_name(p.name.lower().replace("á", "a").replace("í", "i").replace("é", "e").replace("ě", "e"))
            p.rename(q)
            renamed.append(q)
        r = post(renamed)
        assert r.status_code == 200, r.text


def test_missing_workbook_is_readable():
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        r = post(xl[1:])
        assert r.status_code == 400
        assert "Chybí sešity" in r.json()["detail"] and xl[0].name in r.json()["detail"]


def test_other_year_with_own_config():
    """ÚV 2028: sešity posunuté o rok + vlastní config.json → cílový rok 2028 bez zásahu do kódu."""
    with tempfile.TemporaryDirectory() as tmp:
        cfg, xl = workbooks(tmp, shift=1)
        mz = sorted((Path(tmp) / "mz").glob("*.json"))
        r = post(xl + [cfg] + mz)
        assert r.status_code == 200, r.text
        assert r.json()["target"] == DATA["meta"]["target"] + 1
        assert str(DATA["meta"]["target"] + 1) in r.json()["data"]["mz"]


def test_rejects_other_files():
    r = client.post("/api/build-data", files=[("files", ("virus.exe", b"MZ", "application/octet-stream"))])
    assert r.status_code == 400 and ".xlsx" in r.json()["detail"]


def _as_csv(path):
    """Sešit → CSV soubory ve tvaru, který přijímá „Přidat data“ (jeden list, nebo <sešit>__<list>.csv)."""
    import csv
    import io
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    out = []
    for ws in wb.worksheets:
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";")
        for r in ws.iter_rows(values_only=True):
            w.writerow(["" if c is None else str(c).replace(".", ",") if isinstance(c, float) else c for c in r])
        name = path.stem + (".csv" if len(wb.worksheets) == 1 else f"__{ws.title}.csv")
        out.append((name, buf.getvalue().encode("cp1250")))
    return out


def test_csv_instead_of_xlsx():
    """Polovina sešitů jako CSV (Excel, středníky, Windows-1250) dá stejná data."""
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        files = []
        for i, p in enumerate(xl):
            files += _as_csv(p) if i % 2 == 0 else [(p.name, p.read_bytes())]
        r = client.post("/api/build-data", files=[("files", (n, c, "application/octet-stream")) for n, c in files])
        assert r.status_code == 200, r.text
        d = r.json()["data"]
        for p, c in DATA["costs"].items():
            assert abs(d["costs"][p]["ALL"]["total"] - c["ALL"]["total"]) < 1, p
        for p, f in DATA["fund"].items():
            assert abs(d["fund"][p]["ALL"]["saldo"] - f["ALL"]["saldo"]) < 1, p


def test_insurer_report_rows_to_segments():
    """Výroční zpráva (PDF): řádky z AI (zde z testovacího sešitu) → segmenty a kontrola součtu."""
    import openpyxl
    from server import upload
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        path = next(p for p in xl if p.name.startswith("Náklady") and "VZ 2025" in p.name)
        rs = [list(r) for r in openpyxl.load_workbook(path, data_only=True).worksheets[0].iter_rows(values_only=True)]
        hi = next(i for i, r in enumerate(rs) if any(str(c or "").startswith("201") for c in r))
        col = next(j for j, c in enumerate(rs[hi]) if str(c or "").startswith("201"))
        rows = [{"code": str(r[0]).strip(), "label": str(r[1] or ""), "value": float(r[col] or 0)}
                for r in rs[hi + 1:] if r[0] and isinstance(r[col], (int, float))]
        fake = lambda b, n: {"insurer": "201", "insurer_name": "VoZP", "year": 2025, "table_page": 1, "rows": rows}
        out = upload.insurer_report(b"", "vz.pdf", fake)
        assert out["period"] == "VZ2025"
        assert abs(out["costs"]["total"] - DATA["costs"]["VZ2025"]["201"]["total"]) < 1
        # chybný řádek: součet segmentů nesedí s celkem → srozumitelná chyba
        bad = [dict(r, value=r["value"] + 5000) if r["code"] == "1.1" else r for r in rows]
        try:
            upload.insurer_report(b"", "vz.pdf", lambda b, n: dict(fake(b, n), rows=bad))
            raise AssertionError("měla být chyba")
        except upload.UploadError as e:
            assert "nedávají dohromady" in str(e)


def test_year_must_match():
    """Rok zadaný na stránce musí sedět s cílovým rokem configu a s rokem výroční zprávy."""
    from server import upload
    with tempfile.TemporaryDirectory() as tmp:
        _, xl = workbooks(tmp)
        files = [(p.name, p.read_bytes()) for p in xl]
        assert upload.build(files, DATA["meta"]["target"])["target"] == DATA["meta"]["target"]
        try:
            upload.build(files, DATA["meta"]["target"] + 1)
            raise AssertionError("měla být chyba")
        except upload.UploadError as e:
            assert "config.json" in str(e)
    try:
        upload.insurer_report(b"", "vz.pdf", lambda b, n: {"insurer": "201", "year": 2025, "rows": []}, 2024)
        raise AssertionError("měla být chyba")
    except upload.UploadError as e:
        assert "2024" in str(e) and "2025" in str(e)


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
        print(f"OK  {t.__name__}")
    print(f"Všech {len(tests)} kontrol nahrání sešitů prošlo.")
