# Čo treba urobiť – tím Banán

Úlohy pre celý tím. Kto si niečo berie, napíše do riadku `Kto:` svoje meno, aby sme nerobili to isté dvakrát.

**Ako pracujeme:** každý na svojej vetve (`feature/<meno>`) → pull request do `dev`. Do `main` ide len to, čo odovzdávame.
**Pravidlo:** nemergovať, kým kontrola (GitHub Actions) nesvieti zeleno. Nemeníme ID prvkov v `index.html`, `app.js` na ne nadväzuje.

**Stav k 28. 11. 2026:** `main` = `dev` = verzia **1.8**.
- v1.5 prémiový vzhľad · v1.6 výhľad nákladov v Scenároch, nemocnice → scenár · v1.7 nahrávanie zošitov poisťovne (.xlsx) · v1.8 nezávislý odhad základu 2026
Podrobnosti k otvoreným úlohám sú v [issues na GitHube](https://github.com/Farbula/banan-hackathon-brno-2026/issues), číslo je pri úlohe.

---

## Najbližšie kroky (pred odovzdaním)

Zoradené podľa dôležitosti. Kto si niečo berie, napíše sa do riadku.

| # | Úloha | Issue | Kto |
| --- | --- | --- | --- |
| 1 | AI raz spustiť naostro s API kľúčom | #15 | |
| 2 | Obmedziť AI (limit otázok a denný strop), potom nasadiť na verejnú adresu a pridať QR kód | #17, #16 | |
| 3 | Demo na 3 minúty, nacvičiť, záložné snímky obrazovky | #26 | |
| 4 | Prezentácia pre porotu (pozri 4.1) | | |
| 5 | Pripraviť odpovede na otázky poroty: príjmy, pásmo neistoty, nemocnice | #20, #21, #22 | |
| 6 | README pre porotu | #25 | |
| 7 | Drobnosti v textoch („zhorší“, „Zisk 2025“) | #19 | |

---

## 1. UI a UX dizajn

**Kto:** Peter (+ kto chce pomôcť)
**Cieľ:** porota aj vedenie poisťovne musia do 5 sekúnd pochopiť hlavný výsledok a vedieť, kde čo nastaviť.

- [x] Scénáre: ovládanie vľavo, výsledok vpravo prilepený; na mobile saldo v lište dole
- [x] Prepínač „Podle MZ (doporučeno)“ / „Plán pojišťoven“ namiesto žargónu
- [x] Menu v skupinách, „Ověření výpočtu“ a „Metodika“ bokom ako „Jak počítáme“
- [x] Pri zmene poisťovne sa zvýraznia zmenené čísla
- [x] Mostíkový graf salda 2026 → 2027
- [x] Plynulá animácia čísel
- [x] Scenár v odkaze (URL), tlačidlo „Kopírovat odkaz“
- [x] Emoji nahradené jednotnými značkami
- [x] Značka Banán: logo, banánový a čistý vzhľad, prepínač v pätičke
- [x] **Prémiový vzhľad** (Peter, PR #30):
  - pruh dôveryhodnosti pod nadpisom
  - pásmo neistoty ako škála, štítok Deficit / Přebytek / Na hraně
  - mini grafy v KPI
  - hľadanie Ctrl+K
  - jemnejšie povrchy a odhaľovanie kariet
- [ ] **Záverečná kontrola** (#27):
  - [x] mobil (375 px)
  - [x] žiadne vodorovné scrollovanie
  - [ ] kontrast textu (WCAG AA): na Prehľade takmer všetko OK, podnadpis má 4,1 : 1, ostatné záložky neoverené
  - [ ] ovládanie klávesnicou: viditeľný focus je pridaný, celú stránku ešte nikto neprešiel len klávesom Tab
- [x] **Stránka podobná [Mercury dashboardu](https://demo.mercury.com/dashboard) bez straty banánovej identity** (lolo6prsty): prémiový vzhľad je prvý krok. Ďalej napr. bento mriežka KPI na Prehľade, tichšie farby grafov.

---

## 2. Zovšeobecniť na ľubovoľné vstupné dáta ✅ väčšinou hotovo

**Kto:** matkurbel-cmd
**Cieľ:** keď MZ vydá vyhlášku na ďalší rok (napr. ÚV 2028), stačí dodať nové súbory a stránka funguje bez prepisovania kódu.

- [x] **Konfigurácia `data/config.json`:** cieľový rok, obdobia so súbormi a typom, rast miezd MF
- [x] **`build_data.py` číta všetko z `config.json`**
- [x] **Kontrola vstupu:** chýbajúci súbor, list, stĺpec alebo poisťovňa → zrozumiteľná chyba (`BuildError`)
- [x] **`model.js` počíta relatívne k cieľovému roku `T`:** základ `T−1`, výhľad `T+1` a `T+2`, jedna funkcia `backtest(rok)`
- [x] **`app.js` berie roky a čísla z dát** (Metodika aj nadpisy)
- [x] Výsledky so súčasnými dátami sa nezmenili: 583,66 mld. Kč, test 2025 = −1,1 %, kontrola plánu 2026 = −0,3 % (strážia to testy)
- [ ] **Parametre MZ z PDF:** indexy segmentov a citlivostná analýza sú zatiaľ prepísané ručne v `data/mz/uv<rok>.json`. Vyťažiť ich Čtečkou vyhlášky (`/api/extract`) a ručné hodnoty nechať ako kontrolu.
- [x] **Skúška „ÚV 2028“ v CI:** `tests/test_import.py` pri každom PR vyrobí zošity posunuté o rok a overí, že sa dáta postavia pre ÚV 2028
- [x] **Nahrávanie vlastných zošitov na stránke** (Peter, v1.7): Import → „Nahrát účty pojišťoven (.xlsx)“. Server ich spracuje rovnakým kódom ako `build_data.py`, s vlastným `config.json` aj pre iný rok. Dáta platia len v otvorenej záložke, AI dostane poznámku. Popis v `SIMULATOR.md`.
- [x] **Nezávislý odhad základu 2026** (Legersky0, v1.8): v Scenároch tretia voľba popri „Podle MZ“ a „Plán pojišťoven“. Skutočnosť 2025 × index ÚV 2026 + 1,15 % (chyba metódy z testu 2025). VoZP: saldo 2027 −1,26 mld. Kč proti −0,67 podľa MZ.
- [ ] **Legersky0: pushnúť sešity `.xlsx` a PDF vyhlášok** do `data/` (#24). Bez nich nejde `build_data.py` ani živá Čtečka vyhlášky.

---

## 3. Návrhy z kritickej revízie

### 3.1 Pásmo neistoty pri salde ✅ hotovo
**Kto:** Legersky0 (zobrazenie ako škála: Peter)
- [x] `MODEL.uncertainty`, `forecast().band`, popis v Metodike, test v `tests/model.test.js`
- [x] VoZP: **−0,67 mld. Kč, rozpätie −1,37 až +0,04**; istý deficit aj s chybou modelu má len ZPMV
- [x] Zobrazenie: Prehľad (škála a štítok podľa pásma), graf, Srovnání pojišťoven, Scénáře, export PDF, Metodika
- **Pozor pri prezentácii:** nie je to štatistický interval s pravdepodobnosťou, ale typická chyba modelu na roku 2025, teda na jedinom meraní (#21).

### 3.2 Blokery pre demo
**Kto:** _________
- [x] **Demo režim AI bez API kľúča a bez internetu** (Legersky0): pripravené odpovede s živými číslami z modelu, jasne označené. Živá AI sa použije sama, keď je kľúč.
- [x] **Grafy fungujú offline:** Chart.js je v `web/vendor/`.
- [x] **Čtečka vyhlášky už nepadá s 500:** bez PDF vráti zrozumiteľnú správu, v demo režime ukáže overené hodnoty.
- [ ] **AI raz spustiť naostro s API kľúčom** (#15). Zaberie asi 10 minút a pár centov.
- [ ] **Obmedziť AI na verejnej adrese** (#17): limit otázok za minútu na IP a denný strop.
- [ ] **Nasadiť na verejnú adresu** (#16), napr. Render alebo Railway. API kľúč len v nastaveniach servera, nikdy v repe. QR kód do prezentácie.
- [ ] **Písma lokálne** (#23): Inter a Space Grotesk sa stále sťahujú z Google Fonts. Bez internetu sa použije systémové písmo, stránka funguje, ale vyzerá inak.

### 3.3 Automatická kontrola čísel ✅ hotovo
**Kto:** Peter
- [x] GitHub Actions pri každom PR a po pushi do `dev` a `main` (`.github/workflows/kontrola.yml`): 583,66 mld. Kč, backtesty, súčty, štandardizovaní poistenci, AI vrstva s falošným klientom
- [x] Úmyselná zmena indexov o 1 % test zachytí
- Ako spustiť lokálne: `SIMULATOR.md` → „Kontrola (testy)“.

### 3.4 Pripomienky lolo6prsty
- [x] zvýraznenie pod kurzorom: názvy poisťovní a nemocníc (čipy, zoznamy, riadky Srovnání) sa rozsvietia ako položka menu (`web/hover.css`)
- [x] **grafy prejsť podrobne:** osi, jednotky, popisky a legendy na všetkých záložkách (zatiaľ opravené Struktury péče a náklady na std. poistenca)
- [x] posuvník výhľadu nákladov ukazuje hodnotu a dopad (matkurbel-cmd)
- [x] AI asistent je jeden chat (otázka vpravo, odpoveď vľavo, psacie pole dole, „Nový chat“) namiesto okien, ktoré pribúdali pri každom kliknutí (Peter)
- [x] **scenáre pre nemocnice** (lolo6prsty): karta „Provoz nemocnice“ v Scenároch: ceny liekov a materiálu, energie a prevádzka, ostatné výnosy (posuvníky miezd, úväzkov, objemu péče a preplatenia péče navyše boli odstránené; model ich v `web/hospital.js` stále má). Šrafovaný úsek posuvníka = nemocnica by tam skončila v strate (pri ostatných posuvníkoch, ako sú); Hlavné číslo vo výsledku je výsledok hospodárenia 2027: pri strate sčervenie a pri zmene ukáže šípku, o koľko sa pohol (aj v spodnej lište na mobile). Výsledok hospodárenia 2027 a „mzdy unesú rast najviac X % ročne“. Výpočet `web/hospital.js`, testy `tests/hospital.test.js`.
- [x] **prevádzkové údaje z výročných správ** (lolo6prsty): hospitalizácie, lôžka, obložnosť, doba hospitalizácie, úväzky, platy, mzdový fond, operácie, case-mix MOÚ, so stranou v `data/<nemocnica>/<nemocnica>-prevadzka.csv`
- [x] **podmienky úhrady nemocnici** (lolo6prsty): voľba „Vyhláška / Podle pojišťovny / Údaje od pojišťovny“ bola odstránená, úhrady nemocnici sa počítajú vždy podľa vyhlášky
- [ ] **nemocnice: overiť čísla z výročných správ** proti PDF (vyťažené automaticky, pri FN Brno sú na s. 34 prehodené popisky riadkov)
- [x] **odstrániť horné banery** pod nadpisom stránky (hotové v main, merge/tim-1640)
- [x] AI panel vpravo (Legersky0) odstránený, AI asistent je len chat v záložke AI (rozhodnutie Peter)
- [x] **import zjednodušený** (matkurbel): v menu „Přidat vyhlášku“ / „Přidat data“ len rok (predvyplnený rok ÚV, ktorú simulátor počíta) a jedno nahratie; „Vrátit původní“ je odkaz v hlásení po nahratí
- [ ] **posuvník miezd v scenári nemocnice:** rozhodnúť, či vrátiť (výsledok stále ukazuje „Mzdy unesú růst nejvýš X % ročně“, ale vyskúšať sa to nedá)
---

## 4. Ďalšie nápady

### 4.1 Prezentácia a odovzdanie
**Kto:** _________
- [ ] **Prezentácia na 5–7 slajdov:** problém → čo simulátor robí → overenie (583,66 = MZ, test 2025) → živé demo → čo ďalej → tím. Na poslednom slajde QR kód.
- [ ] **Záložné video dema** (1–2 minúty), keby nešiel projektor alebo internet.
- [ ] **Uzávierka funkcií:** dohodnúť čas, po ktorom do `main` ide už len oprava chýb a texty.
- [ ] **Koordinácia `style.css`:** kto kedy mení štýly, aby pri merge neboli konflikty. Nové veci radšej do samostatných súborov (ako `premium.css`).

### 4.2 Kontroly a testy
**Kto:** _________
- [ ] **Test demo režimu:** čísla v pripravených odpovediach (`web/demo.js`) sedia s modelom. Dnes ich nikto automaticky nekontroluje.
- [ ] **Export PDF po prémiovom vzhľade:** skontrolovať, že škála pásma, mini grafy a pruh dôvery vyzerajú v tlači dobre.
- [x] **Import:** formát JSON/CSV aj zošitov .xlsx je popísaný v `SIMULATOR.md`, nahrávanie zošitov stráži `tests/test_import.py` (8 kontrol)
- [ ] **Test importu JSON/CSV v prehliadači** (scenár, parametre MZ, indexy): dnes overené len ručne
- [ ] **Nezávislý odhad pri prezentácii:** prirážka 1,15 % stojí na jedinom teste roku 2025, rovnako ako pásmo neistoty (#21)

### 4.3 Obsah
**Kto:** _________
- [ ] **Metodika príjmov** (#20): porovnávame predikciu MZ 2027 s plánom poisťovne 2026 a príjmy delíme podľa podielu. Vyskúšať iné delenie a do Metodiky napísať, ako citlivý je na to výsledok.
- [ ] **Nemocnice** (#22): odhad úhrad je zjednodušený, pripraviť obhajobu a zvážiť rozpätie aj pre nemocnice.
- [ ] **Export scenára do CSV** pre vedenie poisťovne (PDF už je).
- [ ] **Náhľad odkazu:** obrázok a popis pre zdieľanie (Open Graph), aby odkaz poslaný porote vyzeral dobre v Teams, Slacku či e-maile.

---

## 5. Hypotéza: simulátor pre lekárov (po hackathone)

**Kto:** Peter (+ kto chce)
**Návrh:** [`docs/navrh-lekari.md`](docs/navrh-lekari.md) · diskusia v issue „Hypotéza: simulátor pre lekárov“

Rozšíriť simulátor z vedenia poisťovní a nemocníc aj na lekárov: **kedy narazím na strop úhrady** (PURO, maximálna úhrada), **koľko mi výkon prinesie za hodinu práce** a **mám na plán dosť ľudí**. Nie „AI odporučí najvýnosnejšie zákroky“, to je eticky aj právne problém.

- [ ] **Fáza 0:** krátky rozhovor s 2–3 lekármi, či ich to naozaj zaujíma
- [ ] prepísať vzorec PURO a maximálnej úhrady z finálnej ÚV 2027 a jeden príklad prepočítať ručne
- [ ] do prezentácie jeden slajd „Čo ďalej“ s mockupom Limitomera
- [ ] až potom kód: Limitomer pre jednu odbornosť (2–3 dni)
