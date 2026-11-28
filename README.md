# Simulátor dopadů úhradové vyhlášky · tým Banán

**Hack jak Brno 2026, výzva VoZP ČR.** Webový simulátor, který z úhradové vyhlášky MZ spočítá, kolik bude zdravotní péče stát, kolik pojišťovny vyberou a jestli jim na to budou peníze. Pro každou pojišťovnu zvlášť, se scénáři „co když“ a s AI asistentem, který výsledky vysvětlí.

![Přehled: saldo VoZP 2027 s pásmem nejistoty](docs/img/prehled.png)

## Hlavní výsledky (ÚV 2027)

| | |
| --- | --- |
| **Náklady celého systému 2027** | **583,66 mld. Kč**, shodně s důvodovou zprávou MZ |
| **Test na minulosti** | model pustíme na rok 2025, kde už známe skutečnost: chyba **−1,1 %** za systém (MZ se tehdy spletlo o −2,3 %) |
| **Kontrola plánu 2026** | chyba −0,3 % proti zdravotně pojistným plánům pojišťoven |
| **VoZP 2027** | saldo **−0,67 mld. Kč**, s typickou chybou modelu **−1,37 až +0,04 mld. Kč**: nejde vyloučit deficit ani přebytek |
| **Jistý deficit i s chybou modelu** | jen ZPMV (−1,41 mld. Kč, rozpětí −2,71 až −0,12) |

Čísla hlídají automatické testy při každé změně kódu (GitHub Actions). Když by se výsledek posunul, změna se nesloučí.

## Co simulátor umí

- **Pojišťovny:** saldo 2027 pro každou pojišťovnu i celý systém, mostík od salda 2026 k 2027, co nejvíc táhne náklady, výhled do 2029.
- **Pásmo nejistoty:** u každého salda rozpětí podle toho, jak se model mýlil na minulých letech. Štítek *Deficit / Přebytek / Na hraně* podle pásma, ne podle jednoho čísla.
- **Scénáře:** pět připravených situací (vyhláška, naplní se rizika MZ, příležitosti, dražší nemocnice, slabší výběr) a posuvníky po skupinách péče. Výchozí základ 2026 podle MZ, podle plánů pojišťoven, nebo nezávislý odhad ze skutečnosti 2025. Scénář jde poslat odkazem.
- **Srovnání pojišťoven** včetně standardizovaných pojištěnců (přepočet podle věku).
- **Struktury péče:** náklady po segmentech péče (praktici, ambulance, nemocnice, léky…) s odkazem na paragraf a přílohu vyhlášky, porovnání s růstem podle MZ.
- **Nemocnice:** FN u sv. Anny, FN Brno, Masarykův onkologický ústav a Národní onkologické centrum Brno. Kolik dostanou od pojišťoven v letech 2026–2027 a jejich hospodaření.
- **Ověření výpočtu a Metodika:** test na roce 2025 po segmentech, všechny vzorce a zdroje.
- **AI asistent** (Claude) jako chat: na otázku „proč / jak“ odpoví z obsahu stránky a metodiky se zdrojem, otázku „co když“ převede na scénář (**čísla počítá model, ne AI**) a výsledek ukáže rovnou v odpovědi. *Čtečka vyhlášky* z PDF důvodové zprávy vytěží tabulku růstu. Bez API klíče běží v označeném demo režimu.
- **Vlastní data:** Import scénáře, parametrů MZ nebo celých sešitů pojišťoven (.xlsx), i pro další rok (např. ÚV 2028) bez zásahu do kódu.
- **Export PDF** aktuální záložky nebo celé zprávy, mobilní verze, hledání Ctrl+K.

| Scénáře | Mobil |
| --- | --- |
| ![Scénáře](docs/img/scenare.png) | <img src="docs/img/mobil.png" alt="Mobilní verze" width="260"> |

![Nemocnice](docs/img/nemocnice.png)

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

**Testy:** `node --test tests/` (čísla modelu), `python tests/test_ai.py` (AI vrstva), `python tests/test_import.py` (nahrání sešitů).

## Tým Banán

Peter (Farbula), Legersky0, matkurbel-cmd, lolo6prsty. Jak pracujeme: [CONTRIBUTING.md](CONTRIBUTING.md) · úkoly: [TODO.md](TODO.md).
