// Hospodaření nemocnice 2025 → 2027 jako „linka“: kolik práce udělá, za kolik ji pojišťovny zaplatí
// a kolik stojí lidé, materiál a provoz. Čistý výpočet bez stránky (testy: tests/hospital.test.js).
// Částky v tis. Kč jako ve web/hospitals.js. Úhrady pojišťoven 2027 počítá app.js (hospForecast)
// podle indexů úhradové vyhlášky; tady se k nim přidají náklady a ostatní výnosy.
(function () {
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const pick = (h, re) => sum(h.costs.filter((c) => re.test(c.label)).map((c) => c.value));

  // náklady 2025 rozdělené do skupin, se kterými hýbou posuvníky
  function base(h, all) {
    if (h.key === "NOC" && all) {
      // NOC nemá vlastní účetnictví: součet členů
      const m = ["MOU", "FNBRNO", "FNUSA"].map((k) => base(all[k]));
      const out = {};
      Object.keys(m[0]).forEach((k) => (out[k] = typeof m[0][k] === "number" && k !== "year" ? sum(m.map((x) => x[k])) : m[0][k]));
      out.splitKnown = m.every((x) => x.splitKnown);
      return out;
    }
    const personnel = pick(h, /^Osobní náklady/);
    const energy = pick(h, /^Energie/);
    const centre = h.centreDrugs || 0;
    // léky a zdravotnický materiál; centrové léky jsou zvlášť (rostou s úhradou centrových léků)
    let material = pick(h, /SZM|Léky|materiál|Spotřeba materiálu|DHM|Drobný dlouhodobý/);
    if (centre && /Léky/.test(h.costs.map((c) => c.label).join("|"))) material -= centre;
    const other = h.costTotal - personnel - centre - material - energy;
    return {
      year: h.year, personnel, centre, material, energy, other,
      zp: h.zp, otherRev: h.revenueTotal - h.zp, costTotal: h.costTotal, revenueTotal: h.revenueTotal,
      // FN Brno má léky, materiál a energie v jednom řádku
      splitKnown: energy > 0,
    };
  }

  // výchozí posuvníky: náklady i ostatní výnosy rostou stejně jako úhrady podle vyhlášky („neutrální“ rok)
  function defaults(uhrRate) {
    return { wage: uhrRate, fte: 0, vol: 0, pay: 50, cap: 0, mat: uhrRate, opx: uhrRate, orev: uhrRate };
  }

  // průměrný roční růst úhrad za péči podle vyhlášky (bez centrových léků) mezi rokem výroční zprávy
  // a cílovým rokem. Centrové léky jsou průtokové: úhrada i náklad rostou stejně, na výsledek nemají vliv,
  // takže mzdy, materiál a provoz musí zaplatit úhrada za péči.
  function uhrRate(u, years) { return (Math.pow(u.v27.acute / u.v25.acute, 1 / years) - 1) * 100; }

  // b = base(), u = výsledek hospForecast (v25, v27 po akutní péči a centrových lécích), p = posuvníky
  //   wage %/rok: mzdy a odvody na úvazek    fte %: počet úvazků proti roku zprávy
  //   vol %: objem péče proti vyhlášce        pay %: kolik z péče navíc (nad cap) pojišťovny proplatí
  //   cap %: do kolika % péče navíc platí pojišťovna plně (podmínky pojišťovny, výchozí 0)
  //   mat %/rok: ceny léků a materiálu        opx %/rok: energie a ostatní provoz
  //   orev %/rok: ostatní výnosy (granty, lékárna, služby)
  function pnl(b, u, p, years) {
    const n = years || 2, g = (r) => Math.pow(1 + r / 100, n);
    const volF = 1 + p.vol / 100;
    // péči navíc pojišťovny proplatí jen zčásti (regulační omezení vyhlášky); méně péče = méně peněz
    const cap = Math.max(0, p.cap || 0);
    const paidVol = p.vol >= 0 ? Math.min(p.vol, cap) + Math.max(p.vol - cap, 0) * (p.pay / 100) : p.vol;
    const acute = u.v27.acute * (1 + paidVol / 100);
    const cl = u.v27.cl;
    const otherRev = b.otherRev * g(p.orev);
    const revenue = acute + cl + otherRev;
    const personnel = b.personnel * g(p.wage) * (1 + p.fte / 100);
    const centre = b.centre * (u.v25.cl ? u.v27.cl / u.v25.cl : 1);
    const material = b.material * g(p.mat) * volF;
    const opx = (b.energy + b.other) * g(p.opx);
    const costs = personnel + centre + material + opx;
    return { revenue, costs, result: revenue - costs, parts: { acute, cl, otherRev, personnel, centre, material, opx } };
  }

  // nejvyšší roční růst mezd, při kterém nemocnice ještě není ve ztrátě (ostatní posuvníky beze změny)
  function breakEvenWage(b, u, p, years) {
    const n = years || 2, r = pnl(b, u, p, n);
    const room = r.revenue - (r.costs - r.parts.personnel);
    if (room <= 0) return null;
    return (Math.pow(room / (b.personnel * (1 + p.fte / 100)), 1 / n) - 1) * 100;
  }

  window.HOSPMODEL = { base, defaults, uhrRate, pnl, breakEvenWage };
})();
