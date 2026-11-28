// Výpočtový model. Všechny částky v tis. Kč (jako ve zdrojových sešitech).
// Metodika kopíruje postup MZ v důvodové zprávě k úhradové vyhlášce na cílový rok T:
//   náklady T (segment) = základ T−1 (segment) × index segmentu z důvodové zprávy
// a rozpadá ho na jednotlivé pojišťovny. Cílový rok a období bere z DATA.meta (tools/build_data.py).
(function () {
  const D = window.DATA;
  const SEG = D.segments.map((s) => s.key);
  const MZ = D.mz;

  // ------------------------------------------------------------------ roky a období
  const T = (D.meta && D.meta.target) || Math.max(...Object.keys(MZ).map(Number));
  const ty = (d) => String(T + d); // rok relativně k cílovému, jako text ("2027")
  const PREFIX = { actual: "VZ", expected: "OS", plan: "ZPP", half: "H1" };
  const PERIODS = (D.meta && D.meta.periods) || Object.keys(D.costs).map((key) => {
    const m = key.match(/^([A-Z]+?\d?)(\d{4})$/);
    const kind = Object.keys(PREFIX).find((k) => PREFIX[k] === m[1]);
    return { key, year: +m[2], kind, label: { actual: "skutečnost", expected: "očekávaná skutečnost", plan: "plán ZPP", half: "1. pololetí" }[kind] };
  });
  // klíč období podle druhu a roku, např. per("plan", 2026) -> "ZPP2026"
  function per(kind, year) {
    const p = PERIODS.find((x) => x.kind === kind && x.year === +year);
    return p ? p.key : null;
  }
  const K = {
    a3: per("actual", T - 3), a2: per("actual", T - 2), exp2: per("expected", T - 2),
    plan1: per("plan", T - 1), half1: per("half", T - 1),
  };
  ["a3", "a2", "exp2", "plan1"].forEach((k) => { if (!K[k]) throw new Error(`model.js: v datech chybí období ${k} pro cílový rok ${T}`); });
  const OUTLOOK = [ty(1), ty(2)];

  const ratio = (a, b) => (b ? a / b : 1);

  // index segmentu pro daný rok vyhlášky
  function mzIndex(year, k) {
    const s = MZ[year].seg[k];
    return ratio(s[1], s[0]);
  }
  // cílový rok: korekce plánu T−1 na očekávanou skutečnost (OS T−1 / ZPP T−1)
  function osAdj(k) {
    const s = MZ[ty(0)].seg[k];
    return ratio(s[0], s[2]);
  }

  const DEFAULTS = {
    baseMode: "os", // "os" = ZPP T−1 korigovaný na očekávanou skutečnost MZ, "zpp" = čistý plán pojišťoven
    incomeAdjPct: 0, // úprava příjmů T v %
    groupAdjPct: {}, // úprava růstu nákladů T po skupinách, procentní body
    sensitivity: {}, // zapnuté položky citlivostní analýzy MZ
    outlookCostPct: null, // růst nákladů T+1 a dál (null = index segmentu z ÚV T)
    outlookIncomeAdjPct: 0, // odchylka růstu příjmů T+1 a dál od růstu objemu mezd (p. b.)
  };

  function groupOf(k) {
    return D.segments.find((s) => s.key === k).group;
  }

  // index segmentu cílového roku včetně úpravy ze scénáře
  function segIndexT(k, opt) {
    const adj = (opt.groupAdjPct[groupOf(k)] || 0) / 100;
    return mzIndex(ty(0), k) * (1 + adj);
  }

  // Standardizovaní pojištěnci: počet pojištěnců přepočtený podle nákladovosti (věk, pohlaví,
  // chronická onemocnění). Pojistné po přerozdělení se dělí podle standardizovaných pojištěnců,
  // proto: std. pojištěnci pojišťovny = všichni pojištěnci × podíl na pojistném po přerozdělení.
  function insuredStd(fund, ins) {
    return fund.ALL.insured * ratio(fund[ins].premium, fund.ALL.premium);
  }

  const sumSeg = (o) => SEG.reduce((a, k) => a + (o[k] || 0), 0);

  function sensitivityTotal(opt) {
    return (MZ[ty(0)].sensitivity || []).reduce((a, s) => a + (opt.sensitivity[s.id] ? s.value : 0), 0);
  }

  // ------------------------------------------------------------------ prognóza cílového roku
  function forecast(ins, opt) {
    opt = Object.assign({}, DEFAULTS, opt || {});
    const zpp = D.costs[K.plan1][ins].seg;
    const fz = D.fund[K.plan1];
    const mzT = MZ[ty(0)];
    const base = {}, cT = {};
    SEG.forEach((k) => {
      base[k] = zpp[k] * (opt.baseMode === "os" ? osAdj(k) : 1);
      cT[k] = base[k] * segIndexT(k, opt);
    });
    const otherPrev = fz[ins].spending - fz[ins].health;
    const otherRatio = mzT.other_funds ? ratio(mzT.other_funds[1], mzT.other_funds[0]) : 1;
    const otherT = otherPrev * otherRatio;
    const incShare = ratio(fz[ins].income, fz.ALL.income);
    const incomeT = mzT.income * incShare * (1 + opt.incomeAdjPct / 100);
    const healthT = sumSeg(cT);
    // citlivostní položky MZ (systémové) rozpočítané podle podílu na nákladech
    const allHealthZpp = D.costs[K.plan1].ALL.total;
    const sens = sensitivityTotal(opt) * ratio(D.costs[K.plan1][ins].total, allHealthZpp);
    const saldoT = incomeT - healthT - otherT + sens;

    // výhled T+1 a T+2 (modelový předpoklad, ne vyhláška)
    const outlook = [];
    let seg = Object.assign({}, cT), inc = incomeT, oth = otherT;
    OUTLOOK.forEach((y) => {
      const segNext = {};
      SEG.forEach((k) => {
        const g = opt.outlookCostPct == null ? mzIndex(ty(0), k) : 1 + opt.outlookCostPct / 100;
        segNext[k] = seg[k] * g;
      });
      const w = 1 + (D.mfWages[y] + opt.outlookIncomeAdjPct) / 100;
      inc *= w;
      oth *= w;
      seg = segNext;
      const h = sumSeg(seg);
      outlook.push({ year: y, seg: Object.assign({}, seg), health: h, income: inc, other: oth, saldo: inc - h - oth, wages: D.mfWages[y] });
    });

    return {
      ins, base, seg: cT, health: healthT, other: otherT, income: incomeT, sens,
      saldo: saldoT, insured: fz[ins].insured, insuredStd: insuredStd(fz, ins), outlook,
    };
  }

  // ------------------------------------------------------------------ časová řada pro pojišťovnu
  function series(ins, opt) {
    const f = forecast(ins, opt);
    const pts = [
      { year: ty(-3), kind: "skutečnost", key: K.a3 },
      { year: ty(-2), kind: "skutečnost", key: K.a2 },
      { year: ty(-1), kind: "plán ZPP", key: K.plan1 },
    ].map((p) => {
      const c = D.costs[p.key][ins], fu = D.fund[p.key][ins];
      return { year: p.year, kind: p.kind, seg: c.seg, health: c.total, income: fu.income, other: fu.spending - fu.health, saldo: fu.saldo, insured: fu.insured };
    });
    pts.push({ year: ty(0), kind: `prognóza ÚV ${T}`, seg: f.seg, health: f.health, income: f.income, other: f.other, saldo: f.saldo, insured: f.insured });
    f.outlook.forEach((o) => pts.push({ year: o.year, kind: "výhled", seg: o.seg, health: o.health, income: o.income, other: o.other, saldo: o.saldo, insured: f.insured }));
    return pts;
  }

  // ------------------------------------------------------------------ ověření (backtest)
  // segmenty, které v základním roce ještě neexistovaly (foldInto), přičteme k nadřazenému segmentu
  const FOLD = D.segments.filter((s) => s.foldInto).map((s) => [s.key, s.foldInto]);
  const fold = (seg) => { const o = Object.assign({}, seg); FOLD.forEach(([k, into]) => { o[into] = (o[into] || 0) + (o[k] || 0); o[k] = 0; }); return o; };

  // Test vyhlášky na roce `year`:
  //  - je-li známa skutečnost roku (VZ): skutečnost year−1 × indexy ÚV year -> porovnání se skutečností year
  //  - jinak plán (ZPP): očekávaná skutečnost year−1 × indexy ÚV year -> porovnání s plánem pojišťovny
  function backtest(year, ins) {
    year = +year;
    if (!MZ[String(year)]) return null;
    let baseKey, actKey, mode;
    if (per("actual", year) && per("actual", year - 1)) { baseKey = per("actual", year - 1); actKey = per("actual", year); mode = "actual"; }
    else if (per("plan", year) && per("expected", year - 1)) { baseKey = per("expected", year - 1); actKey = per("plan", year); mode = "plan"; }
    else return null;
    const doFold = mode === "plan";
    const b = doFold ? fold(D.costs[baseKey][ins].seg) : D.costs[baseKey][ins].seg;
    const a = doFold ? fold(D.costs[actKey][ins].seg) : D.costs[actKey][ins].seg;
    const rows = SEG.filter((k) => b[k] || a[k]).map((k) => {
      const pred = b[k] * mzIndex(String(year), k);
      return { k, base: b[k], pred, actual: a[k], err: pred - a[k], errPct: ratio(pred - a[k], a[k]) * 100 };
    });
    const pred = rows.reduce((s, r) => s + r.pred, 0), actual = D.costs[actKey][ins].total;
    return { year, mode, baseKey, actKey, rows, pred, actual, err: pred - actual, errPct: ratio(pred - actual, actual) * 100 };
  }
  // vlastní odhad MZ (celý systém) vs skutečnost pro poslední rok se skutečností
  function mzOwnAccuracy() {
    const y = ty(-2), m = MZ[y], c = D.costs[K.a2].ALL, f = D.fund[K.a2].ALL;
    if (!m) return [];
    return [{ label: `Náklady na zdravotní služby ${y}`, pred: m.total[1], actual: c.total, errPct: ratio(m.total[1] - c.total, c.total) * 100 },
            { label: `Příjmy systému ${y}`, pred: m.income, actual: f.income, errPct: ratio(m.income - f.income, f.income) * 100 }];
  }
  // kontrola: model s výchozím nastavením musí dát součet MZ za cílový rok
  function reconcile() {
    const f = forecast("ALL", DEFAULTS), mzT = MZ[ty(0)];
    let sum = 0;
    D.insurers.forEach((i) => (sum += forecast(i, DEFAULTS).health));
    return {
      modelAll: f.health, mz: mzT.total[1], diffPct: ratio(f.health - mzT.total[1], mzT.total[1]) * 100,
      sumInsurers: sum, incomeModel: f.income, incomeMz: mzT.income,
    };
  }

  window.MODEL = {
    T, ty, K, per, PERIODS, OUTLOOK, DEFAULTS, forecast, insuredStd, series, backtest,
    backtestActual: (ins) => backtest(T - 2, ins), backtestPlan: (ins) => backtest(T - 1, ins),
    mzOwnAccuracy, reconcile, mzIndex, osAdj, segIndexT, SEG,
    // starší názvy (kód a testy z doby ÚV 2027)
    backtest2025: (ins) => backtest(T - 2, ins), backtest2026: (ins) => backtest(T - 1, ins), segIndex2027: segIndexT,
  };
})();
