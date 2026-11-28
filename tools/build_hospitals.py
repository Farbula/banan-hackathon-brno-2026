"""Data brněnských nemocnic pro záložku „Nemocnice Brno“ → web/hospitals.js

Zdroj: CSV v data/<nemocnice>/ (vytěžené z výročních zpráv, viz *-poistovne.md).
Všechny částky se převádějí na tis. Kč, stejně jako ve web/data.js.

Spuštění:  python3 tools/build_hospitals.py
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "hospitals.js"


def read_csv(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


# popisky z CSV (slovensky) → čeština pro web
CZ = {
    "Výnosy zo zdravotnej starostlivosti hradenej ZP": "Úhrady zdravotních pojišťoven",
    "Granty na výskum a vývoj; transfery": "Granty na výzkum a vývoj, transfery",
    "Predaj tovaru a receptov vo verejných lekárňach": "Prodej zboží a receptů ve veřejných lékárnách",
    "Zdravotné a nezdravotné služby mimo ZP": "Zdravotní a nezdravotní služby mimo ZP",
    "Nájmy a služby s nájmom": "Nájmy a služby s nájmem",
    "Ostatné výnosy": "Ostatní výnosy",
    "Osobné náklady": "Osobní náklady",
    "Lieky pre špecializované centrá": "Léky pro specializovaná centra",
    "Špeciálny zdravotnícky materiál (SZM)": "Speciální zdravotnický materiál (SZM)",
    "Predaný tovar": "Prodané zboží",
    "Odpisy": "Odpisy",
    "Ostatné nakupované služby": "Ostatní nakupované služby",
    "Lieky": "Léky (ostatní)",
    "Energie": "Energie",
    "Opravy a údržba": "Opravy a údržba",
    "Všeobecný materiál": "Všeobecný materiál",
    "Upratovanie": "Úklid",
    "Potraviny pre stravovanie": "Potraviny",
    "DHM a ochranné pomôcky": "DHM a ochranné pomůcky",
    "Pranie": "Praní prádla",
    "Cestovné": "Cestovné",
    "Ostatné náklady": "Ostatní náklady",
}


def cz(label):
    return CZ.get(label, label)


def tis(kc):
    """Kč → tis. Kč (zaokrouhleno)."""
    return round(int(kc) / 1000)


def build_fnusa():
    d = ROOT / "data" / "fnusa"
    rev = read_csv(d / "fnusa-vynosy-2025.csv")
    cost = read_csv(d / "fnusa-naklady-2025.csv")
    hosp = read_csv(d / "fnusa-hospodarenie.csv")

    rev_items = [r for r in rev if r["polozka"] != "Spolu"]
    rev_total = next(r for r in rev if r["polozka"] == "Spolu")
    cost_items = [r for r in cost if not r["polozka"].startswith("Spolu")]
    cost_total = next(r for r in cost if r["polozka"].startswith("Spolu"))
    zp = next(r for r in rev_items if r["hradene_zp"] == "ano")
    centre = next(r for r in cost_items if r["polozka"] == "Lieky pre špecializované centrá")

    cost_sum = sum(int(r["kc"]) for r in cost_items)
    rev_sum = sum(int(r["kc"]) for r in rev_items)

    return {
        "key": "FNUSA",
        "name": "Fakultní nemocnice u sv. Anny v Brně",
        "short": "FNUSA",
        "ico": "00159816",
        "year": 2025,
        "source": "Výroční zpráva FNUSA 2025, kapitola Ekonomika",
        "sourceUrl": "https://www.fnusa.cz/wp-content/uploads/2026/05/FNUSA-vyrocni-zprava-2025.pdf",
        "zp": tis(zp["kc"]),
        "zpShare": float(zp["podiel_pct"]),
        "revenueTotal": tis(rev_total["kc"]),
        "costTotal": tis(cost_total["kc"]),
        # náklady na centrové léky = odhad části úhrad ZP, která jde na centrovou léčbu
        "centreDrugs": tis(centre["kc"]),
        "revenue": [
            {"label": cz(r["polozka"]), "value": tis(r["kc"]), "pct": float(r["podiel_pct"]), "zp": r["hradene_zp"] == "ano"}
            for r in rev_items
        ],
        "costs": [{"label": cz(r["polozka"]), "value": tis(r["kc"]), "pct": float(r["podiel_pct"])} for r in cost_items],
        "history": [
            {
                "year": int(r["rok"]),
                "costs": tis(r["naklady_kc"]),
                "revenue": tis(r["vynosy_kc"]),
                "result": tis(r["vysledok_kc"]),
                "receivablesZp": tis(r["pohladavky_voci_zp_kc"]),
            }
            for r in hosp
        ],
        "centres": [
            {"clinic": "I. interní kardioangiologická klinika", "centre": "Komplexní kardiovaskulární centrum s transplantačním programem"},
            {"clinic": "I. neurologická klinika", "centre": "Komplexní cerebrovaskulární centrum; Centrum pro epilepsie Brno; demyelinizační onemocnění, parkinsonismus, kognitivní poruchy, spasticita"},
            {"clinic": "II. chirurgická klinika", "centre": "Vaskulární transplantační centrum (jediné na Moravě); Centrum cévních onemocnění"},
            {"clinic": "I. dermatovenerologická klinika", "centre": "Biologická léčba psoriázy, atopického ekzému a dalších; Centrum kožních lymfomů; vzácné bulózní dermatózy (ERN)"},
            {"clinic": "I. ortopedická klinika", "centre": "Onkoortopedické centrum; endoprotetika (cca 600 kolen a 600 kyčlí ročně)"},
            {"clinic": "Anesteziologicko-resuscitační klinika", "centre": "ECMO centrum; Centrum pro léčbu bolesti; Akademické centrum maligní hypertermie"},
            {"clinic": "II. interní klinika", "centre": "Diabetologické centrum; nefrologické centrum (centrová léčba IgA nefropatie, ANCA vaskulitid, SLE)"},
            {"clinic": "Oddělení klinické biochemie", "centre": "Národní centrum pro familiární hypercholesterolémii"},
            {"clinic": "Onkologicko-chirurgické oddělení", "centre": "Regionální onkologické centrum (ROC)"},
            {"clinic": "Ústav klinické imunologie a alergologie", "centre": "Centrum pro primární imunodeficience"},
        ],
        "stats": [
            {"label": "Pacienti na biologické léčbě (dermatologie)", "value": 732},
            {"label": "Recepty z nemocniční lékárny", "value": 294018},
            {"label": "Žádanky na centrovou léčbu", "value": 18430},
            {"label": "Pacienti s léčebným konopím (Centrum pro léčbu bolesti)", "value": 700, "approx": True},
        ],
        "checks": {
            "revenueSumMatches": rev_sum == int(rev_total["kc"]),
            "costSumDiff": tis(int(cost_total["kc"]) - cost_sum),
        },
        "notes": [
            "Výroční zpráva neuvádí rozpad úhrad podle jednotlivých pojišťoven.",
            "Část úhrad za centrové léky je odhadnuta podle nákladů na léky pro specializovaná centra.",
        ],
    }


def main():
    data = {"FNUSA": build_fnusa()}
    OUT.write_text(
        "// Vygenerováno tools/build_hospitals.py – neupravovat ručně. Částky v tis. Kč.\n"
        "window.HOSPITALS = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
        encoding="utf-8",
    )
    h = data["FNUSA"]
    print(f"{OUT.relative_to(ROOT)}: FNUSA zp={h['zp']} tis. Kč, centrové léky={h['centreDrugs']}, kontrola nákladů rozdíl={h['checks']['costSumDiff']} tis. Kč")


if __name__ == "__main__":
    main()
