"""Vyrobí zkušební sešity .xlsx ve stejném rozložení jako sešity pojišťoven, z čísel ve web/data.js.

Slouží k testu tools/build_data.py bez originálních dat (ta nejsou v repozitáři):
    python3 tests/make_workbooks.py /tmp/zkusebni-data            # sešity + config pro současný rok
    python3 tests/make_workbooks.py /tmp/data-2028 --shift 1       # vše posunuté o rok (ÚV 2028)

--shift N posune roky v názvech souborů, období, sloupcích ZPP, parametrech MZ a růstu mezd o N let,
čísla zůstanou stejná. Tím se ověří, že stránka se postaví pro jiný cílový rok bez zásahu do kódu.
"""
import argparse
import copy
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent


def load_data(path):
    txt = path.read_text(encoding="utf-8")
    return json.loads(txt[txt.index("{"): txt.rindex("}") + 1])


def shift_years(s, n):
    return re.sub(r"\b(20[2-3]\d)\b", lambda m: str(int(m.group(1)) + n), s) if n else s


def raw_rows(seg, total, layout):
    """Segmenty -> řádky sešitu (kód: hodnota), opak výpočtu v build_data.py."""
    r = {
        "I.": total, "1.1": seg["stoma"], "1.2": seg["pl"], "1.3": seg["gyn"], "1.4": seg["fyzio"],
        "1.5": seg["lab"] + seg["rdg"], "1.5.1": seg["lab"], "1.6": seg["domaci"],
        "1.7": seg["as"] + seg["as_cl"], "1.7.1": seg["as_cl"], "1.8": seg["dial"], "1.9": seg["soc"],
        "2.1": seg["nem"] + seg["nem_cl"], "2.1.4": seg["nem_cl"], "2.2": seg["nasl"],
    }
    r["1"] = sum(r[c] for c in ("1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9"))
    r["2"] = r["2.1"] + r["2.2"]
    for code, key in layout.items():
        r[code] = seg[key]
    order = ["I.", "1", "1.1", "1.2", "1.3", "1.4", "1.5", "1.5.1", "1.6", "1.7", "1.7.1", "1.8", "1.9", "2", "2.1", "2.1.4", "2.2"]
    return [(c, r[c]) for c in order] + [(c, r[c]) for c in sorted(layout, key=int)]


LABELS = {"I.": "Náklady na zdravotní služby celkem", "1": "Ambulantní péče", "2": "Lůžková péče", "4": "Jednodenní péče"}


def header(ins_list, names):
    return [f"{i} {names.get(i, '')}".strip() for i in ins_list] + ["SZP celkem", "ZP celkem"]


def write_costs_vz(path, costs, ins_list, names, layout, extra_rows=()):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Náklady"
    ws.append(["Náklady na zdravotní služby (tis. Kč)"])
    ws.append(["Řádek", "Ukazatel"] + header(ins_list, names))
    cols = ins_list + ["SZP", "ALL"]
    per = {i: dict(raw_rows(costs[i]["seg"], costs[i]["total"], layout)) for i in cols}
    for code, _ in raw_rows(costs[ins_list[0]]["seg"], 0, layout):
        ws.append([code, LABELS.get(code, f"řádek {code}")] + [per[i][code] for i in cols])
    for code, label, val in extra_rows:
        ws.append([code, label] + [val for _ in cols])
    wb.save(path)


def write_costs_zpp(path, by_col, ins_list, names, layout):
    """by_col: {'OS 2025': costs, 'ZPP 2026': costs} – tři sloupce na pojišťovnu (OS, ZPP, %)."""
    wb = openpyxl.Workbook()
    ws = wb.active
    labels = list(by_col)
    cols = ins_list + ["SZP", "ALL"]
    head, sub = ["Řádek", "Ukazatel"], [None, None]
    for h in header(ins_list, names):
        head += [h, None, None]
        sub += labels + ["%"]
    ws.append(["Náklady na zdravotní služby – zdravotně pojistný plán (tis. Kč)"])
    ws.append(head)
    ws.append(sub)
    per = {(lab, i): dict(raw_rows(by_col[lab][i]["seg"], by_col[lab][i]["total"], layout)) for lab in labels for i in cols}
    for code, _ in raw_rows(by_col[labels[0]][ins_list[0]]["seg"], 0, layout):
        row = [code, LABELS.get(code, f"řádek {code}")]
        for i in cols:
            a, b = per[(labels[0], i)][code], per[(labels[1], i)][code]
            row += [a, b, (b / a * 100) if a else None]
        ws.append(row)
    wb.save(path)


def fund_rows(f):
    return [("D.", "Příjmy", None), ("I.", "Příjmy celkem", "income"), ("3", "Pojistné po přerozdělení", "premium"),
            ("E.", "Výdaje", None), ("II.", "Čerpání celkem", "spending"), ("1", "Náklady na zdravotní služby", "health"),
            ("", "Saldo příjmů a výdajů", "saldo")]


def write_fund_vz(path, fund, ins_list, names):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "2 ZFZP saldo"
    cols = ins_list + ["SZP", "ALL"]
    ws.append(["Základní fond zdravotního pojištění"])
    ws.append(["Řádek", "Ukazatel"] + header(ins_list, names))
    for code, label, key in fund_rows(fund):
        ws.append([code, label] + ([fund[i][key] for i in cols] if key else []))
    z = wb.create_sheet("1 ZUK")
    z.append(["Řádek", "Ukazatel"] + header(ins_list, names))
    z.append(["2", "Počet pojištěnců"] + [fund[i]["insured"] for i in cols])
    wb.save(path)


def write_fund_zpp(path, by_col, ins_list, names):
    wb = openpyxl.Workbook()
    labels = list(by_col)
    cols = ins_list + ["SZP", "ALL"]
    head, sub = ["Řádek", "Ukazatel"], [None, None]
    for h in header(ins_list, names):
        head += [h, None, None]
        sub += labels + ["%"]
    ws = wb.active
    ws.title = "2 ZFZP"
    ws.append(["Základní fond zdravotního pojištění – plán"])
    ws.append(["D.", "Příjmy"])
    ws.append(head)
    ws.append(sub)
    for code, label, key in fund_rows(None)[1:]:
        if not key:
            ws.append([code, label])
            continue
        row = [code, label]
        for i in cols:
            a, b = by_col[labels[0]][i][key], by_col[labels[1]][i][key]
            row += [a, b, (b / a * 100) if a else None]
        ws.append(row)
    z = wb.create_sheet("1_ZUK")
    z.append(head)
    z.append(sub)
    row = ["2", "Počet pojištěnců"]
    for i in cols:
        row += [by_col[labels[0]][i]["insured"], by_col[labels[1]][i]["insured"], None]
    z.append(row)
    wb.save(path)


def make(out, shift=0, data_js=ROOT / "web" / "data.js", config=ROOT / "data" / "config.json", extra_rows=()):
    data = load_data(data_js)
    cfg = json.loads(config.read_text(encoding="utf-8"))
    out = Path(out)
    cfg = json.loads(shift_years(json.dumps(cfg, ensure_ascii=False), shift))
    # klíče roků v objektech (decrees, mfWages) posunout také
    cfg["decrees"] = {str(int(y)): d for y, d in cfg["decrees"].items()}
    cfg["mfWages"] = {str(int(y)): v for y, v in cfg["mfWages"].items()}
    ddir = out / cfg.get("dataDir", "ucty-pojistoven")
    ddir.mkdir(parents=True, exist_ok=True)
    (out / "mz").mkdir(exist_ok=True)
    ins_list, names = data["insurers"], data["insNames"]
    orig_keys = {shift_years(k, shift): k for k in data["costs"]}  # posunutý klíč -> původní

    by_file = {}
    for p in cfg["periods"]:
        src = orig_keys[p["key"]]
        for part in ("costs", "fund"):
            c = p[part]
            by_file.setdefault((part, c["file"]), {"spec": c, "cols": {}})["cols"][c.get("column")] = data[part][src]
    for (part, fname), v in by_file.items():
        spec, path = v["spec"], ddir / fname
        layout = cfg["rowLayouts"].get(spec.get("rowLayout", "new"), {})
        if part == "costs" and spec["format"] == "vz":
            write_costs_vz(path, v["cols"][None], ins_list, names, layout, extra_rows)
        elif part == "costs":
            write_costs_zpp(path, v["cols"], ins_list, names, layout)
        elif spec["format"] == "vz":
            write_fund_vz(path, v["cols"][None], ins_list, names)
        else:
            write_fund_zpp(path, v["cols"], ins_list, names)

    for y, d in cfg["decrees"].items():
        mz = copy.deepcopy(data["mz"][str(int(y) - shift)])
        for k in ("source", "base_label"):
            mz[k] = shift_years(mz[k], shift)
        (out / d["params"]).write_text(json.dumps(mz, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "config.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")
    return out / "config.json"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--shift", type=int, default=0)
    a = ap.parse_args()
    print("config:", make(a.out, a.shift))
    sys.exit(0)
