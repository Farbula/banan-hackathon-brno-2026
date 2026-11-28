"""Kontrola AI vrstvy bez API klíče: místo Claude API podstrčíme falešného klienta
a ověříme tvar požadavku, schémata a ošetření chyb. Nic se neplatí.

Spuštění:  python tests/test_ai.py   (z kořene repozitáře)
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from server import ai  # noqa: E402

calls = []


class _Block:
    def __init__(self, text):
        self.type, self.text = "text", text


class _Resp:
    def __init__(self, payload, stop):
        self.stop_reason = stop
        self.content = [_Block(json.dumps(payload, ensure_ascii=False))]


class _Messages:
    def __init__(self, payload, stop):
        self.payload, self.stop = payload, stop

    def create(self, **kw):
        calls.append(kw)
        return _Resp(self.payload, self.stop)


class FakeClient:
    def __init__(self, payload, stop="end_turn"):
        self.beta = type("Beta", (), {"messages": _Messages(payload, stop)})()


def check_schema(schema, where):
    """Strukturovaný výstup: všechna pole povinná a žádná navíc (jinak API vrátí 400)."""
    assert schema.get("additionalProperties") is False, f"{where}: chybí additionalProperties: false"
    missing = set(schema["properties"]) - set(schema["required"])
    assert not missing, f"{where}: pole nejsou v required: {missing}"


def check_request(kw, where):
    assert kw["model"] == ai.MODEL, f"{where}: model {kw['model']}"
    assert "thinking" not in kw, f"{where}: parametr thinking na tomto modelu nepatří do požadavku"
    fmt = kw["output_config"]["format"]
    assert fmt["type"] == "json_schema", f"{where}: formát {fmt['type']}"
    check_schema(fmt["schema"], where)
    assert kw.get("fallbacks") == "default" and "server-side-fallback-2026-07-01" in kw.get("betas", []), \
        f"{where}: chybí záložní model při odmítnutí"


def test_why():
    payload = {"answer": "Saldo je záporné.", "reasons": ["a"], "sources": ["DZ ÚV 2027, str. 8"], "not_in_data": ""}
    ai._client = FakeClient(payload)
    assert ai.why("Proč?", "Přehled", "Saldo 2027 | −0,67", "metodika") == payload
    check_request(calls[-1], "why")
    assert "Proč?" in calls[-1]["messages"][0]["content"]


def test_scenario():
    payload = {"kind": "scenario", "ins": "201", "baseMode": "os", "incomeAdjPct": -2, "groupAdj": [],
               "sensitivity": [], "outlookIncomeAdjPct": 0, "interpretation": "x", "unsupported": ""}
    ai._client = FakeClient(payload)
    out = ai.scenario("Co když příjmy klesnou o 2 %?", ["Nemocnice"],
                      [{"id": "s1", "label": "Riziko", "value": -1e6}], ["ALL", "201"], "201")
    assert out["kind"] == "scenario"
    check_request(calls[-1], "scenario")


def check_nested(schema, where):
    """Strukturovaný výstup i ve vnořených objektech: všechna pole povinná a žádná navíc."""
    if schema.get("type") == "object":
        check_schema(schema, where)
        for k, v in schema["properties"].items():
            check_nested(v, f"{where}.{k}")
    elif schema.get("type") == "array":
        check_nested(schema["items"], f"{where}[]")


def test_ask():
    payload = {"kind": "scenario", "answer": "Nastavuji nemocnice +1 p. b. pro VoZP.", "reasons": [], "sources": [],
               "navigate": {"tab": "scenare", "ins": "201", "seg": ""}, "apply_scenario": True,
               "scenario": {"ins": "201", "baseMode": "os", "incomeAdjPct": 0, "groupAdj": [{"group": "Nemocnice", "pp": 1}],
                            "sensitivity": [], "outlookIncomeAdjPct": 0},
               "export_pdf": False, "unsupported": ""}
    ai._client = FakeClient(payload)
    enums = {"tabs": [{"id": "prehled", "name": "Pojišťovny"}, {"id": "scenare", "name": "Scénáře"}],
             "insurers": [{"id": "ALL", "name": "Všechny"}, {"id": "201", "name": "VoZP"}],
             "groups": ["Nemocnice"], "sensitivity": [{"id": "s1", "label": "Riziko", "value_mld": -1.0}],
             "segments": [{"id": "nem", "name": "Nemocnice"}]}
    out = ai.ask("Co když nemocnice dostanou o 1 % víc?", [{"question": "Proč?", "answer": "Protože."}],
                 {"tab": "prehled", "ins": "201"}, "Saldo 2027 | −0,67", "metodika", enums)
    assert out == payload
    check_request(calls[-1], "ask")
    check_nested(calls[-1]["output_config"]["format"]["schema"], "ask")
    sent = json.loads(calls[-1]["messages"][0]["content"])
    assert sent["otazka"].startswith("Co když") and sent["historie"] and sent["kontext"]["ins"] == "201"


def test_errors_are_readable():
    payload = {"answer": "", "reasons": [], "sources": [], "not_in_data": ""}
    for stop, words in (("refusal", "odmítl"), ("max_tokens", "useknuta")):
        ai._client = FakeClient(payload, stop)
        try:
            ai.why("q", "s", "c", "m")
        except ai.AIError as e:
            assert words in str(e), f"{stop}: {e}"
        else:
            raise AssertionError(f"{stop}: chyba se neohlásila")


def test_server_routes():
    from server.main import app
    paths = {r.path for r in app.routes}
    for p in ("/api/health", "/api/ask", "/api/scenario", "/api/explain", "/api/why", "/api/extract-upload", "/api/build-data"):
        assert p in paths, f"chybí endpoint {p}"


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
        print(f"OK  {t.__name__}")
    print(f"Všech {len(tests)} kontrol AI vrstvy prošlo.")
