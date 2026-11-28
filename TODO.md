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
### dorobit side bar pre AI stylu claude AI 
---

## 3. Ďalšia úloha

**Kto:** _________
_(doplní Peter)_
