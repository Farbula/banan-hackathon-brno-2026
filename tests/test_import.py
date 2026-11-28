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


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
        print(f"OK  {t.__name__}")
    print(f"Všech {len(tests)} kontrol nahrání sešitů prošlo.")
