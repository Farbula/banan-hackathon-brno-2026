// Hospodaření nemocnice (web/hospital.js): rozpad nákladů sedí s výroční zprávou
// a posuvníky se chovají tak, jak říká popis na stránce.
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
require("../web/hospitals.js");
require("../web/hospital.js");
const H = window.HOSPITALS, HM = window.HOSPMODEL;

// úhrady jako z hospForecast: akutní péče +5 %, centrové léky +8 % za dva roky
const fakeU = (h) => {
  const cl = h.centreDrugs || 0, a = h.zp - cl;
  return { v25: { acute: a, cl }, v27: { acute: a * 1.05, cl: cl * 1.08 }, t25: h.zp, t27: a * 1.05 + cl * 1.08 };
};
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} (čekáno ${b} ± ${tol})`);

for (const k of ["FNUSA", "FNBRNO", "MOU", "NOC"]) {
  const h = H[k];

  test(`${k}: skupiny nákladů dávají dohromady náklady celkem`, () => {
    const b = HM.base(h, H);
    near(b.personnel + b.centre + b.material + b.energy + b.other, b.costTotal, 1, "součet skupin, tis. Kč");
    assert.ok(b.personnel > 0 && b.material > 0, "osobní náklady i materiál musí být kladné");
    assert.ok(b.other >= 0, `ostatní náklady nesmí vyjít záporně (${b.other})`);
  });

  test(`${k}: bez změn proti roku zprávy vyjde výsledek hospodaření ze zprávy`, () => {
    const b = HM.base(h, H), u = fakeU(h);
    const same = { v25: u.v25, v27: u.v25, t25: u.t25, t27: u.t25 };
    const r = HM.pnl(b, same, { wage: 0, fte: 0, vol: 0, pay: 50, mat: 0, opx: 0, orev: 0 });
    near(r.result, b.revenueTotal - b.costTotal, 1, "výsledek, tis. Kč");
  });

  test(`${k}: vyšší mzdy výsledek zhorší, hranice ztráty sedí`, () => {
    const b = HM.base(h, H), u = fakeU(h), p = HM.defaults(HM.uhrRate(u, 2));
    const r0 = HM.pnl(b, u, p).result, r1 = HM.pnl(b, u, { ...p, wage: p.wage + 1 }).result;
    assert.ok(r1 < r0, "mzdy +1 p. b. musí výsledek zhoršit");
    const w = HM.breakEvenWage(b, u, p);
    if (w != null) near(HM.pnl(b, u, { ...p, wage: w }).result, 0, 1, "výsledek na hranici ztráty");
  });
}

test("péče navíc: když ji pojišťovny neproplatí, výsledek se zhorší; při plné úhradě a levném materiálu ne", () => {
  const h = H.FNUSA, b = HM.base(h, H), u = fakeU(h), p = HM.defaults(HM.uhrRate(u, 2));
  const r0 = HM.pnl(b, u, p).result;
  assert.ok(HM.pnl(b, u, { ...p, vol: 5, pay: 0 }).result < r0);
  assert.ok(HM.pnl(b, u, { ...p, vol: 5, pay: 100 }).result > r0);
});

test("prevádzkové údaje z výročných správ sú v dátach so stranou", () => {
  assert.equal(H.FNBRNO.ops.hospitalizace.values["2025"], 69763);
  assert.equal(H.FNBRNO.ops.uvazky.values["2025"], 6139.19);
  assert.equal(H.MOU.ops.case_mix.values["2025"], 9012.13);
  assert.equal(H.FNUSA.ops.hospitalizace.page, "75");
  assert.equal(H.NOC.ops.hospitalizace.values["2025"], 69763 + 32384 + 8482);
});

test("strop od pojišťovny: péče navíc do stropu se platí plně, nad ním jen podílem", () => {
  const h = H.MOU, b = HM.base(h, H), u = fakeU(h), p = { ...HM.defaults(HM.uhrRate(u, 2)), vol: 4, pay: 0 };
  const none = HM.pnl(b, u, { ...p, cap: 0 }), full = HM.pnl(b, u, { ...p, cap: 4 }), half = HM.pnl(b, u, { ...p, cap: 2 });
  near(full.parts.acute, u.v27.acute * 1.04, 1, "plně hrazená péče navíc");
  near(none.parts.acute, u.v27.acute, 1, "bez stropu a bez úhrady navíc");
  near(half.parts.acute, u.v27.acute * 1.02, 1, "strop 2 % z 4 %");
});
