"""Načte účty pojišťoven + parametry z důvodových zpráv a vytvoří web/data.js.

Spuštění:  .venv/bin/python tools/build_data.py
Všechny částky v tis. Kč (stejně jako zdrojové sešity).
"""
import json
import os
import re
import warnings
from pathlib import Path

import openpyxl

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent.parent
D = Path(os.environ.get("UHRADOVKA_DATA", ROOT / "data")) / "ucty-pojistoven"
OUT = ROOT / "web" / "data.js"

INSURERS = ["111", "201", "205", "207", "209", "211", "213"]
INS_NAMES = {
    "111": "VZP", "201": "VoZP", "205": "ČPZP", "207": "OZP",
    "209": "ZPŠ", "211": "ZPMV", "213": "RBP", "SZP": "Zaměstnanecké (SZP)", "ALL": "Všechny pojišťovny",
}

# ---------------------------------------------------------------- segmenty
# key, název, skupina, paragraf/příloha ÚV 2027
SEGMENTS = [
    ("stoma", "Zubní lékaři", "Primární péče", "§ 9, příloha 11"),
    ("pl", "Praktičtí lékaři", "Primární péče", "§ 6, příloha 2"),
    ("gyn", "Gynekologie", "Primární péče", "§ 8, příloha 4"),
    ("as", "Ambulantní specialisté (bez centrových léků)", "Ambulantní specializovaná péče", "§ 7, příloha 3"),
    ("as_cl", "Centrové léky – ambulance", "Centrové léky", "§ 7, příloha 3"),
    ("fyzio", "Fyzioterapie", "Ambulantní specializovaná péče", "§ 12, příloha 7"),
    ("domaci", "Domácí péče", "Domácí a sociální péče", "§ 11, příloha 6"),
    ("soc", "Zdravotní péče v sociálních službách", "Domácí a sociální péče", "§ 11"),
    ("dial", "Dialýza", "Ambulantní specializovaná péče", "§ 13, příloha 8"),
    ("lab", "Laboratoře", "Komplement", "§ 10, příloha 5"),
    ("rdg", "Radiodiagnostika a ostatní komplement", "Komplement", "§ 10, příloha 5"),
    ("nem", "Nemocnice – akutní péče (bez centrových léků)", "Nemocnice", "§ 5, přílohy 1, 10, 12, 14, 15"),
    ("nem_cl", "Centrové léky – nemocnice", "Centrové léky", "§ 5, příloha 1"),
    ("jpl", "Jednodenní péče", "Nemocnice", "§ 20, příloha 13"),
    ("nasl", "Následná a dlouhodobá lůžková péče", "Následná péče a lázně", "§ 5, příloha 1"),
    ("lazne", "Lázně a ozdravovny", "Následná péče a lázně", "§ 17"),
    ("doprava", "Zdravotnická dopravní služba", "Doprava a záchranka", "§ 15"),
    ("zzs", "Záchranná služba a pohotovost", "Doprava a záchranka", "§ 14"),
    ("leky", "Léky na recept", "Léky a prostředky (mimo vyhlášku)", "mimo ÚV"),
    ("zp", "Zdravotnické prostředky na poukaz", "Léky a prostředky (mimo vyhlášku)", "mimo ÚV"),
    ("ockovani", "Očkovací látky", "Léky a prostředky (mimo vyhlášku)", "mimo ÚV"),
    ("zahr", "Léčení v zahraničí", "Ostatní", "mimo ÚV"),
    ("vratky", "Vratky (§ 16b)", "Ostatní", "mimo ÚV"),
    ("ostatni", "Ostatní náklady", "Ostatní", "–"),
]
SEG_KEYS = [s[0] for s in SEGMENTS]

# číslování řádků: staré (VZ 2024/2025) a nové s řádkem 4 "jednodenní péče" (2026)
OLD_TAIL = {"3": "lazne", "4": "doprava", "5": "zzs", "6": "leky", "7": "zp", "8": "zahr",
            "9": "vratky", "10": "ockovani", "11": "ostatni"}
NEW_TAIL = {"3": "lazne", "4": "jpl", "5": "doprava", "6": "zzs", "7": "leky", "8": "zp", "9": "zahr",
            "10": "vratky", "11": "ockovani", "12": "ostatni"}


def num(v):
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("\xa0", "").replace(" ", "")
    try:
        return float(s.replace(",", "."))
    except ValueError:
        return 0.0  # '––––––', '–' apod.


def ins_key(h):
    h = str(h or "").strip()
    m = re.match(r"(\d{3})", h)
    if m:
        return m.group(1)
    if h.startswith("SZP") or h.startswith("ZZP"):
        return "SZP"
    if h.startswith("Celkem") or h.startswith("ZP celkem"):
        return "ALL"
    return None


def rows(ws):
    return [list(r) for r in ws.iter_rows(values_only=True)]


def vz_columns(rs):
    """Sešity VZ / pololetí: jeden sloupec na pojišťovnu."""
    for i, r in enumerate(rs):
        cols = {j: ins_key(c) for j, c in enumerate(r) if ins_key(c)}
        if "201" in cols.values():
            return i, {j: k for j, k in cols.items()}
    raise ValueError("hlavička nenalezena")


def zpp_columns(rs, period):
    """Sešity ZPP: tři sloupce na pojišťovnu (OS 2025, ZPP 2026, %)."""
    for i, r in enumerate(rs):
        if any(ins_key(c) == "201" for c in r):
            sub = rs[i + 1]
            # hlavička může být i na stejném řádku jako ukazatele (list 2 ZFZP)
            if not any(str(c or "").strip() in ("OS 2025", "ZPP 2026") for c in sub):
                sub = r
            out, cur = {}, None
            for j, c in enumerate(r):
                k = ins_key(c)
                if k:
                    cur = k
                lab = str(sub[j] or "")
                if cur and lab.strip() == period:
                    out[j] = cur
                if cur and ins_key(lab) == cur and period in lab and "/" not in lab:
                    out[j] = cur
            if out:
                return i, out
    raise ValueError("hlavička ZPP nenalezena")


def by_code(rs, start, cols):
    """{kód řádku: {pojišťovna: hodnota}} – první výskyt kódu."""
    res = {}
    for r in rs[start + 1:]:
        code = str(r[0] or "").strip()
        if not code or code in res:
            continue
        res[code] = {k: num(r[j]) for j, k in cols.items()}
    return res


def to_segments(raw, new_layout):
    tail = NEW_TAIL if new_layout else OLD_TAIL
    out = {}
    for ins in INSURERS + ["SZP", "ALL"]:
        g = lambda c: raw.get(c, {}).get(ins, 0.0)
        seg = {
            "stoma": g("1.1"), "pl": g("1.2"), "gyn": g("1.3"), "fyzio": g("1.4"),
            "lab": g("1.5.1"), "rdg": g("1.5") - g("1.5.1"), "domaci": g("1.6"),
            "as": g("1.7") - g("1.7.1"), "as_cl": g("1.7.1"), "dial": g("1.8"), "soc": g("1.9"),
            "nem": g("2.1") - g("2.1.4"), "nem_cl": g("2.1.4"), "nasl": g("2.2"), "jpl": 0.0,
        }
        for code, key in tail.items():
            seg[key] = g(code)
        total = g("I.")
        seg_sum = sum(seg.values())
        out[ins] = {"seg": seg, "total": total, "check_diff": round(total - seg_sum, 1)}
    # součtové sloupce v sešitech nejsou úplné (např. jednodenní péče v ZZP celkem chybí),
    # proto SZP a ALL vždy sčítáme z jednotlivých pojišťoven
    for agg, members in (("SZP", [i for i in INSURERS if i != "111"]), ("ALL", INSURERS)):
        seg = {k: sum(out[i]["seg"][k] for i in members) for k in SEG_KEYS}
        total = sum(out[i]["total"] for i in members)
        out[agg] = {"seg": seg, "total": total, "check_diff": round(total - sum(seg.values()), 1)}
    return out


def load_costs_vz(path, new_layout=False):
    rs = rows(openpyxl.load_workbook(path, data_only=True).worksheets[0])
    start, cols = vz_columns(rs)
    return to_segments(by_code(rs, start, cols), new_layout)


def load_costs_zpp(path, period):
    rs = rows(openpyxl.load_workbook(path, data_only=True).worksheets[0])
    start, cols = zpp_columns(rs, period)
    return to_segments(by_code(rs, start + 1, cols), new_layout=True)


# ---------------------------------------------------------------- fond (příjmy, čerpání, saldo)
def section_rows(rs, start, cols, section):
    res, cur = {}, None
    for r in rs[start:]:
        code = str(r[0] or "").strip()
        if re.match(r"^[A-E]\.$", code):
            cur = code
            continue
        label = str(r[1] or "")
        if cur == section and code and code not in res:
            res[code] = {k: num(r[j]) for j, k in cols.items()}
        if cur == section and label.startswith("Saldo") or (not code and label.startswith("Saldo")):
            res["saldo"] = {k: num(r[j]) for j, k in cols.items()}
    return res


def load_fund_vz(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["2 ZFZP saldo"]
    rs = rows(ws)
    start, cols = vz_columns(rs)
    d = section_rows(rs, 0, cols, "D.")
    e = section_rows(rs, 0, cols, "E.")
    saldo = None
    for r in rs:
        if str(r[1] or "").startswith("Saldo"):
            saldo = {k: num(r[j]) for j, k in cols.items()}
    zuk = rows(wb["1 ZUK"])
    s2, c2 = vz_columns(zuk)
    z = by_code(zuk, s2, c2)
    out = {}
    for ins in INSURERS + ["SZP", "ALL"]:
        out[ins] = {
            "income": d["I."][ins], "spending": e["II."][ins], "health": e["1"][ins],
            "saldo": saldo[ins], "insured": z["2"][ins],
            # ř. 3: pojistné po přerozdělení – základ pro standardizované pojištěnce
            "premium": d["3"][ins],
        }
    return out


def load_fund_zpp(path, period):
    wb = openpyxl.load_workbook(path, data_only=True)
    rs = rows(wb["2 ZFZP"])
    # najdi oddíl D (saldo) – hlavičky jsou zopakované uvnitř
    d_idx = next(i for i, r in enumerate(rs) if str(r[0] or "").strip() == "D.")
    start, cols = zpp_columns(rs[d_idx:], period)
    part = rs[d_idx:]
    inc = spe = hea = sal = prem = None
    sect = "D."
    for r in part[start:]:
        code = str(r[0] or "").strip()
        if code == "E.":
            sect = "E."
        lab = str(r[1] or "")
        vals = {k: num(r[j]) for j, k in cols.items()}
        if sect == "D." and code == "I." and inc is None:
            inc = vals
        if sect == "D." and code == "3" and prem is None:
            prem = vals
        if sect == "E." and code == "II." and spe is None:
            spe = vals
        if sect == "E." and code == "1" and hea is None:
            hea = vals
        if lab.startswith("Saldo") and sal is None:
            sal = vals
    zuk = rows(wb["1_ZUK"])
    s2, c2 = zpp_columns(zuk, period)
    z = by_code(zuk, s2 + 1, c2)
    out = {}
    for ins in INSURERS + ["SZP", "ALL"]:
        out[ins] = {"income": inc[ins], "spending": spe[ins], "health": hea[ins],
                    "saldo": sal[ins], "insured": z["2"][ins], "premium": prem[ins]}
    return out


# ---------------------------------------------------------------- parametry MZ (důvodové zprávy)
# Hodnoty přepsané z tabulek růstu po segmentech (tis. Kč). Index = cíl / základ.
MZ_2025 = {  # Odůvodnění ÚV 2025, s. 6 (208): rok 2024 -> 2025
    "source": "Odůvodnění k ÚV 2025, tabulka růstu nákladů po segmentech (str. 6 PDF)",
    "base_label": "ZPP 2024 + 3 mld. Kč", "total": [498390687, 514964138],
    "seg": {
        "stoma": [19137351, 19692335], "pl": [29762345, 31005923], "gyn": [6533211, 6707419],
        "fyzio": [5077930, 5353145], "lab": [13752282, 14425456],
        "rdg": [18022423 - 13752282, 18795833 - 14425456], "domaci": [5101191, 5334418],
        "as": [41899937 - 3991862, 43837324 - 4411008], "as_cl": [3991862, 4411008],
        "dial": [3403101, 3420117], "soc": [6305493, 6557713],
        "nem": [214586543, 214352644], "nem_cl": [36022754, 39805143], "jpl": [0, 0],
        "nasl": [33821365, 37527848], "lazne": [5002013, 4945990], "doprava": [2554218, 2607857],
        "zzs": [5986978, 6246561], "leky": [48634521, 51455323], "zp": [12337073, 13015612],
        "zahr": [1332370, 1359017], "vratky": [1129300, 1129300], "ockovani": [1684868, 1726990],
        "ostatni": [55700, 55700],
    },
    "income": 529700000,
}
MZ_2026 = {  # Důvodová zpráva ÚV 2026, s. 7 (228): rok 2025 -> 2026
    "source": "Důvodová zpráva k ÚV 2026, tabulka růstu nákladů po segmentech (str. 7 PDF)",
    "base_label": "ZPP 2025", "total": [525982919, 555658056],
    "seg": {
        "stoma": [19830329, 25039261], "pl": [32651391, 34842920], "gyn": [7009114, 7349280],
        "fyzio": [5541998, 5699684], "lab": [16771143, 16700469], "rdg": [3693898, 3670176],
        "domaci": [5748613, 6411112], "as": [42900323, 46650755], "as_cl": [3932172, 4270843],
        "dial": [3464484, 3509477], "soc": [7152906, 7700339],
        "nem": [218402448, 223916455], "nem_cl": [40363420, 43839854], "jpl": [0, 0],
        "nasl": [35905255, 39019713], "lazne": [4729547, 4749681], "doprava": [2413339, 2523923],
        "zzs": [6423274, 6954749], "leky": [51556526, 53921785], "zp": [14057475, 15257449],
        "zahr": [1597728, 1615694], "vratky": [465940, 474954], "ockovani": [1290296, 1456151],
        "ostatni": [81300, 83333],
    },
    "income": 560300000,
}
MZ_2027 = {  # Důvodová zpráva ÚV 2027, s. 8 (282): ZPP 2026, OS 2026 -> 2027
    "source": "Důvodová zpráva k ÚV 2027, tabulka na str. 8 PDF",
    "base_label": "očekávaná skutečnost 2026", "total": [556105734, 583660395], "total_zpp": 558300757,
    "seg": {  # [OS 2026, odhad 2027, ZPP 2026]
        "stoma": [23579531, 24586377, 24820559], "pl": [35668577, 37551878, 35668577],
        "gyn": [8043386, 8472098, 7312169], "fyzio": [5910492, 6112631, 5910492],
        "lab": [16151630, 16994745, 16151630], "rdg": [4906469, 5334804, 4906469],
        "domaci": [6766359, 7248124, 6766359], "as": [45375379, 47671373, 45603396],
        "as_cl": [3963478, 4209419, 3963478], "dial": [3479841, 3585628, 3479841],
        "soc": [8563155, 9309006, 8563155], "nem": [226225325, 234339097, 226906043],
        "nem_cl": [42613315, 45599695, 43482974], "jpl": [3743231, 4335410, 3119359],
        "nasl": [36310807, 38696427, 36310807], "lazne": [4753623, 4841565, 4753623],
        "doprava": [2486317, 2615108, 2486317], "zzs": [6936775, 7250317, 7151314],
        "leky": [51787373, 54459601, 51787373], "zp": [15068697, 16381181, 15068697],
        "zahr": [1629983, 1796567, 1629983], "vratky": [796894, 828770, 796894],
        "ockovani": [1264598, 1360076, 1580748], "ostatni": [80500, 80500, 80500],
    },
    "other_funds": [3816000 + 16222660, 4816000 + 16466000],  # fond prevence + ostatní fondy
    "income": 605000000, "income_2026": 560600000,
    "sensitivity": [
        {"id": "vyber", "label": "Vyšší výběr pojistného než predikce MF", "value": 3000000},
        {"id": "naklady26", "label": "Nižší náklady roku 2026 (potvrzení trendu)", "value": 2500000},
        {"id": "provoz", "label": "Úspory provozních fondů pojišťoven", "value": 3000000},
        {"id": "ezadanka", "label": "Rychlejší náběh elektronické žádanky (laboratoře)", "value": 1500000},
        {"id": "tep", "label": "Individuální dohody u endoprotéz nad minimum", "value": -1000000},
        {"id": "sestry", "label": "Vyšší dopad úhrady terénních sester", "value": -500000},
        {"id": "alzheimer", "label": "Nové léky na Alzheimerovu chorobu", "value": -3200000},
        {"id": "ockpers", "label": "Bonifikace za očkování personálu nemocnic", "value": -1300000},
        {"id": "objem", "label": "Vyšší růst objemu péče (deregulace)", "value": -2000000},
        {"id": "fondy", "label": "Vyšší růst výdajů provozních fondů", "value": -1500000},
        {"id": "slevy", "label": "Omezená aplikace indexů cenové slevy (centrové léky)", "value": -500000},
        {"id": "transf", "label": "Podpora transformace nemocnic", "value": -2000000},
    ],
}
# Predikce MF listopad 2026, tab. 3.3.1: růst objemu mezd a platů v %
MF_WAGES = {"2024": 6.1, "2025": 7.3, "2026": 7.4, "2027": 6.6, "2028": 5.3, "2029": 4.8}


def main():
    costs = {
        "VZ2024": load_costs_vz(D / "Náklady na zdravotní služby VZ 2024.xlsx"),
        "VZ2025": load_costs_vz(D / "Náklady na zdravotní služby VZ 2025.xlsx"),
        "OS2025": load_costs_zpp(D / "Náklady na zdravotní služby ZPP 2026.xlsx", "OS 2025"),
        "ZPP2026": load_costs_zpp(D / "Náklady na zdravotní služby ZPP 2026.xlsx", "ZPP 2026"),
        "H12026": load_costs_vz(D / "Náklady na zdravotní služby 1. pololetí 2026.xlsx", new_layout=True),
    }
    fund = {
        "VZ2024": load_fund_vz(D / "Základní fond zdravotního pojištění - VZ 2024.xlsx"),
        "VZ2025": load_fund_vz(D / "Základní fond zdravotního pojištění - VZ 2025.xlsx"),
        "OS2025": load_fund_zpp(D / "Základní fond zdravotního pojištění - ZPP 2026.xlsx", "OS 2025"),
        "ZPP2026": load_fund_zpp(D / "Základní fond zdravotního pojištění - ZPP 2026.xlsx", "ZPP 2026"),
        "H12026": load_fund_vz(D / "Základní fond zdravotního pojištění - 1. pololetí 2026.xlsx"),
    }
    # kontroly
    for p, c in costs.items():
        print(f"{p:8s} náklady celkem: {c['ALL']['total']/1e6:8.1f} mld.  rozdíl segmenty vs ř. I.: {c['ALL']['check_diff']:.0f} tis.")
    for p, f in fund.items():
        a = f["ALL"]
        print(f"{p:8s} příjmy {a['income']/1e6:7.1f}  čerpání {a['spending']/1e6:7.1f}  saldo {a['saldo']/1e6:6.1f}  pojištěnci {a['insured']/1e6:.2f} mil.")
    data = {
        "insurers": INSURERS, "insNames": INS_NAMES,
        "segments": [{"key": k, "name": n, "group": g, "ref": r} for k, n, g, r in SEGMENTS],
        "costs": costs, "fund": fund,
        "mz": {"2025": MZ_2025, "2026": MZ_2026, "2027": MZ_2027}, "mfWages": MF_WAGES,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text("window.DATA = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    print("zapsáno", OUT)


if __name__ == "__main__":
    main()
