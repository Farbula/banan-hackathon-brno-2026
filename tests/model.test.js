// Kontrola čísel simulátoru: spouští se na každém pull requestu (GitHub Actions)
// i lokálně příkazem:  node --test tests/
// Když test spadne, změna rozbila výpočet nebo data, ne vzhled.
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
require("../web/data.js");
require("../web/model.js");
const M = window.MODEL;
const D = window.DATA;

const near = (actual, expected, tol, what) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} (čekáno ${expected} ± ${tol})`);

test("prognóza 2027 za celý systém sedí s důvodovou zprávou MZ (583,66 mld. Kč)", () => {
  const rc = M.reconcile();
  near(rc.modelAll / 1e6, 583.66, 0.005, "náklady 2027, mld. Kč");
  assert.ok(Math.abs(rc.diffPct) < 0.05, `rozdíl proti MZ ${rc.diffPct} %`);
});

test("součet 7 pojišťoven = celý systém", () => {
  const rc = M.reconcile();
  near(rc.sumInsurers, rc.modelAll, 1, "součet pojišťoven, tis. Kč");
});

test("příjmy 2027 celkem = predikce MZ (605 mld. Kč)", () => {
  const rc = M.reconcile();
  near(rc.incomeModel / 1e6, 605, 0.001, "příjmy 2027, mld. Kč");
  near(rc.incomeModel, rc.incomeMz, 1, "příjmy model vs MZ");
});

test("test na roce 2025: chyba za systém kolem −1,1 %", () => {
  near(M.backtest2025("ALL").errPct, -1.15, 0.05, "chyba 2025, %");
});

test("kontrola plánu 2026: chyba za systém kolem −0,3 %", () => {
  near(M.backtest2026("ALL").errPct, -0.31, 0.05, "chyba 2026, %");
});

test("vlastní odhad MZ pro rok 2025 se spletl o −2,3 %", () => {
  near(M.mzOwnAccuracy()[0].errPct, -2.32, 0.05, "chyba MZ 2025, %");
});

test("ve všech sešitech dává součet segmentů řádek „celkem“", () => {
  for (const [period, byIns] of Object.entries(D.costs)) {
    for (const [ins, c] of Object.entries(byIns)) {
      assert.ok(Math.abs(c.check_diff) < 1, `${period} ${ins}: rozdíl ${c.check_diff}`);
    }
  }
});

test("standardizovaní pojištěnci dávají v součtu všechny pojištěnce", () => {
  const sum = D.insurers.reduce((a, i) => a + M.forecast(i, M.DEFAULTS).insuredStd, 0);
  near(sum, M.forecast("ALL", M.DEFAULTS).insured, 1, "součet std. pojištěnců");
});

test("každá pojišťovna i souhrny dávají konečná čísla pro roky 2024–2029", () => {
  for (const ins of ["ALL", "SZP", ...D.insurers]) {
    const s = M.series(ins, M.DEFAULTS);
    assert.deepEqual(s.map((p) => p.year), ["2024", "2025", "2026", "2027", "2028", "2029"], ins);
    for (const p of s) {
      for (const k of ["health", "income", "other", "saldo"]) {
        assert.ok(Number.isFinite(p[k]), `${ins} ${p.year} ${k} = ${p[k]}`);
      }
    }
  }
});

test("saldo = příjmy − náklady na péči − ostatní čerpání (rok 2027, výchozí scénář)", () => {
  for (const ins of ["ALL", ...D.insurers]) {
    const f = M.forecast(ins, M.DEFAULTS);
    near(f.saldo, f.income - f.health - f.other + f.sens, 1, `${ins} saldo`);
  }
});

test("scénář s riziky saldo zhorší, s příležitostmi zlepší", () => {
  const sens = D.mz["2027"].sensitivity;
  const opt = (ids) => {
    const o = JSON.parse(JSON.stringify(M.DEFAULTS));
    ids.forEach((id) => (o.sensitivity[id] = true));
    return o;
  };
  const base = M.forecast("ALL", M.DEFAULTS).saldo;
  assert.ok(M.forecast("ALL", opt(sens.filter((s) => s.value < 0).map((s) => s.id))).saldo < base, "rizika");
  assert.ok(M.forecast("ALL", opt(sens.filter((s) => s.value > 0).map((s) => s.id))).saldo > base, "příležitosti");
});

test("pásmo neistoty salda: obsahuje saldo, je kladné a s výhledem se rozšiřuje", () => {
  for (const ins of ["ALL", "SZP", ...D.insurers]) {
    const f = M.forecast(ins, M.DEFAULTS), b = f.band;
    assert.ok(b.w > 0 && Number.isFinite(b.w), `${ins} šířka ${b.w}`);
    assert.ok(b.lo < f.saldo && f.saldo < b.hi, `${ins} saldo uvnitř pásma`);
    assert.ok(f.outlook[0].band.w > b.w && f.outlook[1].band.w > f.outlook[0].band.w, `${ins} výhled širší`);
    // chyba nákladů jednotlivé pojišťovny je aspoň chyba za celý systém
    assert.ok(b.costPct >= M.uncertainty("ALL").costPct - 1e-9, `${ins} chyba nákladů`);
  }
});

test("pásmo neistoty VoZP 2027: −0,67 mld. Kč, rozpětí asi −1,37 až +0,04", () => {
  const b = M.forecast("201", M.DEFAULTS).band;
  near(b.lo / 1e6, -1.37, 0.02, "spodní hrana, mld. Kč");
  near(b.hi / 1e6, 0.04, 0.02, "horní hrana, mld. Kč");
  near(M.uncertainty("ALL").costPct, 1.15, 0.05, "chyba nákladů za systém, %");
});

test("nezávislý odhad skutečnosti 2026: celý systém 563,2 mld. Kč, nad očekávanou skutečností MZ", () => {
  const e = M.ownEstimate("ALL");
  near(e.mzTotal / 1e6, 556.11, 0.01, "očekávaná skutečnost MZ, mld. Kč");
  near(e.total / 1e6, 563.19, 0.05, "nezávislý odhad, mld. Kč");
  assert.ok(e.total > e.mzTotal, "nezávislý odhad je nad MZ");
  near(e.biasPct, 1.15, 0.05, "přirážka za podhodnocení metody, %");
  const sum = D.insurers.reduce((a, i) => a + M.ownEstimate(i).total, 0);
  near(sum, e.total, 1, "součet pojišťoven = celý systém");
});

test("základ „nezávislý odhad“: prognóza 2027 vychází z vyššího základu a saldo je horší", () => {
  const own = Object.assign({}, M.DEFAULTS, { baseMode: "own" });
  const fo = M.forecast("ALL", own), fm = M.forecast("ALL", M.DEFAULTS);
  near(Object.values(fo.base).reduce((a, v) => a + v, 0), M.ownEstimate("ALL").total, 1, "základ = nezávislý odhad");
  assert.ok(fo.health > fm.health && fo.saldo < fm.saldo, "vyšší náklady, horší saldo");
  // jednodenní péče se dělí z nemocnic podle podílu každé pojišťovny a roste jiným indexem,
  // proto součet pojišťoven sedí s celým systémem jen na stovky tisíc Kč (tolerance 1 mil. Kč)
  near(D.insurers.reduce((a, i) => a + M.forecast(i, own).health, 0), fo.health, 1000, "součet pojišťoven, tis. Kč");
});
