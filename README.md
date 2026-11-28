<div align="center">

<img src="web/img/logo-icon.svg" alt="Banán" width="84">

# Simulátor dopadů úhradové vyhlášky

**Tým Banán · Hack jak Brno 2026 · výzva VoZP ČR**

Z úhradové vyhlášky MZ spočítá, kolik bude zdravotní péče stát, kolik pojišťovny vyberou a jestli jim na to budou peníze.<br>
Pro každou pojišťovnu zvlášť, se scénáři „co když“ a s AI asistentem, který výsledky vysvětlí.

[![Kontrola](https://github.com/Farbula/banan-hackathon-brno-2026/actions/workflows/kontrola.yml/badge.svg)](https://github.com/Farbula/banan-hackathon-brno-2026/actions/workflows/kontrola.yml)
[![Verze](https://img.shields.io/github/v/tag/Farbula/banan-hackathon-brno-2026?label=verze&color=FFD43B&labelColor=0D0E14)](https://github.com/Farbula/banan-hackathon-brno-2026/tags)
![Python](https://img.shields.io/badge/server-FastAPI-0D0E14)
![JS](https://img.shields.io/badge/web-vanilla%20JS%20%2B%20Chart.js-0D0E14)
![AI](https://img.shields.io/badge/AI-Claude-0D0E14)

[Výsledky](#hlavní-výsledky-úv-2027) · [Co umí](#co-simulátor-umí) · [Ukázky](#ukázky) · [Jak počítáme](#jak-počítáme-zkráceně) · [Spuštění](#spuštění) · [Tým](#tým-banán)

</div>

![Přehled: saldo VoZP 2027 s pásmem nejistoty](docs/img/prehled.png)

## Hlavní výsledky (ÚV 2027)

| | |
| --- | --- |
| **Náklady celého systému 2027** | **583,66 mld. Kč**, shodně s důvodovou zprávou MZ |
| **Test na minulosti** | model pustíme na rok 2025, kde už známe skutečnost: chyba **−1,1 %** za systém (MZ se tehdy spletlo o −2,3 %) |
| **Kontrola plánu 2026** | chyba −0,3 % proti zdravotně pojistným plánům pojišťoven |
| **VoZP 2027** | saldo **−0,67 mld. Kč**, s typickou chybou modelu **−1,37 až +0,04 mld. Kč**: nejde vyloučit deficit ani přebytek |
| **Jistý deficit i s chybou modelu** | jen ZPMV (−1,41 mld. Kč, rozpětí −2,71 až −0,12) |

> Čísla hlídají automatické testy při každé změně kódu (GitHub Actions). Když by se výsledek posunul, změna se nesloučí.

## Co simulátor umí

| | |
| --- | --- |
| **Pojišťovny** | Saldo 2027 pro každou pojišťovnu i celý systém, mostík od salda 2026 k 2027, co nejvíc táhne náklady, výhled do 2029. |
| **Pásmo nejistoty** | U každého salda rozpětí podle toho, jak se model mýlil na minulých letech. Štítek *Deficit / Přebytek / Na hraně* podle pásma, ne podle jednoho čísla. |
| **Scénáře** | Pět připravených situací (vyhláška, naplní se rizika MZ, příležitosti, dražší nemocnice, slabší výběr) a posuvníky po skupinách péče. Základ 2026 podle MZ, podle plánů pojišťoven, nebo nezávislý odhad ze skutečnosti 2025. Scénář jde poslat odkazem. |
| **Srovnání pojišťoven** | Vedle sebe všech 7 pojišťoven, včetně standardizovaných pojištěnců (přepočet podle věku). |
| **Struktury péče** | Náklady po segmentech (praktici, ambulance, nemocnice, léky…) s odkazem na paragraf a přílohu vyhlášky. Výběr porovnávaných let (skutečnost 2024–2025, plán 2026, očekávaná skutečnost MZ, nezávislý odhad, prognóza 2027, výhled) a porovnání s růstem podle MZ. |
| **Nemocnice** | FN u sv. Anny, FN Brno, Masarykův onkologický ústav a Národní onkologické centrum Brno: kolik dostanou od pojišťoven v letech 2026–2027, jejich hospodaření a scénář s posuvníky úhrad. |
| **Ověření a Metodika** | Test na roce 2025 po segmentech, všechny vzorce a zdroje. |
| **AI asistent** | Chat (Claude): na otázku „proč / jak“ odpoví z obsahu stránky a metodiky se zdrojem, „co když“ převede na scénář (**čísla počítá model, ne AI**). *Čtečka vyhlášky* z PDF důvodové zprávy vytěží tabulku růstu. Bez API klíče běží v označeném demo režimu. |
| **Vlastní data** | Přidat vyhlášku (parametry MZ) nebo sešity pojišťoven (.xlsx), i pro další rok (např. ÚV 2028) bez zásahu do kódu. |
| **Ostatní** | Export PDF aktuální záložky nebo celé zprávy, mobilní verze, hledání ⌘K / Ctrl+K. |

## Ukázky

| Scénáře | Struktury péče |
| --- | --- |
| ![Scénáře](docs/img/scenare.png) | ![Struktury péče](docs/img/struktury.png) |
| **Nemocnice** | **AI asistent** |
| ![Nemocnice](docs/img/nemocnice.png) | ![AI asistent](docs/img/ai.png) |

<p align="center"><img src="docs/img/mobil.png" alt="Mobilní verze" width="280"><br><sub>Mobilní verze</sub></p>

## Jak počítáme (zkráceně)

1. **Základ 2026:** náklady každé pojišťovny po segmentech ze zdravotně pojistného plánu 2026, opravené stejně jako u MZ na očekávanou skutečnost.
2. **Růst 2027:** každý segment × index z důvodové zprávy k ÚV 2027. Vyhláška sama růst neuvádí (stanoví hodnotu bodu, kapitaci, sazby), MZ ho přepočítá na segmenty a my ho přebíráme, aby součet seděl s oficiálním dopadem.
3. **Příjmy:** predikce MZ 605 mld. Kč rozdělená podle podílu pojišťovny.
4. **Saldo** = příjmy − náklady na péči − ostatní čerpání (fondy, provoz).
5. **Výhled 2028–2029:** stejný růst nákladů a příjmy podle růstu mezd z predikce MF. Je to model, ne vyhláška.

Podrobně v záložce *Metodika a zdroje* a v [SIMULATOR.md](SIMULATOR.md).

**Zdroje dat:** úhradové vyhlášky a důvodové zprávy MZ ČR 2025–2027, výroční zprávy a zdravotně pojistné plány pojišťoven, makroekonomická predikce MF ČR, výroční zprávy nemocnic.

## Spuštění

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt          # Windows: .venv\Scripts\pip
.venv/bin/uvicorn server.main:app --port 8765      # pak otevřít http://localhost:8765
```

Pro živou AI nastavte před spuštěním proměnnou `ANTHROPIC_API_KEY`. Bez ní stránka funguje celá, AI asistent odpovídá v demo režimu připravenými odpověďmi s živými čísly z modelu.

**Testy**

```bash
node --test tests/                 # čísla modelu a nemocnic
python tests/test_ai.py            # AI vrstva
python tests/test_import.py        # nahrání sešitů
python tests/test_limits.py        # limity dotazů na AI
```

## Struktura projektu

```
web/        stránka: model.js (výpočet), app.js (záložky a grafy), data.js (data), assistant.js + demo.js (AI)
server/     FastAPI: statické soubory a /api/* pro AI (ai.py), limity dotazů (limits.py)
data/       parametry vyhlášek MZ (mz/uv2025–2027.json) a data nemocnic
tools/      skripty, které ze zdrojových sešitů a PDF sestaví web/data.js
tests/      testy modelu, AI vrstvy, importu a limitů (běží v GitHub Actions)
docs/       obrázky do README a podklady
```

## Tým Banán

Peter ([Farbula](https://github.com/Farbula)) · [Legersky0](https://github.com/Legersky0) · [matkurbel-cmd](https://github.com/matkurbel-cmd) · [lolo6prsty](https://github.com/lolo6prsty)

Jak pracujeme: [CONTRIBUTING.md](CONTRIBUTING.md) · úkoly: [TODO.md](TODO.md) · podrobná dokumentace: [SIMULATOR.md](SIMULATOR.md)
