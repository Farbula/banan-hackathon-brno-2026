# Návrh: simulátor pre lekárov a oddelenia

**Cieľ:** rozšíriť simulátor z vedenia poisťovní a nemocníc aj na lekárov:
- ambulantných špecialistov
- primárov a vedúcich oddelení
- neskôr praktikov

Majú vidieť, **kedy ich ďalšia práca prestane byť preplatená** a **kde im chýbajú ľudia**.

---

## 1. Dáva to zmysel? Áno, ale v trochu inej podobe

**Prečo áno**
- Úhradová vyhláška nie je len o miliardách pre poisťovne. Pre každého lekára určuje:
  - koľko dostane za bod
  - pri akom objeme ho poisťovňa „zastropuje“
- Lekárov je rádovo viac ako manažérov. Je to presne to rozšírenie pôsobnosti, ktoré hľadáme.
- Náš súčasný základ sa dá použiť znova:
  - model z vyhlášky
  - overovanie proti dátam
  - scenáre
  - AI, ktorá len vysvetľuje, a čísla počíta model

**Čo by som zmenil oproti pôvodnej myšlienke**
- **Nie „AI doporučí najvýnosnejšie zákroky“.** Zdravotnícky nástroj, ktorý radí robiť to, čo sa najviac oplatí, je eticky aj právne problém:
  - indikáciu určuje zdravotný stav pacienta
  - poisťovne kontrolujú vykazovanie revíziami
  - porota z VoZP to bude vnímať ako návod na „optimalizáciu vykazovania“
- **Namiesto toho tri poctivé otázky, ktoré lekár naozaj rieši:**
  1. *Kedy narazím na strop?* Od akého objemu mi poisťovňa ďalšie výkony nezaplatí alebo zaplatí menej.
  2. *Koľko mi výkon prinesie za hodinu práce?* Kde úhrada nepokrýva čas, ktorý na výkon potrebujem. To je argument do vyjednávania s poisťovňou, nie návod, čo robiť pacientom.
  3. *Mám na to ľudí?* Koľko hodín lekárov a sestier potrebuje plán výkonov a kde je úzke hrdlo.
- **AI ostáva tam, kde je dnes:**
  - prevádza otázku na parametre
  - vysvetľuje výsledok
  - navrhuje, čo vyskúšať
  - nikdy nevymýšľa čísla a neodporúča liečbu

---

## 2. Pre koho a čo každý potrebuje

| Kto | Ako je platený (podľa ÚV) | Hlavná otázka | Prvá verzia? |
| --- | --- | --- | --- |
| **Ambulantný špecialista** (súkromná ambulancia) | výkony × hodnota bodu, zastropované cez PURO a maximálnu úhradu (MAXÚ) | „Kedy prekročím strop a čo potom?“ | **áno**, najjasnejšie pravidlá a najviac ľudí |
| **Primár / vedúci oddelenia** | hospitalizácie cez DRG (prípady × relatívna váha × základná sadzba), nad referenčnou produkciou degresia | „Mám kapacitu na plán? Čo sa stane, keď urobíme o 10 % viac?“ | druhá fáza |
| **Praktický lekár** | kapitácia + vybrané výkony + bonifikácie | „Čo mi prinesie ďalších 100 registrovaných?“ | tretia fáza |

> Presné vzorce a parametre (minimálna hodnota bodu pre PURO, koeficient v MAXÚ, degresia v DRG) treba prepísať z **ÚV 2027, príloha pre ambulantných špecialistov a príloha pre akútnu lôžkovú péči**. V návrhoch ÚV 2026 sa tieto čísla medzi verziami menili, takže ich nesmieme brať z článkov, len z finálneho textu vyhlášky.

---

## 3. Funkcie

### A. „Limitomer“ pre ambulanciu (prvá verzia)
**Vstup (od lekára, zadá ho ručne alebo importom CSV):**
- úhrada a počet unicitných poistencov v referenčnom období
- počet unicitných poistencov a body za doterajšie mesiace tohto roka
- odbornosť

**Výstup:**
- **Strop 2027 v Kč** (MAXÚ) a koľko bodov do neho ostáva
- **dátum, kedy pri súčasnom tempe na strop narazíte**, napr. „okolo 14. októbra“
- **hraničná hodnota ďalšieho výkonu:**
  - pred stropom: plná hodnota bodu
  - nad stropom: znížená alebo nulová
- graf podľa mesiacov:
  - kumulatívna úhrada proti stropu
  - pásmo neistoty, keďže odhad tempa nie je istý
- scenáre:
  - „o 5 % viac pacientov“
  - „nový lekár od júla“
  - „menej výkonov v lete“

**Prečo je to silné:** lekár dnes zistí, že prekročil strop, až pri vyúčtovaní o mesiace neskôr. My mu to ukážeme vopred, z verejných pravidiel a jeho vlastných čísel.

### B. Úhradová mapa výkonov
Pre zvolenú odbornosť tabuľka výkonov zo **Seznamu zdravotních výkonů**:
- body výkonu × hodnota bodu 2027 = **úhrada za výkon**
- čas výkonu z číselníka → **úhrada za hodinu práce**
- obmedzenia z číselníka:
  - frekvencia (OF)
  - kombinácie výkonov
  - odbornosť
- pri obmedzení frekvencie upozornenie, že nad limit ho poisťovňa nezaplatí

**Ako to rámcovať:**
- ide o **výnos za hodinu, nie zisk**
- body už obsahujú osobné náklady, réžiu a materiál
- zmysel je ukázať, **kde úhrada nepokrýva čas**
- to je podklad na rokovanie s poisťovňou alebo na zmenu organizácie práce, nie výber pacientov

### C. Kapacita oddelenia (druhá fáza)
**Vstup:**
- plán výkonov alebo prípadov na rok (import CSV z nemocničného systému, len súhrny)
- úväzky lekárov a sestier, ordinačné hodiny, sály

**Výpočet:** výkony × čas nositeľa = potrebné hodiny podľa profesie, porovnané s dostupnými hodinami.

**Výstup:**
- vyťaženosť podľa profesie a mesiacov
- **úzke hrdlo**, napr. „chýba 0,8 úväzku anestéziológa“
- scenár „+1 lekár“ alebo „+10 % operácií“: koľko to prinesie a či narazíme na degresiu

### D. AI (až nad hotovým modelom)
- **„Zeptej se“:** „Čo ak od septembra prijmeme druhú sestru?“ → AI to prevedie na parametre scenára, model prepočíta, AI vysvetlí výsledok
- **„Vysvětli“:** prečo som nad stropom, odkiaľ je číslo, ktorý paragraf ÚV
- **„Kde je problém“:** AI nájde v pláne, kde chýba kapacita alebo kde úhrada nepokrýva čas, a navrhne, čo preveriť
- **Pravidlo:** AI nikdy neodporúča konkrétny zákrok pacientovi ani „čo sa oplatí vykazovať“

---

## 4. Dáta

| Dáta | Odkiaľ | Verejné? |
| --- | --- | --- |
| Hodnoty bodu, PURO, MAXÚ, DRG sadzby a degresia 2027 | ÚV 2027 + dôvodová správa (mzd.gov.cz) | áno |
| Výkony: body, čas, frekvencia, odbornosť | číselník VZP „Zdravotní výkony“ (CSV, kódovanie Latin 2) a registračné listy MZ | áno |
| Referenčné obdobie, unicitní poistenci, body ambulancie | vyúčtovanie od poisťovne (lekár ho má) | nie, zadá lekár |
| Plán výkonov, úväzky, hodiny | nemocničný systém, personálne oddelenie | nie, import súhrnov |

**Súkromie:**
- žiadne údaje o pacientoch, len súhrny (počty, body, hodiny)
- všetko sa počíta **v prehliadači**, ako dnešný Import, nič sa neposiela na server
- do AI ide len to, čo je na obrazovke, ako dnes

**Bez vlastných dát lekára:** vzorová ambulancia (napr. kardiológia) s vymyslenými, ale realistickými číslami a jasne označená ako vzor. Na demo to stačí.

---

## 5. Ako to zapadne do kódu

Rovnaký princíp ako doteraz: **čísla počíta model, AI len vysvetľuje.**

| Časť | Súbor | Poznámka |
| --- | --- | --- |
| Načítanie číselníka výkonov | `tools/build_szv.py` → `web/szv.js` | len vybrané odbornosti, nech je súbor malý |
| Parametre ÚV pre ambulancie a DRG | `data/mz/uv2027.json` (rozšíriť) | rovnaký formát ako dnešné indexy |
| Model ambulancie (strop, dátum, hraničná hodnota) | `web/clinic.js` | čisté funkcie, žiadne DOM |
| Model kapacity | `web/capacity.js` | čisté funkcie |
| Nová záložka „Ambulance“ (a neskôr „Oddělení“) | `index.html`, `app.js` | vzhľad z `premium.css` |
| Testy | `tests/clinic.test.js` | ručne prepočítaný príklad z ÚV musí sedieť na korunu |
| AI | `server/ai.py`, nová schéma „scénář ambulance“ | rovnaký vzor ako dnes |

**Overenie (naša silná stránka, zopakovať):**
- strop vypočítaný modelom musí sedieť s príkladom výpočtu v dôvodovej správe alebo s reálnym vyúčtovaním aspoň jednej ambulancie
- bez toho by som to porote neukazoval

---

## 6. Postup a odhad práce

| Fáza | Čo | Odhad |
| --- | --- | --- |
| **0. Overiť s lekármi** | 20-minútový rozhovor s 2–3 lekármi (ambulancia, oddelenie): zaujíma ich strop a kapacita, alebo niečo iné? Majú vyúčtovanie po ruke? | 1 deň |
| **1. Limitomer (A)** | jedna odbornosť, vzorová ambulancia, ručné zadanie a CSV, test proti príkladu z ÚV | 2–3 dni |
| **2. Úhradová mapa (B)** | číselník výkonov pre 2–3 odbornosti, úhrada za hodinu, upozornenia na frekvenciu | 2 dni |
| **3. AI nad ambulanciou (D)** | „Zeptej se“ a „Vysvětli“ pre novú záložku | 1–2 dni |
| **4. Kapacita oddelenia (C)** | import plánu a úväzkov, úzke hrdlá, DRG degresia | 4–6 dní |
| **5. Praktici** | kapitácia a bonifikácie | 2–3 dni |

**Pre hackathon:** na súčasné odovzdanie by som nerobil nič z toho naostro. Stačí:
- **jeden slajd „Čo ďalej“** s mockupom Limitomera
- **veta do prezentácie:** „Rovnaký model, ktorý počíta dopad vyhlášky na poisťovne, vie povedať každému lekárovi, kedy narazí na strop.“

Ukazuje to, že produkt má širší trh, a neriskujeme pred porotou nedorobenú časť.

---

## 7. Riziká

- **Individuálne zmluvy:** veľa poskytovateľov má s poisťovňou dohodu, ktorá sa od ÚV líši (ÚV platí, keď sa nedohodnú). Výsledok preto treba vždy označiť ako *„podľa vyhlášky“* a dať možnosť zadať vlastné parametre zo zmluvy.
- **Zložité pravidlá:** PURO a MAXÚ majú výnimky, napr. deti do 15 rokov, noví poistenci a nové ambulancie. Začať jednou odbornosťou a výnimky pridávať postupne.
- **Nesprávne rámcovanie:** všade „úhrada“, „kapacita“, „strop“, nikdy „čo sa oplatí robiť“.
- **Rozsah:** je to samostatný produkt. Bez overenia s lekármi (fáza 0) hrozí, že postavíme niečo, čo nikto nepotrebuje.

---

## 8. Ďalšie kroky
1. Rozhodnúť, či ideme cestou „strop + kapacita“ namiesto „najvýnosnejšie zákroky“.
2. Nájsť 2–3 lekárov na krátky rozhovor (fáza 0).
3. Prepísať vzorec PURO a MAXÚ z finálnej ÚV 2027 a jeden príklad prepočítať ručne.
4. Až potom písať kód (fáza 1).

**Zdroje:**
- [Úhradová vyhláška 2027](https://mzd.gov.cz/wp-content/uploads/2026/11/Uhradova_vyhlaska_2027.pdf)
- [Dôvodová správa k ÚV 2027](https://mzd.gov.cz/wp-content/uploads/2026/11/Duvodova_zprava_k_UV_2027.pdf)
- [Číselník VZP Zdravotní výkony](https://vzp.cz/poskytovatele/ciselniky/zdravotni-vykony)
- [Databáza registračných listov výkonov MZ](https://mzd.gov.cz/?p=129164)
