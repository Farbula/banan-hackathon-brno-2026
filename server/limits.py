"""Limity na veřejné adrese: kolik otázek na AI (a nahrání sešitů) smí jedna IP za minutu a celý server za den.

Bez limitu by kdokoli s odkazem mohl utrácet naše kredity za API. Nastavení přes proměnné prostředí:
    AI_PER_MINUTE      otázek na AI za minutu z jedné IP adresy (výchozí 12; jedna otázka v chatu = 2 volání)
    AI_PER_DAY         otázek na AI za den pro celý server (výchozí 400 volání)
    UPLOAD_PER_MINUTE  nahrání sešitů za minutu z jedné IP adresy (výchozí 4)
    TRUST_PROXY=1      IP adresu brát z hlavičky X-Forwarded-For (poslední záznam) (hosting za proxy, např. Render, Railway)
Hodnota 0 limit vypne. Počítadla jsou v paměti serveru, po restartu začínají od nuly.
"""
import os
import threading
import time
from collections import defaultdict, deque


def _env_int(name, default):
    try:
        return max(0, int(os.environ.get(name, default)))
    except ValueError:
        return default


class LimitExceeded(Exception):
    """Překročený limit, zpráva je pro uživatele."""


class RateLimiter:
    def __init__(self, per_minute, per_day=0, clock=time.time):
        self.per_minute, self.per_day, self.clock = per_minute, per_day, clock
        self._hits = defaultdict(deque)  # ip -> časy požadavků za poslední minutu
        self._day, self._day_count = None, 0
        self._lock = threading.Lock()

    def check(self, ip):
        now = self.clock()
        day = time.strftime("%Y-%m-%d", time.gmtime(now))
        with self._lock:
            if self.per_day:
                if day != self._day:
                    self._day, self._day_count = day, 0
                if self._day_count >= self.per_day:
                    raise LimitExceeded("Dnešní limit otázek na AI pro tento web je vyčerpaný. Simulátor dál počítá, "
                                        "AI asistent odpovídá v demo režimu. Zkuste to zítra.")
            if self.per_minute:
                q = self._hits[ip]
                while q and now - q[0] >= 60:
                    q.popleft()
                if len(q) >= self.per_minute:
                    wait = int(60 - (now - q[0])) + 1
                    raise LimitExceeded(f"Příliš mnoho otázek za minutu (nejvýš {self.per_minute}). Zkuste to za {wait} s.")
                q.append(now)
                # úklid: IP adresy bez požadavku za poslední minutu
                if len(self._hits) > 5000:
                    for k in [k for k, v in self._hits.items() if not v or now - v[-1] >= 60]:
                        del self._hits[k]
            if self.per_day:
                self._day_count += 1

    def status(self):
        return {"per_minute": self.per_minute, "per_day": self.per_day,
                "used_today": self._day_count if self._day == time.strftime("%Y-%m-%d", time.gmtime(self.clock())) else 0}


def client_ip(request):
    """IP klienta. Za proxy hostingu (TRUST_PROXY=1) poslední adresa z X-Forwarded-For: tu připsala
    proxy hostingu, kdežto začátek hlavičky si klient může podvrhnout a obejít tak limit."""
    if os.environ.get("TRUST_PROXY") == "1":
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            return fwd.split(",")[-1].strip()
    return request.client.host if request.client else "?"


AI = RateLimiter(_env_int("AI_PER_MINUTE", 12), _env_int("AI_PER_DAY", 400))
UPLOAD = RateLimiter(_env_int("UPLOAD_PER_MINUTE", 4))
