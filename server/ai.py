"""Volání Claude API.

Pravidlo: AI nikdy nepočítá čísla. Jen
  1) převede otázku na parametry scénáře (JSON), který spočítá ověřený model v prohlížeči,
  2) slovy popíše čísla, která model spočítal,
  3) vytěží tabulky z PDF důvodové zprávy (každé číslo se stránkou a citací),
  4) vysvětlí a zdůvodní, co ukazuje vybraná část stránky (z textu stránky a metodiky),
  5) v AI panelu odpoví a vrátí akce na stránce (záložka, pojišťovna, segment, scénář), které stránka ověří.
"""
import base64
import json
from pathlib import Path

import anthropic

ROOT = Path(__file__).resolve().parent.parent


def _target():
    """Cílový rok vyhlášky z data/config.json (prompty a popisy se skládají z něj)."""
    try:
        return int(json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))["target"])
    except (OSError, ValueError, KeyError):
        return 2027


T = _target()
Y = {d: T + d for d in (-3, -2, -1, 0, 1, 2)}

MODEL = "claude-opus-5-5"
# při bezpečnostním odmítnutí API samo zopakuje dotaz na záložním modelu
FALLBACK = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}

_client = None


def client():
    global _client
    if _client is None:
        _client = anthropic.Anthropic()  # ANTHROPIC_API_KEY z prostředí
    return _client


class AIError(Exception):
    pass


def _call(system, content, schema, effort="low", max_tokens=16000):
    try:
        resp = client().beta.messages.create(
            model=MODEL,
            max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": content}],
            output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
            **FALLBACK,
        )
    except anthropic.AuthenticationError:
        raise AIError("Chybí nebo je neplatný API klíč (ANTHROPIC_API_KEY).")
    except anthropic.RateLimitError:
        raise AIError("Překročen limit požadavků na API, zkuste to za chvíli.")
    except anthropic.BadRequestError as e:
        raise AIError(f"API odmítlo požadavek: {e.message}")
    except anthropic.APIStatusError as e:
        raise AIError(f"Chyba API ({e.status_code}): {e.message}")
    except anthropic.APIConnectionError:
        raise AIError("Nepodařilo se spojit s API (internet?).")
    except TypeError as e:
        # SDK bez nalezených přihlašovacích údajů hlásí TypeError ještě před odesláním
        if "authentication" in str(e):
            raise AIError("Chybí API klíč. Spusťte server s proměnnou ANTHROPIC_API_KEY.")
        raise
    if resp.stop_reason == "refusal":
        raise AIError("Model požadavek odmítl.")
    if resp.stop_reason == "max_tokens":
        raise AIError("Odpověď byla příliš dlouhá a byla useknuta.")
    text = next((b.text for b in resp.content if b.type == "text"), None)
    if text is None:
        raise AIError("Model nevrátil text.")
    return json.loads(text)


# ------------------------------------------------------------------ 1) otázka -> scénář
def scenario(question, groups, sensitivity, insurers, current_ins):
    schema = {
        "type": "object",
        "properties": {
            "ins": {"type": "string", "enum": insurers, "description": "kód pojišťovny"},
            "baseMode": {"type": "string", "enum": ["os", "zpp", "own"]},
            "incomeAdjPct": {"type": "number", "description": f"úprava příjmů {T} v %"},
            "groupAdj": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "group": {"type": "string", "enum": groups},
                        "pp": {"type": "number", "description": f"změna růstu nákladů {T} v procentních bodech"},
                    },
                    "required": ["group", "pp"],
                    "additionalProperties": False,
                },
            },
            "sensitivity": {"type": "array", "items": {"type": "string", "enum": [s["id"] for s in sensitivity]}},
            "outlookIncomeAdjPct": {"type": "number", "description": f"odchylka růstu příjmů {T + 1}+ od růstu mezd v p. b."},
            "kind": {"type": "string", "enum": ["scenario", "explain"],
                     "description": "scenario = otázka typu 'co když'; explain = žádost o vysvětlení nebo zdůvodnění (proč, jak, odkud, co znamená)"},
            "interpretation": {"type": "string", "description": "jednou větou česky, jak jsi otázku pochopil"},
            "unsupported": {"type": "string", "description": "co z otázky simulátor neumí, jinak prázdný řetězec"},
        },
        "required": ["kind", "ins", "baseMode", "incomeAdjPct", "groupAdj", "sensitivity", "outlookIncomeAdjPct", "interpretation", "unsupported"],
        "additionalProperties": False,
    }
    sens_list = "\n".join(f"- {s['id']}: {s['label']} ({s['value']/1e6:+.1f} mld. Kč na saldo systému)" for s in sensitivity)
    system = f"""Jsi analytik zdravotní pojišťovny. Převádíš otázky na parametry simulátoru dopadů úhradové vyhlášky {T}.
Nic nepočítej, jen nastav parametry.
Pokud uživatel nechce nový scénář, ale vysvětlení nebo zdůvodnění (proč vychází nějaké číslo, jak se počítá,
odkud jsou data, co znamená pojem), nastav kind "explain" a ostatní parametry nech výchozí. Výchozí hodnoty jsou nulové / prázdné a baseMode "os".

Pojišťovny (kód): 111 VZP, 201 VoZP, 205 ČPZP, 207 OZP, 209 ZPŠ, 211 ZPMV, 213 RBP, SZP = všechny zaměstnanecké, ALL = celý systém.
Když otázka pojišťovnu nezmiňuje, použij aktuálně vybranou: {current_ins}.

Skupiny péče pro groupAdj (o kolik procentních bodů se má změnit růst nákladů skupiny proti vyhlášce):
{", ".join(groups)}
Příklad: "nemocnice dostanou o 1 % víc" -> groupAdj [{{"group": "Nemocnice", "pp": 1}}].

Rizika z citlivostní analýzy MZ, která lze zapnout (sensitivity):
{sens_list}

incomeAdjPct: "příjmy budou o 2 % nižší" -> -2. outlookIncomeAdjPct se týká jen let {T + 1}–{T + 2}.
baseMode "zpp" jen pokud uživatel chce vycházet čistě z plánů pojišťoven bez korekce MZ.
baseMode "own" pokud chce vycházet z nezávislého odhadu skutečnosti předchozího roku (skutečnost předloni × vyhláška),
např. "co když budou náklady letos vyšší, než čeká ministerstvo" nebo "podle vašeho odhadu".
Co simulátor neumí (např. jednotlivé nemocnice, změna hodnoty bodu konkrétní odbornosti), napiš do unsupported."""
    return _call(system, question, schema, effort="low")


# ------------------------------------------------------------------ 2) čísla -> odpověď
def explain(question, scenario_obj, results):
    schema = {
        "type": "object",
        "properties": {
            "answer": {"type": "string", "description": "odpověď česky, 3–6 vět, jen s čísly ze vstupu"},
            "highlights": {"type": "array", "items": {"type": "string"}, "description": "2–4 krátké body pro vedení"},
        },
        "required": ["answer", "highlights"],
        "additionalProperties": False,
    }
    system = f"""Jsi analytik zdravotní pojišťovny a vysvětluješ výsledek simulace vedení.
Používej VÝHRADNĚ čísla z dodaných výsledků, nic nedopočítávej a nevymýšlej. Částky uváděj v mld. Kč s jedním až dvěma desetinnými místy.
Řekni, jak se změnilo saldo proti výchozí prognóze a co je hlavní příčinou. Pokud scénář obsahuje 'unsupported', zmiň to.
Roky {T + 1}–{T + 2} označ jako výhled (model), ne vyhlášku."""
    content = json.dumps({"otazka": question, "scenar": scenario_obj, "vysledky": results}, ensure_ascii=False)
    return _call(system, content, schema, effort="low")


# ------------------------------------------------------------------ 4) vysvětlení a zdůvodnění části stránky
def why(question, section_name, context, methodology):
    schema = {
        "type": "object",
        "properties": {
            "answer": {"type": "string", "description": "odpověď česky, 3–8 vět, jen s čísly ze vstupu"},
            "reasons": {"type": "array", "items": {"type": "string"}, "description": "2–5 bodů: proč to tak vychází (příčina, krok výpočtu)"},
            "sources": {"type": "array", "items": {"type": "string"}, "description": f"zdroje a kroky metodiky, o které se odpověď opírá (např. 'DZ ÚV {T}, str. 8')"},
            "not_in_data": {"type": "string", "description": "co z otázky nelze z podkladů zodpovědět, jinak prázdný řetězec"},
        },
        "required": ["answer", "reasons", "sources", "not_in_data"],
        "additionalProperties": False,
    }
    system = f"""Jsi analytik zdravotní pojišťovny a vysvětluješ uživateli simulátor dopadů úhradové vyhlášky.
Dostaneš text části stránky, na kterou se ptá (tabulky po řádcích, sloupce oddělené „|“), a metodiku výpočtu.
Pravidla:
- Odpovídej česky, věcně, pro člověka bez znalosti modelu.
- Používej VÝHRADNĚ čísla, která jsou ve vstupu. Nic nedopočítávej, neodhaduj a nevymýšlej.
  Smíš čísla porovnat slovy (vyšší, nižší, největší), ale nové číslo nevytvářej.
- Zdůvodni PROČ: který krok metodiky nebo který vstup (index segmentu, výchozí plán, příjmy, přerozdělení,
  citlivostní analýza…) to číslo způsobuje, a uveď zdroj podle metodiky.
- Rozlišuj vyhlášku (rok {T}) od modelového výhledu ({T + 1}–{T + 2}) a skutečnost ({T - 3}–{T - 2}) od plánu ({T - 1}).
- Když odpověď v podkladech není, řekni to do not_in_data a nehádej."""
    content = json.dumps({"otazka": question, "cast_stranky": section_name, "obsah_casti": context, "metodika": methodology},
                         ensure_ascii=False)
    return _call(system, content, schema, effort="medium")


# ------------------------------------------------------------------ 5) panel: otázka -> odpověď + akce na stránce
def ask(question, history, context, page_text, methodology, enums):
    """Jedna otázka z AI panelu. Vrací odpověď a akce z pevného seznamu (záložka, pojišťovna,
    segment, scénář, export PDF). Stránka akce ověří a provede, čísla spočítá model v prohlížeči."""
    tabs = [t["id"] for t in enums.get("tabs", [])]
    insurers = [i["id"] for i in enums.get("insurers", [])]
    segments = [x["id"] for x in enums.get("segments", [])]
    groups = list(enums.get("groups", []))
    sens = enums.get("sensitivity", [])
    obj = lambda props: {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}
    schema = obj({
        "kind": {"type": "string", "enum": ["explain", "scenario", "navigate", "other"],
                 "description": "explain = proč/jak/odkud; scenario = co když (nastavit scénář); navigate = ukaž/přepni; other = mimo simulátor"},
        "answer": {"type": "string", "description": "česky, 2–4 věty. U scénáře jen jednou větou, co nastavuješ (čísla doplní model)."},
        "reasons": {"type": "array", "items": {"type": "string"}, "description": "0–4 krátké body: proč to tak vychází"},
        "sources": {"type": "array", "items": {"type": "string"}, "description": "zdroje a kroky metodiky, např. 'DZ ÚV 2027, str. 8'"},
        "navigate": obj({
            "tab": {"type": "string", "enum": [""] + tabs},
            "ins": {"type": "string", "enum": [""] + insurers},
            "seg": {"type": "string", "enum": [""] + segments},
        }),
        "apply_scenario": {"type": "boolean"},
        "scenario": obj({
            "ins": {"type": "string", "enum": insurers},
            "baseMode": {"type": "string", "enum": ["os", "zpp", "own"]},
            "incomeAdjPct": {"type": "number"},
            "groupAdj": {"type": "array", "items": obj({"group": {"type": "string", "enum": groups}, "pp": {"type": "number"}})},
            "sensitivity": {"type": "array", "items": {"type": "string", "enum": [x["id"] for x in sens]}},
            "outlookIncomeAdjPct": {"type": "number"},
        }),
        "export_pdf": {"type": "boolean"},
        "unsupported": {"type": "string", "description": "co z otázky neumíš, jinak prázdný řetězec"},
    })
    tab_list = ", ".join(f"{t['id']} ({t['name']})" for t in enums.get("tabs", []))
    ins_list = ", ".join(f"{i['id']} {i['name']}" for i in enums.get("insurers", []))
    sens_list = "\n".join(f"- {x['id']}: {x['label']} ({x['value_mld']:+.1f} mld. Kč pro saldo systému)" for x in sens)
    system = f"""Jsi AI asistent v simulátoru dopadů úhradové vyhlášky {Y[0]} (zdravotní pojišťovny, ČR). Odpovídáš česky, stručně a věcně.
Uživatel vidí stránku vedle tebe; dostaneš text záložky, na kterou se dívá, metodiku, aktuální pojišťovnu a scénář a poslední výměny konverzace.

Pravidla:
- NIKDY nic nepočítej a nevymýšlej čísla. Používej jen čísla z textu stránky a metodiky. Nová čísla scénáře spočítá model.
- kind "explain": vysvětli z textu stránky a metodiky, uveď zdroje. Když to v podkladech není, řekni to.
- kind "scenario": nastav apply_scenario true a scenario (úplné hodnoty). Navazující otázka („a pro ZPMV?", „a k tomu příjmy −1 %“)
  vychází z aktuálního scénáře v kontextu, jen změň, co uživatel chce. groupAdj = změna růstu skupiny v procentních bodech.
  incomeAdjPct = úprava příjmů {Y[0]} v %. baseMode: os = podle MZ (výchozí), zpp = plán pojišťoven, own = nezávislý odhad skutečnosti {Y[-1]}.
- kind "navigate": když chce něco ukázat nebo přepnout (záložka, pojišťovna, segment v Strukturách péče). answer = co ukazuješ.
- export_pdf jen na výslovnou žádost o PDF/tisk. Mimo simulátor: kind "other" a zdvořile odmítni.
- Když akci nepotřebuješ, nech navigate prázdné ("") a apply_scenario false; scenario pak vyplň aktuálním scénářem.

Záložky: {tab_list}
Pojišťovny: {ins_list}
Skupiny péče: {", ".join(groups)}
Rizika a příležitosti MZ (sensitivity):
{sens_list}"""
    content = json.dumps({"otazka": question, "historie": history[-4:], "kontext": context,
                          "text_zalozky": page_text, "metodika": methodology}, ensure_ascii=False)
    return _call(system, content, schema, effort="low")


# ------------------------------------------------------------------ 3) PDF -> tabulka parametrů
EXTRACT_KEYS = {
    "celkem": "I. Náklady na zdravotní služby celkem",
    "stoma": "stomatologie / stomatologické služby (1.1)",
    "pl": "praktičtí lékaři / praktické lékařství (1.2)",
    "gyn": "gynekologie (1.3)",
    "fyzio": "fyzioterapie (1.4)",
    "komplement_celkem": "laboratoře a radiodiagnostika celkem (1.5)",
    "lab": "z toho laboratoře (1.5.1)",
    "rdg_only": "radiodiagnostika (1.5.2)",
    "domaci": "domácí péče (1.6)",
    "amb_spec_celkem": "ambulantní specializovaná péče VČETNĚ centrových léků (1.7)",
    "as": "ambulantní specialisté BEZ centrových léků (1.7.0)",
    "as_cl": "centrové léky v ambulanci (1.7.1)",
    "dial": "hemodialýza (1.8)",
    "soc": "pobytová zařízení / sociální služby (1.9)",
    "nemocnice_celkem": "poskytovatelé akutní lůžkové péče celkem (2.1)",
    "nem": "akutní lůžková péče BEZ centrových léků (2.1.1-3)",
    "nem_cl": "centrové léky v nemocnicích (2.1.4)",
    "nasl": "následná a dlouhodobá lůžková péče (2.2)",
    "lazne": "lázně (3)",
    "jpl": "jednodenní péče",
    "doprava": "dopravní služba",
    "zzs": "zdravotnická záchranná služba",
    "leky": "léky na recept",
    "zp": "zdravotnické prostředky na poukaz",
    "zahr": "léčení v zahraničí",
    "vratky": "vratky",
    "ockovani": "očkovací látky",
    "ostatni": "ostatní náklady",
    "jine": "jiný řádek (ambulantní/lůžková péče celkem, fondy, celkové náklady systému...)",
}


def extract(pdf_bytes, filename):
    schema = {
        "type": "object",
        "properties": {
            "year": {"type": "integer", "description": "rok, na který vyhláška platí"},
            "base_label": {"type": "string", "description": f"popis výchozího sloupce, např. 'očekávaná skutečnost {T - 1}'"},
            "table_page": {"type": "integer"},
            "income_total_mld": {"type": "number", "description": "očekávané příjmy systému v mld. Kč"},
            "rows": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "key": {"type": "string", "enum": list(EXTRACT_KEYS)},
                        "label": {"type": "string", "description": "název řádku přesně jako v dokumentu"},
                        "base": {"type": "number", "description": "výchozí rok, tis. Kč"},
                        "forecast": {"type": "number", "description": "rok vyhlášky, tis. Kč"},
                    },
                    "required": ["key", "label", "base", "forecast"],
                    "additionalProperties": False,
                },
            },
            "sensitivity": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "label": {"type": "string"},
                        "value_mld": {"type": "number", "description": "+ zlepšení salda, - zhoršení, mld. Kč"},
                        "page": {"type": "integer"},
                    },
                    "required": ["label", "value_mld", "page"],
                    "additionalProperties": False,
                },
            },
            "key_changes": {"type": "array", "items": {"type": "string"}, "description": "3–6 hlavních změn proti minulému roku podle textu dokumentu"},
        },
        "required": ["year", "base_label", "table_page", "income_total_mld", "rows", "sensitivity", "key_changes"],
        "additionalProperties": False,
    }
    keys = "\n".join(f"- {k}: {v}" for k, v in EXTRACT_KEYS.items())
    system = f"""Vytěž z důvodové zprávy k úhradové vyhlášce tabulku růstu nákladů po segmentech zdravotní péče.
Každý řádek tabulky zařaď do jednoho klíče:
{keys}
Pravidla:
- Čísla opiš přesně, v tis. Kč, bez zaokrouhlení (mezery v číslech jsou oddělovače tisíců).
- base = sloupec výchozího roku (u tabulky se sloupci ZPP / očekávaná skutečnost / odhad použij očekávanou skutečnost), forecast = odhad pro rok vyhlášky.
- Řádek, který v dokumentu není, vynech. Nic nedopočítávej.
- sensitivity vyplň jen pokud dokument obsahuje citlivostní analýzu, jinak prázdné pole."""
    content = [
        {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": base64.b64encode(pdf_bytes).decode()}},
        {"type": "text", "text": f"Soubor: {filename}. Vytěž tabulku podle pokynů."},
    ]
    return _call(system, content, schema, effort="high")


# ------------------------------------------------------------------ porovnání s ručně ověřenými hodnotami
def derive_segments(rows):
    """Převede řádky z dokumentu na segmenty simulátoru (stejné definice jako build_data.py)."""
    r = {}
    for row in rows:
        r.setdefault(row["key"], (row["base"], row["forecast"]))
    seg = {k: v for k, v in r.items() if k not in ("komplement_celkem", "rdg_only", "amb_spec_celkem", "nemocnice_celkem", "celkem", "jine")}
    if "komplement_celkem" in r and "lab" in r:
        seg["rdg"] = (r["komplement_celkem"][0] - r["lab"][0], r["komplement_celkem"][1] - r["lab"][1])
    elif "rdg_only" in r:
        seg["rdg"] = r["rdg_only"]
    if "as" not in seg and "amb_spec_celkem" in r and "as_cl" in r:
        seg["as"] = (r["amb_spec_celkem"][0] - r["as_cl"][0], r["amb_spec_celkem"][1] - r["as_cl"][1])
    if "nem" not in seg and "nemocnice_celkem" in r and "nem_cl" in r:
        seg["nem"] = (r["nemocnice_celkem"][0] - r["nem_cl"][0], r["nemocnice_celkem"][1] - r["nem_cl"][1])
    return seg, r.get("celkem")


def compare(extracted, truth):
    """truth = DATA.mz[rok] z web/data.js; vrací tabulku shod."""
    seg, total = derive_segments(extracted["rows"])
    out, ok, n = [], 0, 0
    for k, t in truth["seg"].items():
        if not t[0] and not t[1]:
            continue
        got = seg.get(k)
        for i, col in enumerate(("base", "forecast")):
            n += 1
            match = got is not None and abs(got[i] - t[i]) < 1
            ok += match
            out.append({"key": k, "col": col, "truth": t[i], "ai": None if got is None else got[i], "match": match})
    if total:
        for i, col in enumerate(("base", "forecast")):
            n += 1
            match = abs(total[i] - truth["total"][i]) < 1
            ok += match
            out.append({"key": "celkem", "col": col, "truth": truth["total"][i], "ai": total[i], "match": match})
    return {"rows": out, "matched": ok, "total": n, "segments": {k: list(v) for k, v in seg.items()}}


def load_truth():
    p = Path(__file__).resolve().parent.parent / "web" / "data.js"
    txt = p.read_text(encoding="utf-8")
    return json.loads(txt[txt.index("{"): txt.rindex("}") + 1])["mz"]


# ------------------------------------------------------------------ výroční zpráva pojišťovny (PDF) -> náklady
def extract_insurer(pdf_bytes, filename):
    """Tabulka „Náklady na zdravotní služby“ z výroční zprávy jedné zdravotní pojišťovny (skutečnost roku zprávy).
    Kódy řádků se pak převedou na segmenty v server/upload.py (stejně jako u sešitů) a zkontrolují proti součtu."""
    schema = {
        "type": "object",
        "properties": {
            "insurer": {"type": "string", "description": "kód pojišťovny, např. 111, 201, 205, 207, 209, 211, 213"},
            "insurer_name": {"type": "string"},
            "year": {"type": "integer", "description": "rok, za který je zpráva (skutečnost)"},
            "table_page": {"type": "integer"},
            "rows": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string", "description": "číslo řádku přesně jako v tabulce, např. 1.1, 1.7.1, 2.1.4, 3, I."},
                        "label": {"type": "string"},
                        "value": {"type": "number", "description": "skutečnost roku zprávy, tis. Kč"},
                    },
                    "required": ["code", "label", "value"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["insurer", "insurer_name", "year", "table_page", "rows"],
        "additionalProperties": False,
    }
    system = """Vytěž z výroční zprávy zdravotní pojišťovny tabulku nákladů na zdravotní služby (hrazené ze základního fondu)
po druzích péče – tabulka s očíslovanými řádky 1, 1.1, 1.2 … 2.1.4 … a řádkem celkových nákladů na zdravotní služby.
Pravidla:
- Opiš všechny číslované řádky včetně podřádků, čísla řádků přesně jako v tabulce.
- Řádek celkových nákladů na zdravotní služby označ kódem „I.“.
- value = skutečnost roku, za který je zpráva, v tis. Kč, bez zaokrouhlení. Je-li tabulka v mil. Kč nebo Kč, převeď na tis. Kč.
- Nic nedopočítávej, řádek, který v tabulce není, vynech."""
    content = [
        {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": base64.b64encode(pdf_bytes).decode()}},
        {"type": "text", "text": f"Soubor: {filename}. Vytěž tabulku podle pokynů."},
    ]
    return _call(system, content, schema, effort="high")
