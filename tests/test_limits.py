"""Kontrola limitů pro AI a nahrání sešitů (server/limits.py). Bez API klíče, nic se neplatí.

Spuštění:  python tests/test_limits.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from server import limits  # noqa: E402
from server.main import app  # noqa: E402


class Clock:
    def __init__(self):
        self.t = 1_800_000_000.0

    def __call__(self):
        return self.t


def blocked(lim, ip="1.2.3.4"):
    try:
        lim.check(ip)
        return False
    except limits.LimitExceeded:
        return True


def test_per_minute_per_ip():
    c = Clock()
    lim = limits.RateLimiter(per_minute=3, clock=c)
    assert not any(blocked(lim) for _ in range(3))
    assert blocked(lim), "4. otázka za minutu musí být odmítnutá"
    assert not blocked(lim, "5.6.7.8"), "jiná IP adresa má vlastní limit"
    c.t += 61
    assert not blocked(lim), "po minutě zase projde"


def test_per_day_whole_server():
    c = Clock()
    lim = limits.RateLimiter(per_minute=0, per_day=5, clock=c)
    for i in range(5):
        assert not blocked(lim, f"10.0.0.{i}")
    assert blocked(lim, "10.0.0.99"), "denní strop platí pro celý server"
    c.t += 24 * 3600
    assert not blocked(lim), "další den se počítá znovu"


def test_zero_disables():
    lim = limits.RateLimiter(per_minute=0, per_day=0, clock=Clock())
    assert not any(blocked(lim) for _ in range(1000))


def test_message_is_readable():
    lim = limits.RateLimiter(per_minute=1, clock=Clock())
    lim.check("x")
    try:
        lim.check("x")
    except limits.LimitExceeded as e:
        assert "Zkuste to za" in str(e)
    else:
        raise AssertionError("mělo být odmítnuto")


def test_routes_return_429():
    """Limit je zapojený na AI endpointy: běží před voláním AI, takže to jde ověřit bez klíče."""
    old = limits.AI
    limits.AI = limits.RateLimiter(per_minute=2, clock=Clock())
    try:
        client = TestClient(app)
        codes = [client.post("/api/why", json={"question": "", "section": "all", "section_name": "x", "context": "", "methodology": ""}).status_code for _ in range(3)]
        assert codes[:2] == [400, 400], codes  # prázdná otázka: projde limitem, odmítne ji endpoint
        assert codes[2] == 429, codes
        assert "Příliš mnoho" in client.post("/api/scenario", json={}).json()["detail"]
        assert client.get("/api/health").status_code == 200, "health limit nemá"
    finally:
        limits.AI = old


def test_proxy_ip_cannot_be_spoofed():
    class Req:
        def __init__(self, xff):
            self.headers = {"x-forwarded-for": xff}
            self.client = type("C", (), {"host": "10.0.0.1"})()
    import os
    os.environ["TRUST_PROXY"] = "1"
    try:
        assert limits.client_ip(Req("6.6.6.6, 203.0.113.7")) == "203.0.113.7", "rozhoduje adresa, kterou připsala proxy"
    finally:
        del os.environ["TRUST_PROXY"]
    assert limits.client_ip(Req("6.6.6.6")) == "10.0.0.1", "bez TRUST_PROXY se hlavičce nevěří"


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
        print(f"OK  {t.__name__}")
    print(f"Všech {len(tests)} kontrol limitů prošlo.")
