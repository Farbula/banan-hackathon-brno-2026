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
    baseMode: "os", // "os" = ZPP T−1 korigovaný na očekávanou skutečnost MZ, "zpp" = čistý plán pojišťoven,
    //               "own" = nezávislý odhad skutečnosti T−1 ze skutečnosti T−2 (ownEstimate)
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
    const fz = D.fund[K.plan1];
    const mzT = MZ[ty(0)];
    const base = baseFor(ins, opt.baseMode), cT = {};
    SEG.forEach((k) => (cT[k] = base[k] * segIndexT(k, opt)));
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

    const u = uncertainty(ins);
    const bandOf = (saldo, health, income, yearsAhead) => {
      const w = Math.sqrt((u.costPct * health) ** 2 + (u.incPct * income) ** 2) / 100 * Math.sqrt(1 + yearsAhead);
      return { lo: saldo - w, hi: saldo + w, w };
    };
    outlook.forEach((o, n) => (o.band = bandOf(o.saldo, o.health, o.income, n + 1)));

    return {
      ins, base, seg: cT, health: healthT, other: otherT, income: incomeT, sens,
      saldo: saldoT, insured: fz[ins].insured, insuredStd: insuredStd(fz, ins), outlook,
      band: Object.assign(bandOf(saldoT, healthT, incomeT, 0), u),
    };
  }

  // ------------------------------------------------------------------ pásmo neistoty salda
  // Jak moc se model v minulosti mýlil, přeneseno na saldo cílového roku:
  //  - náklady: chyba testu na roce T−2 (skutečnost), u každé pojišťovny vlastní, ale aspoň
  //    chyba za celý systém (jeden rok je jen jedno měření a malá vlastní chyba může být náhoda).
  //  - příjmy: chyba vlastního odhadu příjmů MZ pro T−2 a posun podílu pojišťovny na příjmech
  //    mezi skutečností T−3 a T−2 (model předpokládá stálý podíl).
  //  - obě složky jsou nezávislé: w = √((chyba nákladů × náklady)² + (chyba příjmů × příjmy)²).
  //  - výhled T+h: w × √(1 + h) – čím dál dopředu, tím širší pásmo.
  // Nejde o statistický interval spolehlivosti, ale o typickou chybu modelu na minulých letech.
  function uncertainty(ins) {
    const btYear = per("actual", T - 2) && per("actual", T - 3) ? T - 2 : T - 1;
    const own = (i) => { const b = backtest(btYear, i); return b ? Math.abs(b.errPct) : 0; };
    const systemPct = own("ALL");
    const costPct = Math.max(own(ins), systemPct);
    const mzInc = mzOwnAccuracy()[1];
    const mzIncPct = mzInc ? Math.abs(mzInc.errPct) : 0;
    let sharePct = 0;
    if (ins !== "ALL" && K.a3 && K.a2) {
      const share = (k) => ratio(D.fund[k][ins].income, D.fund[k].ALL.income);
      sharePct = Math.abs(ratio(share(K.a2), share(K.a3)) - 1) * 100;
    }
    const incPct = Math.sqrt(mzIncPct ** 2 + sharePct ** 2);
    return { costPct, ownCostPct: own(ins), systemCostPct: systemPct, incPct, mzIncPct, sharePct, btYear: String(btYear) };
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
    pts.push({ year: ty(0), kind: `prognóza ÚV ${T}`, seg: f.seg, health: f.health, income: f.income, other: f.other, saldo: f.saldo, insured: f.insured, band: f.band });
    f.outlook.forEach((o) => pts.push({ year: o.year, kind: "výhled", seg: o.seg, health: o.health, income: o.income, other: o.other, saldo: o.saldo, insured: f.insured, band: o.band }));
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
  // ------------------------------------------------------------------ nezávislý odhad skutečnosti T−1
  // Očekávaná skutečnost T−1 podle MZ vychází z plánů pojišťoven. Nezávislý odhad stojí na skutečnosti:
  //   skutečnost T−2 (výroční zprávy) × index segmentu z ÚV T−1 × (1 + systematická odchylka metody)
  // Odchylka = o kolik stejný postup podhodnotil celý systém v testu na roce T−2 (skutečnost T−3 × ÚV T−2).
  // Segment, který v roce T−2 ještě nebyl samostatně (foldInto, např. jednodenní péče v nemocnicích),
  // dostane podíl ze svého nadřazeného segmentu podle očekávané skutečnosti MZ.
  function mzExpected(ins) {
    const zpp = D.costs[K.plan1][ins].seg, o = {};
    SEG.forEach((k) => (o[k] = zpp[k] * osAdj(k)));
    return o;
  }
  // výchozí částky T−1 po segmentech podle zvoleného základu
  function baseFor(ins, mode) {
    if (mode === "own") { const e = ownEstimate(ins); if (e) return Object.assign({}, e.seg); }
    if (mode === "zpp") return Object.assign({}, D.costs[K.plan1][ins].seg);
    return mzExpected(ins);
  }
  function ownEstimate(ins) {
    const act = D.costs[K.a2][ins].seg, prevY = ty(-1), mzE = mzExpected(ins);
    if (!MZ[prevY]) return null;
    const bt = backtest(T - 2, "ALL");
    const biasPct = bt ? -bt.errPct : 0; // test podhodnotil o x % -> odhad zvýšíme o x %
    const seg = {};
    SEG.forEach((k) => (seg[k] = (act[k] || 0) * mzIndex(prevY, k) * (1 + biasPct / 100)));
    FOLD.forEach(([k, into]) => {
      if (act[k]) return;
      const both = seg[into], share = ratio(mzE[k], mzE[k] + mzE[into]);
      seg[k] = both * share; seg[into] = both * (1 - share);
    });
    return { seg, total: sumSeg(seg), mzSeg: mzE, mzTotal: sumSeg(mzE), biasPct, baseYear: ty(-2), indexYear: prevY };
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
    T, ty, K, per, PERIODS, OUTLOOK, DEFAULTS, forecast, insuredStd, series, backtest, uncertainty, ownEstimate, mzExpected, baseFor,
    backtestActual: (ins) => backtest(T - 2, ins), backtestPlan: (ins) => backtest(T - 1, ins),
    mzOwnAccuracy, reconcile, mzIndex, osAdj, segIndexT, SEG,
    // starší názvy (kód a testy z doby ÚV 2027)
    backtest2025: (ins) => backtest(T - 2, ins), backtest2026: (ins) => backtest(T - 1, ins), segIndex2027: segIndexT,
  };
})();
