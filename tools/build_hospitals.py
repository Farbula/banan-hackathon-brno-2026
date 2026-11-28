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
    "Spotreba materiálu a energie": "Spotřeba materiálu a energie (vč. léků a SZM)",
    "Služby": "Služby",
    "Tržby od zdravotných poisťovní": "Úhrady zdravotních pojišťoven",
    "Tržby za preventívne prehliadky": "Preventivní prohlídky",
    "Tržby za klinické hodnotenia": "Klinická hodnocení",
    "Výnosy z predaného tovaru": "Prodané zboží (veřejná lékárna)",
    "Výnosy z transferov": "Transfery (příspěvky a dotace)",
    "Lieky spolu": "Léky celkem",
    "SZM spolu": "Speciální zdravotnický materiál (SZM)",
    "Odpisy majetku": "Odpisy majetku",
    "Ostatné náklady (vrátane dane z príjmov)": "Ostatní náklady (vč. daně z příjmů)",
    "Opravy a udržiavanie": "Opravy a udržování",
    "Náklady na tovar": "Náklady na zboží",
    "Drobný dlhodobý majetok": "Drobný dlouhodobý majetek",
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


def build_fnbrno():
    d = ROOT / "data" / "fnbrno"
    rev = {int(r["rok"]): r for r in read_csv(d / "fnbrno-vynosy.csv")}
    cost = read_csv(d / "fnbrno-naklady.csv")
    hosp = read_csv(d / "fnbrno-hospodarenie.csv")
    year = max(rev)
    r = rev[year]
    cost_items = [c for c in cost if c["polozka"] != "Spolu"]
    cost_total = next(c for c in cost if c["polozka"] == "Spolu")
    col = f"{year}_kc"
    zp_pct = float(r["podiel_zp_pct"])
    return {
        "key": "FNBRNO",
        "name": "Fakultní nemocnice Brno",
        "short": "FN Brno",
        "ico": "65269705",
        "year": year,
        "source": f"Výroční zpráva FN Brno {year}, Souhrnný přehled hospodaření",
        "sourceUrl": "https://www.fnbrno.cz/vyrocni-zprava-2025/f7250",
        "zp": tis(r["vynosy_od_zp_kc"]),
        "zpShare": zp_pct,
        "revenueTotal": tis(r["vynosy_celkem_kc"]),
        "costTotal": tis(cost_total[col]),
        # výroční zpráva neuvádí centrové léky zvlášť (jsou ve spotřebě materiálu)
        "centreDrugs": None,
        "revenue": [
            {"label": "Úhrady zdravotních pojišťoven", "value": tis(r["vynosy_od_zp_kc"]), "pct": zp_pct, "zp": True},
            {"label": "Ostatní výnosy", "value": tis(r["ostatne_vynosy_kc"]), "pct": round(100 - zp_pct, 1), "zp": False},
        ],
        "costs": [{"label": cz(c["polozka"]), "value": tis(c[col]), "pct": float(c["podiel_2025_pct"])} for c in cost_items],
        "history": [
            {"year": int(h["rok"]), "costs": tis(h["naklady_kc"]), "revenue": tis(h["vynosy_kc"]), "result": tis(h["vysledok_kc"]),
             "receivablesTrade": tis(h["pohladavky_obch_styk_kc"])}
            for h in hosp
        ],
        "centres": [
            {"clinic": "Chirurgická klinika", "centre": "Centrum VSCHP: karcinom rekta, jícnu a GEJ, hepatopankreatobiliární onemocnění"},
            {"clinic": "Interní hematologická a onkologická klinika", "centre": "Centrum vysoce specializované hematologické péče; akreditace JACIE"},
            {"clinic": "Klinika dětské onkologie", "centre": "ITCC Centre, člen ERN"},
            {"clinic": "Interní kardiologická klinika", "centre": "Komplexní kardiovaskulární centrum s transplantačním programem"},
            {"clinic": "Neurochirurgická klinika", "centre": "Cerebrovaskulární péče (KCC), spondylocentrum, Traumacentrum A"},
            {"clinic": "Neurologická klinika", "centre": "Cerebrovaskulární, neuromuskulární (ERN), demyelinizační onemocnění, bolesti hlavy, epilepsie, spánek, spasticita"},
            {"clinic": "Klinika dětské neurologie", "centre": "ERN EURO-NMD a EpiCARE; Centrum pro epilepsie Brno; bolesti hlavy u dětí"},
            {"clinic": "Klinika dětské chirurgie, ortopedie a traumatologie", "centre": "Centrum dětské traumatologie"},
            {"clinic": "Klinika dětské ORL", "centre": "Pedaudiologické centrum, Centrum kochleárních implantací"},
            {"clinic": "Úrazová chirurgie", "centre": "Traumacentrum FN Brno"},
            {"clinic": "Interní gastroenterologická klinika", "centre": "Centrum pro domácí parenterální výživu"},
            {"clinic": "Psychiatrická klinika", "centre": "Centrum krizové péče, Centrum duševního zdraví"},
        ],
        "stats": [
            {"label": "Centra vysoce specializované péče (§ 112)", "value": 24},
            {"label": "Žádosti na revizní lékaře pojišťoven", "value": 6000, "approx": True},
            {"label": "Cytostatické přípravky", "value": 65608},
            {"label": "Výkony klinické farmacie vykázané pojišťovnám", "value": 7000, "approx": True},
            {"label": "Klienti domácí péče zásobovaní lékárnou", "value": 90},
        ],
        "checks": {
            "revenueSumMatches": int(r["vynosy_od_zp_kc"]) + int(r["ostatne_vynosy_kc"]) == int(r["vynosy_celkem_kc"]),
            "costSumDiff": tis(int(cost_total[col]) - sum(int(c[col]) for c in cost_items)),
        },
        "notes": [
            "Výroční zpráva neuvádí rozpad úhrad podle jednotlivých pojišťoven ani pohledávky vůči ZP zvlášť.",
            "Centrové léky nejsou ve zprávě samostatně (jsou ve spotřebě materiálu), odhad proto roste celý indexem akutní péče.",
        ],
    }


def build_mou():
    d = ROOT / "data" / "mou"
    rev = read_csv(d / "mou-vynosy-2025.csv")
    cost = read_csv(d / "mou-naklady-2025.csv")
    hosp = read_csv(d / "mou-hospodarenie.csv")
    rev_items = [r for r in rev if r["polozka"] != "Spolu"]
    rev_total = next(r for r in rev if r["polozka"] == "Spolu")
    cost_items = [r for r in cost if r["polozka"] != "Spolu"]
    cost_total = next(r for r in cost if r["polozka"] == "Spolu")
    zp = next(r for r in rev_items if r["hradene_zp"] == "ano")
    last = max(hosp, key=lambda h: int(h["rok"]))
    return {
        "key": "MOU",
        "name": "Masarykův onkologický ústav",
        "short": "MOÚ",
        "ico": "00209805",
        "year": int(last["rok"]),
        "source": f"Výroční zpráva MOÚ {last['rok']}, Hospodaření MOÚ a Základní informace v číslech",
        "sourceUrl": "https://static.mou.cz/d/mou.cz/files/8397.pdf/s-7f676dcd8e95?_ts=1785747825",
        "zp": tis(zp["kc"]),
        "zpShare": float(zp["podiel_pct"]),
        "revenueTotal": tis(rev_total["kc"]),
        "costTotal": tis(cost_total["kc"]),
        "centreDrugs": int(last["centrove_lieky_tis_kc"]),
        "revenue": [
            {"label": cz(r["polozka"]), "value": tis(r["kc"]), "pct": float(r["podiel_pct"]), "zp": r["hradene_zp"] == "ano"}
            for r in rev_items
        ],
        "costs": [{"label": cz(r["polozka"]), "value": tis(r["kc"]), "pct": float(r["podiel_pct"])} for r in cost_items],
        "history": [
            {"year": int(h["rok"]), "costs": int(h["naklady_tis_kc"]), "revenue": int(h["vynosy_tis_kc"]),
             "result": int(h["vysledok_po_zdaneni_tis_kc"])}
            for h in hosp
        ],
        "centres": [
            {"clinic": "Celý ústav", "centre": "Národní onkologické centrum v síti komplexních onkologických center; 22 diagnostických a léčebných center"},
            {"clinic": "Klinika komplexní onkologické péče", "centre": "Centrum paliativní péče; Centrum prevence; chemoterapie, imunoterapie, biologická léčba"},
            {"clinic": "Centrum onkologické prevence", "centre": "Preventivní programy, genetické poradenství (spuštění 2026)"},
            {"clinic": "Ústavní lékárna", "centre": "Sterilní cytostatika, cílená protinádorová léčiva, radiofarmaka (177Lu-PSMA-617, 18F-FES)"},
            {"clinic": "Radiační onkologie", "centre": "Radioterapie a radiochirurgie (lineární urychlovače TrueBeam)"},
            {"clinic": "Chirurgie", "centre": "Robotické operace (2 systémy da Vinci, 552 operací v 2025)"},
        ],
        "stats": [
            {"label": "Noví pacienti se zhoubným novotvarem", "value": 4829},
            {"label": "Ambulantní ošetření, vyšetření a konzultace", "value": 575479},
            {"label": "Hospitalizace", "value": 8482},
            {"label": "Pacienti s chemoterapií", "value": 2848},
            {"label": "Pacienti s radioterapií", "value": 3698},
            {"label": "Case Mix (DRG)", "value": 9012},
            {"label": "Kontrolní zprávy (revize pojišťoven)", "value": 104},
        ],
        "checks": {
            "revenueSumMatches": sum(int(r["kc"]) for r in rev_items) == int(rev_total["kc"]),
            "costSumDiff": tis(int(cost_total["kc"]) - sum(int(r["kc"]) for r in cost_items)),
        },
        "notes": [
            "Výroční zpráva neuvádí rozpad úhrad podle jednotlivých pojišťoven ani pohledávky vůči ZP zvlášť.",
            "Část úhrad za centrové léky je odhadnuta podle nákladů na centrové léky.",
        ],
    }


def build_noc(members):
    """Národní onkologické centrum Brno = MOÚ + FN Brno + FNUSA. Nemá vlastní účetnictví,
    proto sčítáme členské nemocnice (data/noc/noc-brno-clenovia-2025.csv je kontrolní součet)."""
    d = ROOT / "data" / "noc"
    total = next(r for r in read_csv(d / "noc-brno-clenovia-2025.csv") if r["clen"] == "NOC Brno spolu")
    year = max(m["year"] for m in members)
    zp = sum(m["zp"] for m in members)
    rev = sum(m["revenueTotal"] for m in members)
    assert abs(zp - tis(total["vynosy_od_zp_kc"])) <= 2, "součet ZP nesedí s data/noc"
    years = sorted(set.intersection(*[{h["year"] for h in m["history"]} for m in members]))
    hist = [{"year": y, **{k: sum(next(h for h in m["history"] if h["year"] == y)[k] for m in members) for k in ("costs", "revenue", "result")}}
            for y in years]
    return {
        "key": "NOC",
        "name": "Národní onkologické centrum Brno (MOÚ + FN Brno + FNUSA)",
        "short": "NOC Brno",
        "ico": " · ".join(m["ico"] for m in members),
        "year": year,
        "source": "Součet výročních zpráv členů 2025; složení NOC Brno: Onconet (Národní onkologický program)",
        "sourceUrl": "https://old.onconet.cz/?kocid=2&pg=detail-koc",
        "zp": zp,
        "zpShare": round(zp / rev * 100, 1),
        "revenueTotal": rev,
        "costTotal": sum(m["costTotal"] for m in members),
        # centrové léky uvádí jen MOÚ a FNUSA; část FN Brno roste v odhadu s akutní péčí
        "centreDrugs": sum(m["centreDrugs"] or 0 for m in members),
        "revenue": [
            {"label": f"Úhrady pojišťoven – {m['short']}", "value": m["zp"], "pct": round(m["zp"] / rev * 100, 1), "zp": True} for m in members
        ] + [{"label": "Ostatní výnosy členů", "value": rev - zp, "pct": round((rev - zp) / rev * 100, 1), "zp": False}],
        "costs": [{"label": f"Náklady celkem – {m['short']}", "value": m["costTotal"], "pct": round(m["costTotal"] / sum(x["costTotal"] for x in members) * 100, 1)} for m in members],
        "history": hist,
        "centres": [
            {"clinic": m["short"], "centre": c["clinic"] + ": " + c["centre"]} for m in members for c in m["centres"][:4]
        ] + [{"clinic": "Regionální onkologická skupina (ROS)",
              "centre": "Brno: Nemocnice Milosrdných bratří, SurGal Clinic, Úrazová nemocnice, Vojenská nemocnice Brno, Poliklinika Viniční; "
                        "kraj: Blansko, Boskovice, Břeclav (Hustopeče), TGM Hodonín, Kyjov, Vyškov, Ivančice, Znojmo"}],
        "stats": [
            {"label": "Členské nemocnice", "value": len(members)},
            {"label": "Nemocnice a pracoviště v regionální onkologické skupině", "value": 14},
            {"label": "Noví pacienti se zhoubným novotvarem (jen MOÚ)", "value": 4829},
        ] + [{"label": f"Výsledek hospodaření {year} – {m['short']} (mil. Kč)", "value": round(m["history"][-1]["result"] / 1000)} for m in members],
        "checks": {"revenueSumMatches": all(m["checks"]["revenueSumMatches"] for m in members),
                   # položky nákladů jsou celkové náklady členů, jejich součet sedí s celkem
                   "costSumDiff": 0},
        "notes": [
            "NOC Brno nemá vlastní účetnictví ani výroční zprávu: čísla jsou součtem tří členských nemocnic za celé nemocnice, ne jen za onkologii.",
            "Centrové léky jsou součet MOÚ a FNUSA; FN Brno je ve zprávě samostatně neuvádí, její úhrady rostou indexem akutní péče.",
            "Náklady FNUSA obsahují nevysvětlený rozdíl 42,3 mil. Kč mezi položkami a celkem (viz data/fnusa).",
        ],
    }


# prevádzkové ukazovatele z výročných správ (data/<nemocnica>/<nemocnica>-prevadzka.csv):
# hospitalizácie, lôžka, obložnosť, doba hospitalizácie, úväzky, platy, operácie… s číslom strany
OPS_LABELS = {
    "hospitalizace": "Hospitalizace", "luzka": "Lůžka", "oblozenost": "Obložnost lůžek", "alos": "Průměrná ošetřovací doba",
    "uvazky": "Úvazky (přepočtené)", "uvazky_lekari": "Úvazky lékařů", "uvazky_sestry": "Úvazky sester",
    "zamestnanci": "Zaměstnanci (fyzické osoby)", "plat": "Průměrný plat", "plat_lekari": "Průměrný plat lékaře",
    "plat_sestry": "Průměrný plat sestry", "mzdovy_fond": "Mzdový fond", "nadcasy": "Přesčasy",
    "ambulantne": "Ambulantní vyšetření", "operacie": "Operace", "case_mix": "Case-mix (CMI)",
}
UNITS = {"pacienti": "pacientů", "hospitalizácie": "hospitalizací", "lôžka": "lůžek", "dni": "dne", "úväzky": "úvazků",
         "osoby": "osob", "Kč/mesiac": "Kč měsíčně", "hodiny": "hodin", "vyšetrenia": "vyšetření", "operácie": "operací",
         "body CMI": "bodů", "Kč": "tis. Kč", "%": "%"}


def read_ops(key):
    path = ROOT / "data" / key.lower() / f"{key.lower()}-prevadzka.csv"
    if not path.exists():
        return {}
    ops = {}
    for r in read_csv(path):
        k = r["ukazovatel"]
        if k not in OPS_LABELS:
            raise SystemExit(f"{path.name}: neznámý ukazatel „{k}“")
        v = float(r["hodnota"])
        if r["jednotka"] == "Kč":
            v = tis(int(v))  # částky v tis. Kč jako všude ve webu
        o = ops.setdefault(k, {"label": OPS_LABELS[k], "unit": UNITS.get(r["jednotka"], r["jednotka"]), "page": r["strana"], "values": {}})
        o["values"][r["rok"]] = int(v) if v.is_integer() else v
    return ops


def main():
    members = {"FNUSA": build_fnusa(), "FNBRNO": build_fnbrno(), "MOU": build_mou()}
    for k, h in members.items():
        h["ops"] = read_ops(k)
    data = {**members, "NOC": build_noc([members["MOU"], members["FNBRNO"], members["FNUSA"]])}
    # NOC: sečíst ukazatele, které mají všichni členové za stejný rok
    noc_ops = {}
    for k in ("hospitalizace", "luzka", "uvazky", "operacie", "mzdovy_fond"):
        parts = [m["ops"].get(k) for m in members.values()]
        if not all(parts):
            continue
        years = set.intersection(*[set(p["values"]) for p in parts])
        if years:
            noc_ops[k] = {**parts[0], "page": "součet členů", "values": {y: sum(p["values"][y] for p in parts) for y in sorted(years)}}
    data["NOC"]["ops"] = noc_ops
    OUT.write_text(
        "// Vygenerováno tools/build_hospitals.py – neupravovat ručně. Částky v tis. Kč.\n"
        "window.HOSPITALS = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
        encoding="utf-8",
    )
    for h in data.values():
        print(f"{OUT.relative_to(ROOT)}: {h['short']} {h['year']} zp={h['zp']} tis. Kč, centrové léky={h['centreDrugs']}, "
              f"výnosy sedí={h['checks']['revenueSumMatches']}, rozdíl nákladů={h['checks']['costSumDiff']} tis. Kč")


if __name__ == "__main__":
    main()
