"""Načte účty pojišťoven + parametry z důvodových zpráv a vytvoří web/data.js.

Co se načte, říká data/config.json (cílový rok, období se sešity, parametry MZ, růst mezd MF).
Pro novou vyhlášku stačí upravit config a dodat soubory, kód se nemění.

Spuštění:  .venv/bin/python tools/build_data.py [--config data/config.json] [--out web/data.js]
Všechny částky v tis. Kč (stejně jako zdrojové sešity).
"""
import argparse
import json
import os
import re
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = ROOT / "data" / "config.json"
DEFAULT_OUT = ROOT / "web" / "data.js"
TOLERANCE = 1.0  # tis. Kč: rozdíl součtu segmentů proti řádku „celkem“, který ještě bereme jako shodu


class BuildError(Exception):
    """Chyba vstupních dat se srozumitelným popisem."""


WARNINGS = None  # server (nahrání sešitů) sem dá seznam a upozornění si přečte


def warn(msg):
    if WARNINGS is not None:
        WARNINGS.append(msg)
    print("UPOZORNĚNÍ:", msg, file=sys.stderr)


# ---------------------------------------------------------------- pomocné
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


def ins_label(h):
    """'201 VoZP' -> 'VoZP' (název ze záhlaví sešitu, když chybí v configu)."""
    return re.sub(r"^\d{3}\s*[-–]?\s*", "", str(h or "").strip()) or str(h)


def rows(ws):
    return [list(r) for r in ws.iter_rows(values_only=True)]


def open_wb(path, where):
    import openpyxl
    if not path.exists():
        raise BuildError(f"Chybí soubor {path} ({where}). Doplňte ho, nebo opravte název v data/config.json.")
    try:
        return openpyxl.load_workbook(path, data_only=True)
    except Exception as e:  # poškozený nebo jiný formát
        raise BuildError(f"Soubor {path} ({where}) nejde otevřít jako .xlsx: {e}")


def sheet(wb, names, path, where):
    """První existující list z `names` (int = pořadí listu)."""
    for n in names:
        if isinstance(n, int) and n < len(wb.worksheets):
            return wb.worksheets[n]
        if n in wb.sheetnames:
            return wb[n]
    raise BuildError(f"V souboru {path.name} ({where}) chybí list {' / '.join(map(str, names))}. Listy v souboru: {', '.join(wb.sheetnames)}.")


def is_insurer(k):
    return k is not None and len(k) == 3 and k.isdigit()


def vz_columns(rs, where):
    """Sešity VZ / pololetí: jeden sloupec na pojišťovnu. Vrací (řádek záhlaví, {sloupec: kód}, {kód: text záhlaví})."""
    for i, r in enumerate(rs):
        cols = {j: ins_key(c) for j, c in enumerate(r) if ins_key(c)}
        if any(is_insurer(k) for k in cols.values()):
            return i, cols, {ins_key(c): str(c) for c in r if ins_key(c)}
    raise BuildError(f"{where}: nenašel jsem záhlaví se sloupci pojišťoven (buňky typu „201 VoZP“).")


def zpp_columns(rs, column, known_cols, where):
    """Sešity ZPP: několik sloupců na pojišťovnu (např. OS 2025, ZPP 2026, %). Vybere sloupce `column`."""
    for i, r in enumerate(rs):
        if any(is_insurer(ins_key(c)) for c in r):
            sub = rs[i + 1] if i + 1 < len(rs) else r
            # podzáhlaví může být i na stejném řádku jako ukazatele (list 2 ZFZP)
            if not any(str(c or "").strip() in known_cols for c in sub):
                sub = r
            out, names, cur = {}, {}, None
            for j, c in enumerate(r):
                k = ins_key(c)
                if k:
                    cur = k
                    names[k] = str(c)
                lab = str(sub[j] or "")
                if cur and lab.strip() == column:
                    out[j] = cur
                if cur and ins_key(lab) == cur and column in lab and "/" not in lab:
                    out[j] = cur
            if out:
                return i, out, names
            found = sorted({str(c).strip() for c in sub if c})
            raise BuildError(f"{where}: sloupec „{column}“ nenalezen. V záhlaví jsou: {', '.join(found)}. Opravte „column“ v data/config.json.")
    raise BuildError(f"{where}: nenašel jsem záhlaví se sloupci pojišťoven.")


def by_code(rs, start, cols):
    """{kód řádku: {pojišťovna: hodnota}} a {kód: popis} – první výskyt kódu."""
    res, labels = {}, {}
    for r in rs[start + 1:]:
        code = str(r[0] or "").strip()
        if not code or code in res:
            continue
        res[code] = {k: num(r[j]) for j, k in cols.items()}
        labels[code] = str(r[1] or "").strip() if len(r) > 1 else ""
    return res, labels


# ---------------------------------------------------------------- náklady po segmentech
class Builder:
    def __init__(self, cfg, data_root):
        self.cfg = cfg
        self.data_root = data_root
        self.dir = data_root / cfg.get("dataDir", "ucty-pojistoven")
        self.segments = cfg["segments"]
        self.seg_keys = [s["key"] for s in self.segments]
        self.known_cols = {p[part]["column"] for p in cfg["periods"] for part in ("costs", "fund") if p[part].get("column")}
        self.insurers = None  # zjistí se ze sešitů
        self.header_names = {}

    def check_insurers(self, found, where):
        found = sorted(k for k in found if is_insurer(k))
        if not found:
            raise BuildError(f"{where}: v záhlaví nejsou žádné pojišťovny.")
        if self.insurers is None:
            self.insurers = found
            return
        missing = sorted(set(self.insurers) - set(found))
        extra = sorted(set(found) - set(self.insurers))
        if missing:
            raise BuildError(f"{where}: chybí sloupec pojišťovny {', '.join(missing)} (v ostatních sešitech je).")
        if extra:
            raise BuildError(f"{where}: navíc pojišťovna {', '.join(extra)}, kterou ostatní sešity nemají. Sjednoťte sešity.")

    def to_segments(self, raw, labels, layout_name, where):
        layouts = self.cfg["rowLayouts"]
        if layout_name not in layouts:
            raise BuildError(f"{where}: neznámé rozložení řádků „{layout_name}“ (v configu jsou {', '.join(layouts)}).")
        tail = layouts[layout_name]
        total_row = self.cfg.get("totalRow", "I.")
        if total_row not in raw:
            raise BuildError(f"{where}: chybí řádek „{total_row}“ (náklady celkem).")

        used = set(tail) | {total_row}
        for s in self.segments:
            used |= {c.lstrip("-") for c in s.get("rows", [])}
        # neznámé řádky jen nahlásíme: kód, který není použit ani není nadřazený použitému (1 -> 1.1)
        for code in raw:
            if code in used or any(u.startswith(code + ".") for u in used):
                continue
            if re.match(r"^[A-Z]+\.$", code) or not re.match(r"^[\dIVX.]+$", code):
                continue  # oddíly a texty
            if any(raw[code].get(i) for i in raw[code]):
                warn(f"{where}: řádek {code} „{labels.get(code, '')}“ není přiřazen k žádnému segmentu (doplňte ho do data/config.json).")

        out = {}
        for ins in self.insurers:
            g = lambda c: raw.get(c, {}).get(ins, 0.0)
            seg = {k: 0.0 for k in self.seg_keys}
            for s in self.segments:
                for c in s.get("rows", []):
                    seg[s["key"]] += -g(c[1:]) if c.startswith("-") else g(c)
            for code, key in tail.items():
                if key not in seg:
                    raise BuildError(f"data/config.json: rozložení „{layout_name}“ odkazuje na neznámý segment „{key}“.")
                seg[key] += g(code)
            total = g(total_row)
            out[ins] = {"seg": seg, "total": total, "check_diff": round(total - sum(seg.values()), 1)}
        # součtové sloupce v sešitech nejsou úplné (např. jednodenní péče v ZZP celkem chybí),
        # proto souhrny vždy sčítáme z jednotlivých pojišťoven
        for agg, a in self.cfg["aggregates"].items():
            members = [i for i in self.insurers if i not in a.get("exclude", [])]
            seg = {k: sum(out[i]["seg"][k] for i in members) for k in self.seg_keys}
            total = sum(out[i]["total"] for i in members)
            out[agg] = {"seg": seg, "total": total, "check_diff": round(total - sum(seg.values()), 1)}
        bad = [f"{i}: {c['check_diff']:+,.0f} tis. Kč".replace(",", " ") for i, c in out.items() if abs(c["check_diff"]) >= TOLERANCE]
        if bad:
            raise BuildError(f"{where}: součet segmentů nesedí s řádkem „{total_row}“ ({'; '.join(bad)}). "
                             "Pravděpodobně se změnilo číslování řádků – zkontrolujte rowLayout v data/config.json.")
        return out

    def load_costs(self, p):
        c = p["costs"]
        path, where = self.dir / c["file"], f"období {p['key']}, náklady ({c['file']})"
        wb = open_wb(path, where)
        rs = rows(sheet(wb, c.get("sheets", [0]), path, where))
        if c["format"] == "vz":
            start, cols, names = vz_columns(rs, where)
            raw, labels = by_code(rs, start, cols)
        elif c["format"] == "zpp":
            start, cols, names = zpp_columns(rs, c["column"], self.known_cols, where)
            raw, labels = by_code(rs, start + 1, cols)
        else:
            raise BuildError(f"{where}: neznámý formát „{c['format']}“ (vz / zpp).")
        self.check_insurers(cols.values(), where)
        self.header_names.update(names)
        return self.to_segments(raw, labels, c.get("rowLayout", "new"), where)

    # ------------------------------------------------------------ fond (příjmy, čerpání, saldo)
    def fund_values(self, vals, where, what):
        for ins in self.insurers + list(self.cfg["aggregates"]):
            if ins not in vals:
                raise BuildError(f"{where}: v řádku „{what}“ chybí sloupec {ins}.")
        return vals

    def load_fund(self, p):
        c = p["fund"]
        path, where = self.dir / c["file"], f"období {p['key']}, základní fond ({c['file']})"
        wb = open_wb(path, where)
        if c["format"] == "vz":
            rs = rows(sheet(wb, c.get("sheets", ["2 ZFZP saldo"]), path, where))
            _, cols, _ = vz_columns(rs, where)
            d, e, sect, saldo = {}, {}, None, None
            for r in rs:
                code = str(r[0] or "").strip()
                if re.match(r"^[A-E]\.$", code):
                    sect = code
                    continue
                vals = {k: num(r[j]) for j, k in cols.items()}
                if sect == "D." and code and code not in d:
                    d[code] = vals
                if sect == "E." and code and code not in e:
                    e[code] = vals
                if str(r[1] or "").startswith("Saldo") and saldo is None:
                    saldo = vals
            zuk = rows(sheet(wb, c.get("zukSheets", ["1 ZUK"]), path, where))
            s2, c2, _ = vz_columns(zuk, where + ", list ZUK")
            z, _ = by_code(zuk, s2, c2)
        elif c["format"] == "zpp":
            rs = rows(sheet(wb, c.get("sheets", ["2 ZFZP"]), path, where))
            d_idx = next((i for i, r in enumerate(rs) if str(r[0] or "").strip() == "D."), None)
            if d_idx is None:
                raise BuildError(f"{where}: chybí oddíl „D.“ (příjmy).")
            part = rs[d_idx:]
            start, cols, _ = zpp_columns(part, c["column"], self.known_cols, where)
            d, e, sect, saldo = {}, {}, "D.", None
            for r in part[start:]:
                code = str(r[0] or "").strip()
                if code == "E.":
                    sect = "E."
                vals = {k: num(r[j]) for j, k in cols.items()}
                if sect == "D." and code and code not in d:
                    d[code] = vals
                if sect == "E." and code and code not in e:
                    e[code] = vals
                if str(r[1] or "").startswith("Saldo") and saldo is None:
                    saldo = vals
            zuk = rows(sheet(wb, c.get("zukSheets", ["1_ZUK", "1 ZUK"]), path, where))
            s2, c2, _ = zpp_columns(zuk, c["column"], self.known_cols, where + ", list ZUK")
            z, _ = by_code(zuk, s2 + 1, c2)
        else:
            raise BuildError(f"{where}: neznámý formát „{c['format']}“ (vz / zpp).")
        need = [("D.", d, "I.", "příjmy"), ("D.", d, "3", "pojistné po přerozdělení"), ("E.", e, "II.", "čerpání"),
                ("E.", e, "1", "náklady na zdravotní služby"), ("ZUK", z, "2", "počet pojištěnců")]
        for sect_name, src, code, what in need:
            if code not in src:
                raise BuildError(f"{where}: chybí řádek {code} ({what}) v oddílu {sect_name}.")
        if saldo is None:
            raise BuildError(f"{where}: chybí řádek „Saldo“.")
        self.check_insurers(cols.values(), where)
        v = lambda src, code, what: self.fund_values(src[code], where, what)
        inc, prem = v(d, "I.", "příjmy"), v(d, "3", "pojistné po přerozdělení")
        spe, hea = v(e, "II.", "čerpání"), v(e, "1", "náklady na zdravotní služby")
        ins_n, sal = v(z, "2", "počet pojištěnců"), self.fund_values(saldo, where, "saldo")
        return {ins: {"income": inc[ins], "spending": spe[ins], "health": hea[ins], "saldo": sal[ins], "insured": ins_n[ins],
                      # ř. 3: pojistné po přerozdělení – základ pro standardizované pojištěnce
                      "premium": prem[ins]}
                for ins in self.insurers + list(self.cfg["aggregates"])}

    # ------------------------------------------------------------ parametry MZ
    def load_decrees(self):
        out = {}
        for year, dcr in sorted(self.cfg["decrees"].items()):
            path = self.data_root / dcr["params"]
            if not path.exists():
                raise BuildError(f"Chybí parametry MZ pro ÚV {year}: {path}. Vytěžte je z PDF (tools/extract_mz.py) nebo doplňte ručně.")
            mz = {k: v for k, v in json.loads(path.read_text(encoding="utf-8")).items() if not k.startswith("_")}
            for need in ("source", "base_label", "total", "seg", "income"):
                if need not in mz:
                    raise BuildError(f"{path}: chybí položka „{need}“.")
            unknown = sorted(set(mz["seg"]) - set(self.seg_keys))
            if unknown:
                warn(f"{path}: segmenty {', '.join(unknown)} nejsou v data/config.json → segments, ignoruji je.")
            for k in self.seg_keys:
                if k not in mz["seg"]:
                    warn(f"{path}: chybí segment {k}, beru index 1 (beze změny).")
                    mz["seg"][k] = [0, 0] + ([0] if int(year) == self.cfg["target"] else [])
            mz["seg"] = {k: mz["seg"][k] for k in self.seg_keys}
            out[str(year)] = mz
        return out

    # ------------------------------------------------------------ kontroly konfigurace
    def check_config(self):
        cfg, T = self.cfg, self.cfg["target"]
        kinds = {(p["kind"], p["year"]) for p in cfg["periods"]}
        need = [("actual", T - 3, "skutečnost T−3 (start časové řady a test na minulosti)"),
                ("actual", T - 2, "skutečnost T−2"),
                ("expected", T - 2, "očekávaná skutečnost T−2 (kontrola plánu)"),
                ("plan", T - 1, "plán ZPP T−1 (základ prognózy)")]
        for kind, year, what in need:
            if (kind, year) not in kinds:
                raise BuildError(f"data/config.json: chybí období {kind} {year} – {what}. Cílový rok je {T}.")
        for y in (T - 2, T - 1, T):
            if str(y) not in cfg["decrees"]:
                raise BuildError(f"data/config.json: chybí decrees.{y} (parametry MZ k ÚV {y}).")
        for y in (T - 3, T - 2, T - 1, T, T + 1, T + 2):
            if str(y) not in cfg["mfWages"]:
                raise BuildError(f"data/config.json: chybí mfWages.{y} (růst objemu mezd MF).")
        keys = [p["key"] for p in cfg["periods"]]
        if len(set(keys)) != len(keys):
            raise BuildError("data/config.json: klíče období (key) se opakují.")

    def build(self):
        self.check_config()
        costs, fund = {}, {}
        for p in self.cfg["periods"]:
            costs[p["key"]] = self.load_costs(p)
            fund[p["key"]] = self.load_fund(p)
        names = dict(self.cfg.get("insurerNames", {}))
        for i in self.insurers:
            if i not in names:
                names[i] = ins_label(self.header_names.get(i, i))
                warn(f"pojišťovna {i} není v insurerNames, beru název ze záhlaví: {names[i]}")
        for agg, a in self.cfg["aggregates"].items():
            names[agg] = a["name"]
        meta = {
            "target": self.cfg["target"],
            "periods": [{"key": p["key"], "year": p["year"], "kind": p["kind"], "label": p["label"]} for p in self.cfg["periods"]],
            "decrees": {y: {k: d[k] for k in ("name", "act", "tablePage", "sensitivityPages") if k in d} for y, d in self.cfg["decrees"].items()},
            "mfSource": self.cfg.get("mfSource", ""),
            "sources": {p["key"]: {"costs": p["costs"]["file"], "fund": p["fund"]["file"]} for p in self.cfg["periods"]},
        }
        segs = [{k: s[k] for k in ("key", "name", "group", "ref", "foldInto", "note", "notes") if k in s} for s in self.segments]
        return {
            "meta": meta, "insurers": self.insurers, "insNames": names, "segments": segs,
            "costs": costs, "fund": fund, "mz": self.load_decrees(),
            "mfWages": {str(k): v for k, v in self.cfg["mfWages"].items()},
        }


def report(data):
    for p, c in data["costs"].items():
        print(f"{p:8s} náklady celkem: {c['ALL']['total']/1e6:8.1f} mld.  rozdíl segmenty vs ř. I.: {c['ALL']['check_diff']:.0f} tis.")
    for p, f in data["fund"].items():
        a = f["ALL"]
        print(f"{p:8s} příjmy {a['income']/1e6:7.1f}  čerpání {a['spending']/1e6:7.1f}  saldo {a['saldo']/1e6:6.1f}  pojištěnci {a['insured']/1e6:.2f} mil.")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    ap.add_argument("--data", type=Path, default=None, help="složka s daty (výchozí: složka configu, nebo $UHRADOVKA_DATA)")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    a = ap.parse_args(argv)
    try:
        cfg = json.loads(a.config.read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"CHYBA: chybí konfigurace {a.config}", file=sys.stderr)
        return 2
    except json.JSONDecodeError as e:
        print(f"CHYBA: {a.config} není platný JSON: {e}", file=sys.stderr)
        return 2
    data_root = a.data or Path(os.environ.get("UHRADOVKA_DATA", a.config.parent))
    try:
        data = Builder(cfg, data_root).build()
    except BuildError as e:
        print(f"CHYBA: {e}", file=sys.stderr)
        return 1
    report(data)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text("window.DATA = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    print("zapsáno", a.out, f"(cílový rok {cfg['target']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
