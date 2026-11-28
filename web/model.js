// Výpočtový model. Všechny částky v tis. Kč (jako ve zdrojových sešitech).
// Metodika kopíruje postup MZ v důvodové zprávě k ÚV 2027:
//   náklady 2027 (segment) = základ 2026 (segment) × index segmentu z důvodové zprávy
// a rozpadá ho na jednotlivé pojišťovny.
(function () {
  const D = window.DATA;
  const SEG = D.segments.map((s) => s.key);
  const MZ = D.mz;

  const ratio = (a, b) => (b ? a / b : 1);

  // index segmentu pro daný rok vyhlášky
  function mzIndex(year, k) {
    const s = MZ[year].seg[k];
    return ratio(s[1], s[0]);
  }
  // 2027: korekce plánu 2026 na očekávanou skutečnost (OS 2026 / ZPP 2026)
  function osAdj(k) {
    const s = MZ["2027"].seg[k];
    return ratio(s[0], s[2]);
  }

  const DEFAULTS = {
    baseMode: "os", // "os" = ZPP 2026 korigovaný na očekávanou skutečnost MZ, "zpp" = čistý plán pojišťoven
    incomeAdjPct: 0, // úprava příjmů 2027 v %
    groupAdjPct: {}, // úprava růstu nákladů 2027 po skupinách, procentní body
    sensitivity: {}, // zapnuté položky citlivostní analýzy MZ
    outlookCostPct: null, // růst nákladů 2028+ (null = index segmentu z ÚV 2027)
    outlookIncomeAdjPct: 0, // odchylka růstu příjmů 2028+ od růstu objemu mezd (p. b.)
  };

  function groupOf(k) {
    return D.segments.find((s) => s.key === k).group;
  }

  function segIndex2027(k, opt) {
    const adj = (opt.groupAdjPct[groupOf(k)] || 0) / 100;
    return mzIndex("2027", k) * (1 + adj);
  }

  // Standardizovaní pojištěnci: počet pojištěnců přepočtený podle nákladovosti (věk, pohlaví,
  // chronická onemocnění). Pojistné po přerozdělení se dělí podle standardizovaných pojištěnců,
  // proto: std. pojištěnci pojišťovny = všichni pojištěnci × podíl na pojistném po přerozdělení.
  function insuredStd(fund, ins) {
    return fund.ALL.insured * ratio(fund[ins].premium, fund.ALL.premium);
  }

  const sumSeg = (o) => SEG.reduce((a, k) => a + (o[k] || 0), 0);

  function sensitivityTotal(opt) {
    return MZ["2027"].sensitivity.reduce((a, s) => a + (opt.sensitivity[s.id] ? s.value : 0), 0);
  }

  // ------------------------------------------------------------------ prognóza 2027
  function forecast(ins, opt) {
    opt = Object.assign({}, DEFAULTS, opt || {});
    const zpp = D.costs.ZPP2026[ins].seg;
    const fz = D.fund.ZPP2026;
    const base = {}, c27 = {};
    SEG.forEach((k) => {
      base[k] = zpp[k] * (opt.baseMode === "os" ? osAdj(k) : 1);
      c27[k] = base[k] * segIndex2027(k, opt);
    });
    const other26 = fz[ins].spending - fz[ins].health;
    const otherRatio = ratio(MZ["2027"].other_funds[1], MZ["2027"].other_funds[0]);
    const other27 = other26 * otherRatio;
    const incShare = ratio(fz[ins].income, fz.ALL.income);
    const income27 = MZ["2027"].income * incShare * (1 + opt.incomeAdjPct / 100);
    const health27 = sumSeg(c27);
    // citlivostní položky MZ (systémové) rozpočítané podle podílu na nákladech
    const allHealthZpp = D.costs.ZPP2026.ALL.total;
    const sens = sensitivityTotal(opt) * ratio(D.costs.ZPP2026[ins].total, allHealthZpp);
    const saldo27 = income27 - health27 - other27 + sens;

    // výhled 2028–2029 (modelový předpoklad, ne vyhláška)
    const outlook = [];
    let seg = Object.assign({}, c27), inc = income27, oth = other27;
    ["2028", "2029"].forEach((y) => {
      const segNext = {};
      SEG.forEach((k) => {
        const g = opt.outlookCostPct == null ? mzIndex("2027", k) : 1 + opt.outlookCostPct / 100;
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
      ins, base, seg: c27, health: health27, other: other27, income: income27, sens,
      saldo: saldo27, insured: fz[ins].insured, insuredStd: insuredStd(fz, ins), outlook,
    };
  }

  // ------------------------------------------------------------------ časová řada pro pojišťovnu
  function series(ins, opt) {
    const f = forecast(ins, opt);
    const pts = [
      { year: "2024", kind: "skutečnost", seg: D.costs.VZ2024[ins].seg, health: D.costs.VZ2024[ins].total, fund: D.fund.VZ2024[ins] },
      { year: "2025", kind: "skutečnost", seg: D.costs.VZ2025[ins].seg, health: D.costs.VZ2025[ins].total, fund: D.fund.VZ2025[ins] },
      { year: "2026", kind: "plán ZPP", seg: D.costs.ZPP2026[ins].seg, health: D.costs.ZPP2026[ins].total, fund: D.fund.ZPP2026[ins] },
    ].map((p) => ({
      year: p.year, kind: p.kind, seg: p.seg, health: p.health,
      income: p.fund.income, other: p.fund.spending - p.fund.health, saldo: p.fund.saldo, insured: p.fund.insured,
    }));
    pts.push({ year: "2027", kind: "prognóza ÚV 2027", seg: f.seg, health: f.health, income: f.income, other: f.other, saldo: f.saldo, insured: f.insured });
    f.outlook.forEach((o) => pts.push({ year: o.year, kind: "výhled", seg: o.seg, health: o.health, income: o.income, other: o.other, saldo: o.saldo, insured: f.insured }));
    return pts;
  }

  // ------------------------------------------------------------------ ověření (backtest)
  // 2025: skutečnost 2024 × indexy z odůvodnění ÚV 2025 -> porovnání se skutečností 2025
  function backtest2025(ins) {
    const a24 = D.costs.VZ2024[ins].seg, a25 = D.costs.VZ2025[ins].seg;
    const rows = SEG.filter((k) => a24[k] || a25[k]).map((k) => {
      const pred = a24[k] * mzIndex("2025", k);
      return { k, base: a24[k], pred, actual: a25[k], err: pred - a25[k], errPct: ratio(pred - a25[k], a25[k]) * 100 };
    });
    const pred = rows.reduce((a, r) => a + r.pred, 0), actual = D.costs.VZ2025[ins].total;
    return { rows, pred, actual, err: pred - actual, errPct: ratio(pred - actual, actual) * 100 };
  }
  // 2026: očekávaná skutečnost 2025 × indexy z DZ ÚV 2026 -> porovnání s plánem pojišťovny ZPP 2026
  // (jednodenní péče byla v roce 2025 součástí nemocnic, proto ji slučujeme do segmentu nemocnic)
  function backtest2026(ins) {
    const fold = (seg) => { const o = Object.assign({}, seg); o.nem = (o.nem || 0) + (o.jpl || 0); o.jpl = 0; return o; };
    const os = fold(D.costs.OS2025[ins].seg), plan = fold(D.costs.ZPP2026[ins].seg);
    const rows = SEG.filter((k) => os[k] || plan[k]).map((k) => {
      const pred = os[k] * mzIndex("2026", k);
      return { k, base: os[k], pred, actual: plan[k], err: pred - plan[k], errPct: ratio(pred - plan[k], plan[k]) * 100 };
    });
    const pred = rows.reduce((a, r) => a + r.pred, 0), actual = D.costs.ZPP2026[ins].total;
    return { rows, pred, actual, err: pred - actual, errPct: ratio(pred - actual, actual) * 100 };
  }
  // vlastní odhad MZ (celý systém) vs skutečnost
  function mzOwnAccuracy() {
    const pred25 = MZ["2025"].total[1], act25 = D.costs.VZ2025.ALL.total;
    return [{ label: "Náklady na zdravotní služby 2025", pred: pred25, actual: act25, errPct: ratio(pred25 - act25, act25) * 100 },
            { label: "Příjmy systému 2025", pred: MZ["2025"].income, actual: D.fund.VZ2025.ALL.income, errPct: ratio(MZ["2025"].income - D.fund.VZ2025.ALL.income, D.fund.VZ2025.ALL.income) * 100 }];
  }
  // kontrola: model s výchozím nastavením musí dát součet MZ (583,66 mld. Kč)
  function reconcile() {
    const f = forecast("ALL", DEFAULTS);
    let sum = 0;
    D.insurers.forEach((i) => (sum += forecast(i, DEFAULTS).health));
    return {
      modelAll: f.health, mz: MZ["2027"].total[1], diffPct: ratio(f.health - MZ["2027"].total[1], MZ["2027"].total[1]) * 100,
      sumInsurers: sum, incomeModel: f.income, incomeMz: MZ["2027"].income,
    };
  }

  window.MODEL = { DEFAULTS, forecast, insuredStd, series, backtest2025, backtest2026, mzOwnAccuracy, reconcile, mzIndex, osAdj, segIndex2027, SEG };
})();
