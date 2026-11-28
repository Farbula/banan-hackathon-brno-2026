# Simulátor dopadů úhradové vyhlášky

Webová stránka pro výzvu VoZP na Hack jak Brno 2026. Ukazuje náklady na péči po segmentech pro každou pojišťovnu, prognózu 2027 podle ÚV 2027, výhled 2028–2029, srovnání pojišťoven, scénáře, ověření výpočtu na minulých letech a AI asistenta.

## Spuštění (se serverem a AI)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
export ANTHROPIC_API_KEY=...        # klíč z console.anthropic.com
.venv/bin/uvicorn server.main:app --port 8765
```

Pak otevřít http://localhost:8765. Bez API klíče funguje všechno, AI asistent odpovídá v demo režimu (viz níže).

Jen statická stránka bez AI: `cd web && python3 -m http.server 8765`.

## Nasazení na veřejnou adresu (pro porotu)

Repozitář je připravený pro **Render** (`render.yaml`) i **Railway** (`Procfile`, `.python-version`). Stránka i AI běží z jednoho serveru.

**Render (doporučeno):**
1. Na render.com se přihlásit přes GitHub a povolit přístup k repozitáři `banan-hackathon-brno-2026` (je soukromý).
2. New → **Blueprint** → vybrat repozitář. Render načte `render.yaml` (služba `banan-simulator`, větev `main`, Frankfurt).
3. Na dotaz zadat `ANTHROPIC_API_KEY`. Klíč zůstane jen v nastavení Renderu, **nikdy ho nedávejte do repozitáře**. Bez klíče web běží v demo režimu.
4. Po nasazení otevřít `https://<název>.onrender.com` a zkontrolovat `/api/health` (`api_key: true`, `limits`).
5. QR kód: z adresy vyrobit QR (např. v prohlížeči Chrome: Sdílet → Vytvořit QR kód) a vložit na poslední slajd.

**Railway:** New Project → Deploy from GitHub repo → v Variables nastavit `ANTHROPIC_API_KEY`, `TRUST_PROXY=1` a limity níže. Start příkaz se vezme z `Procfile`.

**Limity** (`server/limits.py`), aby nikdo s odkazem neutratil naše kredity:
| Proměnná | Výchozí | Co dělá |
| --- | --- | --- |
| `AI_PER_MINUTE` | 12 | volání AI za minutu z jedné IP (otázka v chatu = 2 volání) |
| `AI_PER_DAY` | 400 | volání AI za den pro celý web, pak AI odpovídá v demo režimu |
| `UPLOAD_PER_MINUTE` | 4 | nahrání sešitů za minutu z jedné IP |
| `TRUST_PROXY` | – | `1` na hostingu za proxy: IP z poslední položky `X-Forwarded-For` (nedá se podvrhnout) |

Hodnota `0` limit vypne. Při překročení server vrátí 429 se srozumitelnou hláškou a chat odpoví v demo režimu.

**Pozor na bezplatný plán Renderu:** po 15 minutách bez návštěvy služba usne a první načtení pak trvá asi minutu. **Pár minut před prezentací stránku otevřete**, ať je vzhůru.

## AI asistent

AI asistent je **panel vpravo**, dostupný z každé záložky (tlačítko „Zeptat se AI“ v záhlaví, na mobilu plovoucí tlačítko, zkratka **Ctrl/⌘+J**). Jedno pole na otázku, konverzace jako chat:

- **Vysvětlení** („Proč je saldo záporné?“): AI dostane text záložky, na kterou se uživatel dívá, a metodiku, odpoví jen z nich se zdroji („Proč a zdroje“ je sbalené).
- **Scénář** („Co když nemocnice dostanou o 1 % víc?“): AI nastaví scénář, čísla spočítá `web/model.js`, AI je jen popíše. Odpověď má dlaždice se saldem 2027–2029.
- **Ovládání stránky** („Ukaž ZPMV“, „Ukaž praktické lékaře“, „Přepni na srovnání“): AI vrací akce z pevného seznamu (záložka, pojišťovna, segment, scénář, export PDF). Stránka je ověří (`sanitize` v `assistant.js`) a provede přes `window.APP`; u každé změny je **Vrátit zpět**.
- **Paměť:** posledních 4–6 výměn, takže funguje „a pro ZPMV?“ nebo „a k tomu příjmy −1 %“.
- Stejná otázka bez změny stavu se nepřidá znovu, **Vymazat** smaže konverzaci.
- Režimy: **živá AI** (server s `ANTHROPIC_API_KEY`, endpoint `/api/ask` + `/api/explain`), jinak **demo** (`DEMO.ask` v `web/demo.js`, bez klíče i bez internetu). Když živá AI selže, odpověď se vezme z dema.
- Záložka „AI asistent“ obsahuje stav serveru a **Čtečku vyhlášky** (AI vytěží z PDF důvodové zprávy tabulku růstu po segmentech).

## Demo režim (bez API klíče a bez internetu)

Když server neběží nebo nemá `ANTHROPIC_API_KEY`, AI asistent se sám přepne do demo režimu (`web/demo.js`) a označí to štítkem „Demo režim“. Stačí i statická stránka: `cd web && python3 -m http.server 8765`.

- **Vysvětli a zdůvodni:** asi 20 připravených otázek (saldo, rozpětí, standardizovaní pojištěnci, indexy, příjmy, výhled, přesnost…). Čísla v odpovědích počítá živě model pro vybranou pojišťovnu a scénář. Vlastní otázka se přiřadí podle klíčových slov (česky i slovensky), jinak nabídne podobné otázky.
- **Zeptej se simulátoru:** jednoduchý rozbor věty: pojišťovna, skupina péče, číslo v % / p. b. / mld., příjmy, výhled, rizika MZ (Alzheimer, e-žádanka…). Scénář spočítá model stejně jako s AI.
- **Čtečka vyhlášky:** u zabudovaných důvodových zpráv ukáže ručně ověřené hodnoty z `data/mz/`. Vlastní PDF potřebuje živou AI.
- Když živá AI za běhu selže (síť, kredit), odpověď se vezme z demo režimu.
- Chart.js je v `web/vendor/`, grafy fungují i bez internetu.

Novou otázku přidáte do pole `FAQ` v `web/demo.js` (`keys` = kmeny slov bez diakritiky, `a` = funkce, která vrací odpověď z živých čísel).

## Přegenerování dat

```bash
.venv/bin/python tools/build_data.py
# data mimo repozitář:  UHRADOVKA_DATA=/cesta/k/data .venv/bin/python tools/build_data.py
python3 tools/build_hospitals.py   # záložka Nemocnice Brno
```

## Soubory

| Soubor | Obsah |
| --- | --- |
| `tools/build_hospitals.py` | CSV z `data/<nemocnice>/` (výroční zprávy nemocnic) → `web/hospitals.js` |
| `tools/build_data.py` | Načtení sešitů, sjednocení segmentů, parametry MZ s odkazem na stránku zdroje → `web/data.js` |
| `web/model.js` | Výpočet: prognóza 2027, výhled, backtest 2025 a 2026, kontrola proti MZ |
| `web/app.js` | Stránka: přehled, struktury péče, srovnání pojišťoven, scénáře, ověření, metodika |
| `web/assistant.js` | Záložka AI asistent (dotazy a čtečka vyhlášky) |
| `server/main.py` | FastAPI: obsluhuje `web/` a `/api/scenario`, `/api/explain`, `/api/why`, `/api/extract` |
| `server/ai.py` | Volání Claude API, JSON schémata, porovnání vytěžených čísel |

## Ověřené výsledky

- Prognóza 2027 za celý systém: 583,66 mld. Kč, shodně s důvodovou zprávou MZ.
- Test na roce 2025: chyba −1,1 % za systém (vlastní odhad MZ tehdy −2,3 %).
- Kontrola plánu 2026: chyba −0,3 % proti plánům pojišťoven.
- Ve všech sešitech dává součet segmentů přesně řádek „celkem“.

## Standardizovaní pojištěnci

Srovnání pojišťoven počítá náklady na **standardizovaného pojištěnce**, aby nezáleželo na věkové struktuře klientů. Počty nejsou v datech přímo, odvozujeme je z přerozdělení: `std. pojištěnci = všichni pojištěnci × podíl pojišťovny na pojistném po přerozdělení` (ř. 3 Základního fondu, ZPP 2026). Index (std. / skutečný počet) vychází od 0,92 (ČPZP, OZP) po 1,035 (VZP).

## Nezávislý odhad skutečnosti 2026

Struktury péče ukazují vedle plánu ZPP 2026 i očekávanou skutečnost podle MZ (plán opravený ministerstvem) a **nezávislý odhad**: `skutečnost 2025 × indexy ÚV 2026 × (1 + 1,15 %)`, kde přirážka je podhodnocení stejného postupu v testu na roce 2025 (`MODEL.ownEstimate`). Celý systém: MZ 556,1 mld. Kč, nezávislý odhad 563,2 mld. Kč (+1,3 %).

Ve Scénářích lze přepínačem „Z čeho vycházíme pro rok 2026 → Nezávislý odhad“ (`baseMode: "own"`) spočítat prognózu 2027 z tohoto základu. Celý systém pak má saldo 2027 −7,2 mld. Kč místo +0,3, VoZP −1,26 místo −0,67.

## Rozpětí salda

U salda se ukazuje rozpětí podle toho, jak se model mýlil na minulých letech (`MODEL.uncertainty`, `forecast().band`). Náklady: chyba testu na roce T−2 pro danou pojišťovnu, aspoň chyba za celý systém. Příjmy: chyba odhadu příjmů MZ pro T−2 a posun podílu pojišťovny na příjmech mezi T−3 a T−2. Spojení `saldo ± √((chyba nákladů × náklady)² + (chyba příjmů × příjmy)²)`, výhled T+1 a T+2 × √2 a × √3. Není to interval spolehlivosti s pravděpodobností, ale typická chyba modelu. VoZP 2027: −0,67 mld. Kč, rozpětí −1,37 až +0,04.

## Záložka Nemocnice

Pohled nemocnice: úhrady od všech pojišťoven (výroční zpráva 2025) a odhad 2026–2027. Úhrady rostou stejně jako segmenty `nem` + `jpl` a `nem_cl` za celý systém (základ 2026 jako v prognóze, index ÚV 2027 vč. úprav ze Scénářů). Zatím jen FNUSA.

## Kontrola (testy)

Na každém pull requestu a po pushi do `dev` a `main` běží GitHub Actions (`.github/workflows/kontrola.yml`). Nemergujte, dokud kontrola nesvítí zeleně.

```bash
node --test tests/          # čísla: 583,66 mld. Kč, backtesty 2025 a 2026, součty, std. pojištěnci
python tests/test_ai.py     # AI vrstva s falešným klientem (bez API klíče, nic se neplatí)
python tests/test_limits.py # limity otázek na AI a nahrání sešitů
python tests/test_import.py # nahrání vlastních sešitů (.xlsx)
```

Když po úmyslné změně dat nebo metodiky test spadne, opravte očekávanou hodnotu v `tests/model.test.js` a do PR napište proč.

## Import vlastních dat (tlačítka „Přidat vyhlášku“ a „Přidat data“ vedle Exportovat PDF)

Úpravy platí jen v otevřeném prohlížeči, do dat se nic neukládá. Soubor jde nahrát přes menu nebo přetáhnout na příslušné tlačítko.

V obou menu je **povinný rok**, bez něj se soubor nenahraje (ani přetažením):
- **Přidat vyhlášku**: rok ÚV, jen roky, pro které simulátor parametry má (`data/mz/`). Import změní parametry právě toho roku. Soubor s jiným rokem (JSON `year` / `source`, rok vytěžený z PDF) se odmítne.
- **Přidat data**: u sešitů a scénáře rok ÚV, pro kterou jsou. Sešity se odmítnou, když nesedí s `target` v configu (pro jiný rok nahrajte vlastní `config.json`). Scénář jen pro ÚV, kterou simulátor právě počítá. U výroční zprávy rok, za který je, a musí sedět s rokem ve zprávě. Server dostane rok v poli `year` a kontroluje ho také.

**Přidat vyhlášku** (.pdf, .xlsx, .json, .csv), „Vrátit původní vyhlášku“:
- **PDF důvodové zprávy MZ**: tabulku nákladů po segmentech vytěží AI (`POST /api/extract-upload`, potřebuje `ANTHROPIC_API_KEY`), chybějící segmenty zůstanou původní a stránka ukáže, kolik hodnot sedí s ručně ověřenými.
- **XLSX**: první list ve stejném tvaru jako CSV indexů níže (`POST /api/xlsx-table` ho jen přečte).
- JSON parametrů MZ a CSV indexů jako dosud.

**Přidat data** (.xlsx, .csv, .pdf, scénář .json), „Vrátit původní data“:
- **Účty pojišťoven jako .xlsx nebo .csv** (lze kombinovat). CSV je jeden list: `<sešit>.csv` pro jednolistový sešit, u sešitů s více listy `<sešit>__<název listu>.csv` (např. `Základní fond zdravotního pojištění - VZ 2025__2 ZFZP saldo.csv` a `…__1 ZUK.csv`). Oddělovač `;`, `,` nebo tabulátor, kódování UTF-8 i Windows-1250.
- **Výroční zpráva pojišťovny (.pdf)**: AI vytěží tabulku nákladů na zdravotní služby (`POST /api/insurer-report`), server řádky převede na segmenty stejně jako sešity a odmítne výsledek, když součet segmentů nesedí s celkovými náklady. Nahradí skutečnost té pojišťovny za rok zprávy (jen roky, které jsou v `config.json` jako skutečnost), souhrny SZP a všech pojišťoven se přepočítají. Příjmy a fond zůstanou ze sešitů.
- Scénář (.json) a stažení aktuálního scénáře.

- **Scénář (.json)**: `ins`, `baseMode`, `incomeAdjPct`, `groupAdjPct` (`{"Nemocnice": 1.5}`), `sensitivity` (pole id rizik), `outlookCostPct`, `outlookIncomeAdjPct`. Vzor: „Stáhnout aktuální scénář“.
- **Parametry vyhlášky MZ (.json)** ve tvaru `data/mz/uv<rok>.json`: `seg` (`[základ, odhad, (ZPP)]`), volitelně `income`, `other_funds`. Použijí se pro cílový rok.
- **Indexy segmentů (.csv)**, oddělovač `;` nebo `,`: sloupec `segment` (klíč nebo název) a `index` (1,035), nebo `rust_pct` (3,5), nebo `zaklad` + `odhad`. Vzor: „Stáhnout vzor indexů“.

- **Účty pojišťoven (.xlsx)**, menu „Nahrát účty pojišťoven“ nebo přetažení sešitů na tlačítko: sešity nákladů na zdravotní služby a základního fondu pojmenované jako v `data/config.json` (velikost písmen a diakritika nevadí). Pro jiný cílový rok (např. ÚV 2028) nahrajte i vlastní `config.json` a parametry MZ `uv<rok>.json`; co nenahrajete, vezme se z `data/`. Zpracuje je **server** (`POST /api/build-data`) stejným kódem jako `tools/build_data.py`, chyby vrátí srozumitelně (chybějící sešit, list, sloupec). Výsledná data platí jen v otevřené záložce prohlížeče (sessionStorage), nikam se neukládají. Pruh důvěryhodnosti se skryje a AI dostane poznámku, že čísla jsou z nahraných sešitů. Na statickém hostingu bez serveru nefunguje.

„Vrátit původní vyhlášku“ obnoví parametry MZ z `web/data.js`, „Vrátit původní data“ po nahrání sešitů vrátí data simulátoru.

Kontrola: `python tests/test_import.py` (sešity vyrobí `tests/make_workbooks.py`, i posunuté na ÚV 2028).
