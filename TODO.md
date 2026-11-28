# Čo treba urobiť – tím Banán

Úlohy pre celý tím. Kto si niečo berie, napíše do riadku `Kto:` svoje meno, aby sme nerobili to isté dvakrát.

**Ako pracujeme:** každý na svojej vetve (`feature/<meno>`) → pull request do `dev`. Do `main` ide len to, čo odovzdávame.
Model (`web/model.js`) a dáta (`web/data.js`) meníme len v úlohe 2, nie pri dizajne.

---

## 1. UI a UX dizajn

**Kto:** Peter (+ kto chce pomôcť)
**Cieľ:** porota aj vedenie poisťovne musia do 5 sekúnd pochopiť hlavný výsledok a vedieť, kde čo nastaviť.

Čo sme našli pri prechádzaní stránky:

- [x] **Scénáre sú príliš dlhé na scrollovanie.** Výsledok je hore a ovládanie pod ním, takže pri posúvaní posuvníka výsledok nevidno.
  → Na počítači dať ovládanie vľavo a výsledok vpravo, prilepený. Na mobile dať saldo do lišty na spodku obrazovky.
- [x] **Výber „Výchozí základ 2026“ je žargón** („Plán ZPP 2026 korigovaný na očekávanou skutečnost“).
  → Prepínač s dvoma jasnými voľbami, napr. „Podle MZ (doporučeno)“ / „Plán pojišťoven“, a krátke vysvetlenie pod ním.
- [x] **7 záložiek je veľa a nemajú jasné poradie.** Hlavný príbeh je Přehled → Scénáře → Pojišťovny.
  → Hlavné záložky nechať, „Ověření výpočtu“ a „Metodika“ dať vizuálne bokom ako „Jak počítáme“.
- [x] **Nie je jasné, že výber poisťovne hore mení všetky záložky.**
  → Pri zmene krátko zvýrazniť zmenené čísla a v nadpisoch kariet uvádzať, pre koho to platí.
- [x] **Chýba vysvetlenie, prečo vychádza saldo tak, ako vychádza.**
  → Pridať „mostíkový“ graf: saldo 2026 → + príjmy → − náklady po skupinách → − fondy → saldo 2027.
- [x] **Zmena čísla nie je vidieť.**
  → Plynulá animácia čísel pri zmene posuvníka alebo poisťovne.
- [x] **Scenár sa nedá poslať ďalej.**
  → Uložiť nastavenie do odkazu (URL), tlačidlo „Kopírovat odkaz“. Porota si otvorí presne náš scenár.
- [x] **Emoji v kontrolách a v záložke AI** (✅ ⚠️ ✨) pôsobia lacno.
  → Nahradiť jednotnými značkami alebo farebnými bodkami.
- [ ] **Na záverečnú kontrolu:**
  - [x] mobil (375 px)
  - [ ] kontrast textu (WCAG AA)
  - [ ] ovládanie klávesnicou
  - [x] žiadne vodorovné scrollovanie

**Pravidlo:** nemeníme ID prvkov v `index.html`, `app.js` na ne nadväzuje.

---

## 2. Zovšeobecniť na ľubovoľné vstupné dáta

**Kto:** _________
**Cieľ:** keď MZ vydá vyhlášku na ďalší rok (napr. ÚV 2028), stačí dodať nové súbory a stránka funguje bez prepisovania kódu.

### Čo je dnes natvrdo v kóde
| Súbor | Čo je natvrdo |
| --- | --- |
| `tools/build_data.py` | Názvy sešitov (`…VZ 2024.xlsx`, `…ZPP 2026.xlsx`); tabuľky MZ prepísané ručne (`MZ_2025`, `MZ_2026`, `MZ_2027`); rast miezd MF (`MF_WAGES`) |
| `web/model.js` | Roky 2024–2029, cieľový rok `"2027"`, `ZPP2026`, funkcie `backtest2025` / `backtest2026`, výhľad `["2028","2029"]` |
| `web/app.js` | Asi 60 výskytov rokov v textoch a nadpisoch. Natvrdo sú aj čísla v Metodike (583,66 / 605 / 20,0 → 21,3 mld. Kč), poznámky k segmentom `jpl` a `stoma` a scenár „Dražší nemocnice“ (skupina „Nemocnice“). |
| `web/assistant.js`, `server/ai.py` | Roky v promptoch a v kontrole vyťažených čísel (2025–2027) |

### Návrh riešenia
- [ ] **Konfiguračný súbor `data/config.json`.** Obsahuje:
  - cieľový rok vyhlášky (`target: 2027`)
  - zoznam období so súborom a typom („skutečnost“ / „plán“ / „očekávaná skutečnost“)
  - cestu k PDF dôvodovej zprávy
  - rast miezd MF
- [ ] **`build_data.py` číta všetko z `config.json`:**
  - poisťovne a segmenty berie zo sešitov, nie zo zoznamu v kóde
  - neznámy segment iba nahlási, nespadne na ňom
- [ ] **Parametre MZ (indexy segmentov, citlivostná analýza) z PDF.**
  - Na vytiahnutie použiť existujúcu „Čtečku vyhlášky“ (`/api/extract`).
  - Ručne overené hodnoty ostanú ako kontrola.
- [ ] **`model.js` počíta relatívne k cieľovému roku `T`:**
  - základ je `T−1`
  - výhľad je `T+1` a `T+2`
  - jedna funkcia `backtest(rok)` namiesto dvoch
- [ ] **`app.js` berie roky a čísla z dát:**
  - roky skladá z `T`
  - čísla v Metodike číta z `data.js`
  - scenáre stavia zo skupín, ktoré v dátach naozaj sú
- [ ] **Kontrola vstupu:**
  - chýbajúci súbor, stĺpec alebo poisťovňa → zrozumiteľná chyba
  - súčet segmentov ≠ riadok „celkem“ → zrozumiteľná chyba

### Hotovo je, keď
- [ ] Výsledky so súčasnými dátami sa nezmenia:
  - prognóza 2027 za celý systém = 583,66 mld. Kč
  - test na roku 2025 = −1,1 %
  - kontrola plánu 2026 = −0,3 %
- [ ] Po zmene `target` a výmene súborov sa stránka postaví bez zásahu do kódu. Vyskúšať na upravenej kópii dát.

### Treba ešte
- [ ] **Legersky0:** pushnúť priečinok `data/` (sešity `.xlsx` a PDF vyhlášok). Bez neho nejde `build_data.py` ani čítačka PDF.
### spravit stranku co najviac podobnu https://demo.mercury.com/dashboard (idealny priklad modernej ekonomickej stranky) bez straty bananovej identity

---

## 3. Návrhy z kritickej revízie

Čo by ešte dávalo zmysel, zoradené podľa dôležitosti pre porotu. Kto si niečo berie, doplní meno do `Kto:`.

### 3.1 Pásmo neistoty pri salde (najväčší prínos pre dôveryhodnosť) ✅ hotovo
**Kto:** Legersky0
- [x] **Problém:** na teste roku 2025 sa model mýli o 0,7–5,1 % podľa poisťovne. Pri VoZP saldo 2027 vychádza **−0,67 mld. Kč**, ale nie je isté ani znamienko. Odborník z VoZP sa na to opýta.
- [x] **Riešenie** (`MODEL.uncertainty`, `forecast().band`, popis v Metodike):
  - náklady: vlastná chyba poisťovne z testu 2025, aspoň chyba za celý systém (1,15 %)
  - príjmy: chyba odhadu príjmov MZ (0,3 %) a posun podielu poisťovne na príjmoch 2024 → 2025
  - spolu `saldo ± √((chyba nákladov × náklady)² + (chyba príjmov × príjmy)²)`, výhľad × √2 a × √3
  - VoZP: **−0,67 mld. Kč, rozpätie −1,37 až +0,04**; istý deficit aj s chybou modelu má len ZPMV
- [x] Zobrazenie: Prehľad (hlavný box, KPI výhľadu, vyfarbené pásmo v grafe), Srovnání pojišťoven (pod saldom), Scénáře, export PDF, Metodika
- [x] Test v `tests/model.test.js`, AI „Vysvětli a zdůvodni“ vie vysvetliť, prečo je pásmo také široké
- Pozor pri prezentácii: nie je to štatistický interval s pravdepodobnosťou, ale typická chyba modelu na minulých rokoch.

### 3.2 Blokery pre demo
**Kto:** _________
- [x] **Demo režim AI bez API kľúča a bez internetu** (Legersky0): pripravené odpovede s živými číslami z modelu, rozbor „čo keby“ otázok, čítačka ukáže overené hodnoty. Popis v `SIMULATOR.md` → „Demo režim“. Živá AI sa použije sama, keď je kľúč.
- [ ] **AI raz spustiť naostro s API kľúčom.** Doteraz bola testovaná len bez kľúča, falošným klientom. Chyba v schéme by vyskočila až pred porotou. Zaberie to asi 10 minút a pár centov.
- [ ] **Nasadiť na verejnú adresu** (napr. Render alebo Railway), aby porota mohla stránku otvoriť. API kľúč dať len do nastavení servera, nikdy do repa. Do prezentácie pridať QR kód.
- [ ] **Obmedziť AI na verejnej adrese.** Dnes server nemá žiadny limit a ktokoľvek s odkazom by míňal naše kredity. Pridať limit otázok za minútu na IP a denný strop.
- [ ] **Čtečka vyhlášky padá s chybou 500,** lebo chýba priečinok `data/` s PDF. Buď ho Legersky0 nahrá (pozri „Treba ešte“ vyššie), alebo kartu skryť a server nech namiesto pádu vráti zrozumiteľnú správu.

### 3.3 Automatická kontrola čísel ✅ hotovo
**Kto:** Peter
- [x] Pri každom pull requeste a po pushi do `dev` a `main` beží GitHub Actions (`.github/workflows/kontrola.yml`):
  - prognóza 2027 = 583,66 mld. Kč (sedí s MZ)
  - backtesty 2025 a 2026, súčty segmentov aj poisťovní
  - štandardizovaní poistenci
  - AI vrstva s falošným klientom
- [x] Úmyselná zmena indexov o 1 % test zachytí.
- **Pravidlo pre všetkých:** nemergovať, kým kontrola nesvieti zeleno. Ako spustiť lokálne: `SIMULATOR.md` → „Kontrola (testy)“.

### 3.4 Neskôr, keď bude hotové 3.1 a 3.2


### ta sprosta bublinka vlavo hore pod logom nech sa zjavi az potom co to hlavne vyberove menu uz nie je na obrazovke --- premenovat prehlad na poistovne a zmenit poradie sidebaru, z srovnani poistoven prec horny bar lebo je zbytocny, mozno to co kurzorom hoverujes nech sa rozsvieti, grafy prejst podrobne, co je 2027 pri logu??????????????, pdf nech sa co znamenaji pojmy (legenda) nech sa otvori, chceme scenare pre nemocnice??????????(skusime ci sa tie slidre daju spravit alebo nie lebo musia byt uplne ine), vyhled nech aj slider s navysenim nakladov nieco robi
**Kto:** _________
- [ ] **Export scenára** do PDF alebo CSV pre vedenie poisťovne.
- [ ] **Demo na 3 minúty:** pevná cesta Prehľad → mostík salda → scenár „Naplní se rizika“ → otázka AI. Nacvičiť a mať záložné screenshoty, keby nešiel internet.
- [ ] **Zovšeobecnenie na ľubovoľné dáta:** pozri úlohu 2. Je to veľká práca, dáva zmysel až po hackathone, ak to porota výslovne nehodnotí.
- [ ] **Koordinácia dizajnu:** pri prerábke podľa Mercury sa dohodnúť, kto kedy mení `style.css`, aby pri merge neboli konflikty.



### kolkokrat kliknes v AI na otazky tolko miniokien na stranke sa otvori 
### odstranit ,0 v struktury pece 
