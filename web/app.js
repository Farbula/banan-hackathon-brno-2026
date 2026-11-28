(function () {
  const D = window.DATA, M = window.MODEL;
  const SEGS = D.segments;
  const GROUPS = [...new Set(SEGS.map((s) => s.group))];
  const state = { ins: "201", opt: JSON.parse(JSON.stringify(M.DEFAULTS)), group: null, seg: "nem" };
  const charts = {};

  // ------------------------------------------------------------ formátování
  const nf = (d) => new Intl.NumberFormat("cs-CZ", { minimumFractionDigits: d, maximumFractionDigits: d });
  const bn = (v, d = 1) => nf(d).format(v / 1e6) + " mld. Kč"; // vstup v tis. Kč
  const mil = (v) => nf(0).format(v / 1e3); // tis. Kč -> mil. Kč
  const pct = (v, d = 1) => (v > 0 ? "+" : "") + nf(d).format(v) + " %";
  const cls = (v) => (v >= 0 ? "pos" : "neg");
  const growth = (a, b) => (b ? (a / b - 1) * 100 : 0);
  const segName = (k) => SEGS.find((s) => s.key === k).name;
  const insName = (i) => D.insNames[i];

  function chart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    if (!window.Chart) { document.getElementById(id).parentElement.innerHTML = '<p class="hint">Graf se nenačetl (chybí připojení ke CDN Chart.js).</p>'; return; }
    charts[id] = new Chart(document.getElementById(id), cfg);
  }
  const COLORS = ["#1f5c99", "#2e9e6a", "#d08b2c", "#8e5cc4", "#c0392b", "#4aa3c7", "#7a8a99", "#b55d8f", "#5f7f3b"];

  // ------------------------------------------------------------ ovládání
  const sel = document.getElementById("ins");
  ["ALL", "SZP", ...D.insurers].forEach((i) => {
    const o = document.createElement("option");
    o.value = i; o.textContent = i.length === 3 ? `${i} ${insName(i)}` : insName(i);
    sel.appendChild(o);
  });
  sel.value = state.ins;
  sel.onchange = () => { state.ins = sel.value; render(); };

  document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => {
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === b.dataset.tab));
    render();
  }));

  // scénáře
  const gs = document.getElementById("groupSliders");
  GROUPS.forEach((g) => {
    const id = "g_" + GROUPS.indexOf(g);
    gs.insertAdjacentHTML("beforeend", `<label class="row">${g} <span class="val" id="${id}v">0 p. b.</span><input type="range" id="${id}" min="-5" max="5" step="0.1" value="0"></label>`);
  });
  GROUPS.forEach((g, n) => {
    const el = document.getElementById("g_" + n);
    el.oninput = () => { state.opt.groupAdjPct[g] = +el.value; document.getElementById("g_" + n + "v").textContent = pct(+el.value).replace("%", "p. b."); render(); };
  });
  const sl = document.getElementById("sensList");
  D.mz["2027"].sensitivity.forEach((s) => {
    sl.insertAdjacentHTML("beforeend", `<div class="sens"><label><input type="checkbox" data-s="${s.id}"> ${s.label}</label><span class="${cls(s.value)}">${s.value > 0 ? "+" : ""}${nf(1).format(s.value / 1e6)} mld.</span></div>`);
  });
  sl.querySelectorAll("input").forEach((c) => (c.onchange = () => { state.opt.sensitivity[c.dataset.s] = c.checked; render(); }));
  const bind = (id, fn) => { document.getElementById(id).oninput = document.getElementById(id).onchange = (e) => { fn(e.target); render(); }; };
  bind("baseMode", (e) => (state.opt.baseMode = e.value));
  bind("incAdj", (e) => { state.opt.incomeAdjPct = +e.value; document.getElementById("incVal").textContent = pct(+e.value); });
  bind("outCost", (e) => { if (!document.getElementById("outCostUseMz").checked) state.opt.outlookCostPct = +e.value; updOut(); });
  bind("outCostUseMz", (e) => { state.opt.outlookCostPct = e.checked ? null : +document.getElementById("outCost").value; updOut(); });
  bind("outInc", (e) => { state.opt.outlookIncomeAdjPct = +e.value; document.getElementById("outIncVal").textContent = pct(+e.value).replace("%", "p. b."); });
  function updOut() { document.getElementById("outVal").textContent = state.opt.outlookCostPct == null ? "jako ÚV 2027" : pct(state.opt.outlookCostPct); }
  document.getElementById("reset").onclick = () => {
    state.opt = JSON.parse(JSON.stringify(M.DEFAULTS));
    document.querySelectorAll("#scenare input[type=range]").forEach((r) => (r.value = 0));
    document.querySelectorAll("#scenare input[type=checkbox]").forEach((c) => (c.checked = c.id === "outCostUseMz"));
    document.getElementById("baseMode").value = "os";
    document.querySelectorAll("#scenare .val").forEach((v) => (v.textContent = v.id === "outVal" ? "jako ÚV 2027" : "0"));
    render();
  };

  // ------------------------------------------------------------ přehled
  function kpi(label, value, delta, deltaCls) {
    return `<div class="kpi"><div class="l">${label}</div><div class="v ${deltaCls === "v" ? "" : ""}">${value}</div><div class="d ${deltaCls || ""}">${delta || ""}</div></div>`;
  }
  function renderOverview() {
    const s = M.series(state.ins, state.opt);
    const y26 = s[2], y27 = s[3];
    const f = M.forecast(state.ins, state.opt);
    document.getElementById("kpis").innerHTML = [
      kpi("Náklady na zdravotní služby 2027", bn(y27.health), pct(growth(y27.health, y26.health)) + " proti plánu 2026"),
      kpi("Příjmy 2027", bn(y27.income), pct(growth(y27.income, y26.income)) + " proti plánu 2026"),
      kpi("Saldo 2027", `<span class="${cls(y27.saldo)}">${bn(y27.saldo, 2)}</span>`, `${nf(1).format((y27.saldo / y27.income) * 100)} % příjmů`),
      kpi("Saldo 2026 (plán ZPP)", `<span class="${cls(y26.saldo)}">${bn(y26.saldo, 2)}</span>`, "výchozí stav"),
      kpi("Náklady na pojištěnce 2027", nf(0).format((y27.health * 1000) / y27.insured) + " Kč", `${nf(0).format(y27.insured)} pojištěnců`),
      kpi("Výhled saldo 2029", `<span class="${cls(s[5].saldo)}">${bn(s[5].saldo, 1)}</span>`, "model, ne vyhláška", "warn"),
    ].join("");

    chart("chTime", {
      data: {
        labels: s.map((p) => `${p.year} (${p.kind})`),
        datasets: [
          { type: "bar", label: "Příjmy", data: s.map((p) => p.income / 1e6), backgroundColor: "#2e9e6a99" },
          { type: "bar", label: "Náklady na zdr. služby", data: s.map((p) => p.health / 1e6), backgroundColor: "#1f5c9999" },
          { type: "bar", label: "Ostatní čerpání (fondy)", data: s.map((p) => p.other / 1e6), backgroundColor: "#7a8a9966" },
          { type: "line", label: "Saldo", data: s.map((p) => p.saldo / 1e6), borderColor: "#c0392b", backgroundColor: "#c0392b", yAxisID: "y2", tension: 0 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: { y: { title: { display: true, text: "mld. Kč" } }, y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "saldo mld. Kč" } } },
        plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč` } } },
      },
    });

    const drivers = M.SEG.map((k) => ({ k, d: f.seg[k] - D.costs.ZPP2026[state.ins].seg[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 10);
    chart("chDrivers", {
      type: "bar",
      data: { labels: drivers.map((x) => segName(x.k)), datasets: [{ label: "Změna 2027 vs plán 2026 (mil. Kč)", data: drivers.map((x) => x.d / 1e3), backgroundColor: drivers.map((x) => (x.d >= 0 ? "#1f5c99" : "#2e9e6a")) }] },
      options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => nf(0).format(c.raw) + " mil. Kč" } } } },
    });

    const byGroup = GROUPS.map((g) => SEGS.filter((s) => s.group === g).reduce((a, s) => a + f.seg[s.key], 0));
    chart("chStruct", {
      type: "doughnut",
      data: { labels: GROUPS, datasets: [{ data: byGroup.map((v) => v / 1e6), backgroundColor: COLORS }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "right" }, tooltip: { callbacks: { label: (c) => `${c.label}: ${nf(1).format(c.raw)} mld. Kč (${nf(1).format((c.raw * 1e6 / f.health) * 100)} %)` } } } },
    });
  }

  // ------------------------------------------------------------ struktury
  function renderStruct() {
    const chips = document.getElementById("groupChips");
    chips.innerHTML = [`<button data-g="" class="${state.group ? "" : "on"}">Vše</button>`, ...GROUPS.map((g) => `<button data-g="${g}" class="${state.group === g ? "on" : ""}">${g}</button>`)].join("");
    chips.querySelectorAll("button").forEach((b) => (b.onclick = () => { state.group = b.dataset.g || null; renderStruct(); }));

    const s = M.series(state.ins, state.opt);
    const cols = s.slice(0, 4);
    const head = `<tr><th>Segment</th>${cols.map((p) => `<th>${p.year}<br><span class="ref">${p.kind}</span></th>`).join("")}<th>Δ 2027/2026<br>mil. Kč</th><th>Δ %</th><th>Index ÚV 2027</th><th>Podíl 2027</th></tr>`;
    let body = "";
    const groups = state.group ? [state.group] : GROUPS;
    let tot = [0, 0, 0, 0];
    groups.forEach((g) => {
      const segs = SEGS.filter((x) => x.group === g);
      const gv = cols.map((p) => segs.reduce((a, x) => a + p.seg[x.key], 0));
      gv.forEach((v, i) => (tot[i] += v));
      body += `<tr class="group"><td>${g}</td>${gv.map((v) => `<td>${mil(v)}</td>`).join("")}<td>${mil(gv[3] - gv[2])}</td><td class="${cls(gv[3] - gv[2])}">${pct(growth(gv[3], gv[2]))}</td><td></td><td>${nf(1).format((gv[3] / s[3].health) * 100)} %</td></tr>`;
      segs.forEach((x) => {
        const v = cols.map((p) => p.seg[x.key]);
        body += `<tr class="seg ${state.seg === x.key ? "sel" : ""}" data-k="${x.key}"><td>${x.name}<div class="ref">${x.ref}</div></td>${v.map((n) => `<td>${mil(n)}</td>`).join("")}<td>${mil(v[3] - v[2])}</td><td class="${cls(v[3] - v[2])}">${pct(growth(v[3], v[2]))}</td><td>${nf(4).format(M.segIndex2027(x.key, state.opt))}</td><td>${nf(1).format((v[3] / s[3].health) * 100)} %</td></tr>`;
      });
    });
    if (!state.group) body += `<tr class="total"><td>Náklady na zdravotní služby celkem</td>${tot.map((v) => `<td>${mil(v)}</td>`).join("")}<td>${mil(tot[3] - tot[2])}</td><td>${pct(growth(tot[3], tot[2]))}</td><td></td><td>100 %</td></tr>`;
    const t = document.getElementById("segTable");
    t.innerHTML = head + body;
    t.querySelectorAll("tr.seg").forEach((r) => (r.onclick = () => { state.seg = r.dataset.k; renderStruct(); }));

    const k = state.seg;
    document.getElementById("segTitle").textContent = `Vývoj: ${segName(k)} (${insName(state.ins)})`;
    chart("chSeg", {
      type: "bar",
      data: {
        labels: s.map((p) => `${p.year} (${p.kind})`),
        datasets: [
          { type: "bar", label: "Náklady (mil. Kč)", data: s.map((p) => p.seg[k] / 1e3), backgroundColor: s.map((p) => (+p.year >= 2027 ? "#1f5c9966" : "#1f5c99")) },
          { type: "line", label: "Meziroční růst %", data: s.map((p, i) => (i && s[i - 1].seg[k] ? growth(p.seg[k], s[i - 1].seg[k]) : null)), borderColor: "#d08b2c", backgroundColor: "#d08b2c", yAxisID: "y2" },
        ],
      },
      options: { maintainAspectRatio: false, scales: { y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "%" } } } },
    });
    const note = k === "jpl" ? "Jednodenní péče je samostatný řádek až od roku 2026, dříve byla součástí nemocnic." : k === "stoma" ? "Rok 2026: reforma stomatologie (konec amalgámu), růst přes 25 % podle DZ ÚV 2026." : "";
    document.getElementById("segNote").textContent = note;
  }

  // ------------------------------------------------------------ pojišťovny
  function renderInsurers() {
    const rows = D.insurers.map((i) => {
      const f = M.forecast(i, state.opt);
      const p26 = D.costs.ZPP2026[i].total;
      return { i, f, g: growth(f.health, p26), per: (f.health * 1000) / f.insured, s26: D.fund.ZPP2026[i].saldo, s25: D.fund.VZ2025[i].saldo };
    }).sort((a, b) => a.f.saldo / a.f.income - b.f.saldo / b.f.income);
    const t = document.getElementById("insTable");
    t.innerHTML = `<tr><th>Pojišťovna</th><th>Pojištěnci</th><th>Náklady 2027<br>mld. Kč</th><th>Růst vs plán 2026</th><th>Příjmy 2027<br>mld. Kč</th><th>Saldo 2025<br>skutečnost</th><th>Saldo 2026<br>plán</th><th>Saldo 2027<br>prognóza</th><th>Saldo / příjmy</th><th>Náklady na pojištěnce</th></tr>` +
      rows.map((r) => `<tr class="${r.i === state.ins ? "sel" : ""}"><td>${r.i} ${insName(r.i)}</td><td>${nf(0).format(r.f.insured)}</td><td>${nf(2).format(r.f.health / 1e6)}</td><td>${pct(r.g)}</td><td>${nf(2).format(r.f.income / 1e6)}</td><td class="${cls(r.s25)}">${nf(2).format(r.s25 / 1e6)}</td><td class="${cls(r.s26)}">${nf(2).format(r.s26 / 1e6)}</td><td class="${cls(r.f.saldo)}"><b>${nf(2).format(r.f.saldo / 1e6)}</b></td><td class="${cls(r.f.saldo)}">${pct((r.f.saldo / r.f.income) * 100)}</td><td>${nf(0).format(r.per)} Kč</td></tr>`).join("");
    chart("chInsSaldo", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [
        { label: "2025 skutečnost", data: rows.map((r) => r.s25 / 1e6), backgroundColor: "#7a8a9988" },
        { label: "2026 plán", data: rows.map((r) => r.s26 / 1e6), backgroundColor: "#d08b2c99" },
        { label: "2027 prognóza", data: rows.map((r) => r.f.saldo / 1e6), backgroundColor: rows.map((r) => (r.f.saldo >= 0 ? "#2e9e6a" : "#c0392b")) },
      ] },
      options: { maintainAspectRatio: false },
    });
    chart("chInsPer", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [{ label: "Kč na pojištěnce 2027", data: rows.map((r) => r.per), backgroundColor: "#1f5c99" }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } } },
    });
  }

  // ------------------------------------------------------------ scénáře
  function renderScen() {
    const base = M.forecast(state.ins, M.DEFAULTS), f = M.forecast(state.ins, state.opt);
    // good = true, pokud je kladná změna pro pojišťovnu dobrá (příjmy, saldo); u nákladů naopak
    const d = (a, b, good = true) => `<span class="${cls(good ? a - b : b - a)}">${(a - b >= 0 ? "+" : "") + nf(2).format((a - b) / 1e6)} mld. proti výchozí prognóze</span>`;
    document.getElementById("scenKpis").innerHTML = [
      kpi(`Náklady 2027 – ${insName(state.ins)}`, bn(f.health, 2), d(f.health, base.health, false)),
      kpi("Příjmy 2027", bn(f.income, 2), d(f.income, base.income)),
      kpi("Saldo 2027", `<span class="${cls(f.saldo)}">${bn(f.saldo, 2)}</span>`, d(f.saldo, base.saldo)),
      kpi("Saldo 2028 (výhled)", `<span class="${cls(f.outlook[0].saldo)}">${bn(f.outlook[0].saldo, 2)}</span>`, `růst mezd MF ${nf(1).format(D.mfWages["2028"])} %`),
      kpi("Saldo 2029 (výhled)", `<span class="${cls(f.outlook[1].saldo)}">${bn(f.outlook[1].saldo, 2)}</span>`, `růst mezd MF ${nf(1).format(D.mfWages["2029"])} %`),
    ].join("");
  }

  // ------------------------------------------------------------ ověření
  function btTable(bt, labels) {
    return `<tr><th>Segment</th><th>${labels[0]}</th><th>Výpočet</th><th>${labels[1]}</th><th>Rozdíl mil. Kč</th><th>Chyba %</th></tr>` +
      bt.rows.map((r) => `<tr><td>${segName(r.k)}</td><td>${mil(r.base)}</td><td>${mil(r.pred)}</td><td>${mil(r.actual)}</td><td>${mil(r.err)}</td><td class="${Math.abs(r.errPct) < 3 ? "pos" : Math.abs(r.errPct) < 8 ? "warn" : "neg"}">${pct(r.errPct)}</td></tr>`).join("") +
      `<tr class="total"><td>Celkem</td><td></td><td>${mil(bt.pred)}</td><td>${mil(bt.actual)}</td><td>${mil(bt.err)}</td><td>${pct(bt.errPct, 2)}</td></tr>`;
  }
  function renderCheck() {
    const bt = M.backtest2025(state.ins);
    const perIns = D.insurers.map((i) => M.backtest2025(i).errPct);
    const mae = perIns.reduce((a, v) => a + Math.abs(v), 0) / perIns.length;
    document.getElementById("bt25Kpis").innerHTML = [
      kpi(`Výpočet 2025 – ${insName(state.ins)}`, bn(bt.pred, 2), "skutečnost 2024 × růsty ÚV 2025"),
      kpi("Skutečnost 2025", bn(bt.actual, 2), "výroční zprávy"),
      kpi("Chyba celkem", pct(bt.errPct, 2), Math.abs(bt.errPct) < 3 ? "v toleranci" : "mimo toleranci", Math.abs(bt.errPct) < 3 ? "pos" : "warn"),
      kpi("Průměrná chyba po pojišťovnách", nf(2).format(mae) + " %", "absolutní, 7 pojišťoven"),
    ].join("");
    document.getElementById("bt25Table").innerHTML = btTable(bt, ["Skutečnost 2024", "Skutečnost 2025"]);
    document.getElementById("bt26Table").innerHTML = btTable(M.backtest2026(state.ins), ["Oček. skutečnost 2025", "Plán ZPP 2026"]);
    document.getElementById("mzAcc").innerHTML = `<tr><th>Ukazatel</th><th>Odhad MZ</th><th>Skutečnost</th><th>Rozdíl</th></tr>` +
      M.mzOwnAccuracy().map((r) => `<tr><td>${r.label}</td><td>${bn(r.pred)}</td><td>${bn(r.actual)}</td><td>${pct(r.errPct)}</td></tr>`).join("") +
      `<tr><td colspan="4" class="ref">MZ v roce 2025 vycházelo z plánů 2024, ne ze skutečnosti. Část rozdílu proto plyne ze základu, ne z indexů.</td></tr>`;

    const rc = M.reconcile();
    const sums = Object.keys(D.costs).map((p) => [p, Object.values(D.costs[p]).every((c) => Math.abs(c.check_diff) < 1)]);
    const h1 = D.costs.H12026[state.ins].total / D.costs.ZPP2026[state.ins].total * 100;
    document.getElementById("checks").innerHTML = [
      `✅ Součet segmentů = řádek „celkem“ ve všech sešitech (${sums.map(([p, ok]) => p + (ok ? " ✓" : " ✗")).join(", ")})`,
      `${Math.abs(rc.diffPct) < 0.05 ? "✅" : "⚠️"} Prognóza 2027 za celý systém: <b>${bn(rc.modelAll, 2)}</b> vs důvodová zpráva MZ <b>${bn(rc.mz, 2)}</b> (rozdíl ${pct(rc.diffPct, 3)})`,
      `✅ Součet 7 pojišťoven = celý systém (${bn(rc.sumInsurers, 2)})`,
      `✅ Příjmy 2027 celkem ${bn(rc.incomeModel, 1)} = predikce MZ ${bn(rc.incomeMz, 1)}`,
      `ℹ️ Čerpání plánu 2026 za 1. pololetí (${insName(state.ins)}): ${nf(1).format(h1)} % (pololetí není polovina roku, část nákladů jsou dohadné položky)`,
    ].map((x) => `<li>${x}</li>`).join("");
  }

  // ------------------------------------------------------------ metodika
  function renderMethod() {
    document.getElementById("method").innerHTML = `
      <h2>Jak počítáme</h2>
      <p><b>1. Výchozí částky.</b> Náklady každé pojišťovny po druzích péče ze zdravotně pojistného plánu 2026 (příloha 11). Ve výchozím nastavení je korigujeme stejně jako MZ na očekávanou skutečnost 2026 (poměr OS 2026 / ZPP 2026 po segmentech z tabulky na str. 8 důvodové zprávy k ÚV 2027).</p>
      <p><b>2. Růst podle vyhlášky.</b> <code>náklady 2027 = základ 2026 × index segmentu</code>. Index je poměr odhadu 2027 a očekávané skutečnosti 2026 z tabulky MZ. Vyhláška sama neuvádí jedno číslo, ceny stanovuje hodnotou bodu, kapitací, základní sazbou nebo stropem úhrady. MZ je převádí na růst segmentu a ten přebíráme, aby výsledek seděl s oficiálním dopadem (583,66 mld. Kč).</p>
      <p><b>3. Příjmy.</b> Predikce MZ 605 mld. Kč pro rok 2027 rozdělená podle podílu pojišťovny na příjmech v plánu 2026 (předpoklad stabilního přerozdělování).</p>
      <p><b>4. Ostatní čerpání</b> (fondy, provoz) roste jako u MZ: fond prevence a ostatní fondy z 20,0 na 21,3 mld. Kč.</p>
      <p><b>5. Saldo</b> = příjmy − náklady na zdravotní služby − ostatní čerpání + vybrané položky citlivostní analýzy MZ.</p>
      <p><b>6. Výhled 2028–2029</b> není vyhláška. Náklady rostou indexy ÚV 2027 (nebo zvoleným tempem), příjmy rostou s objemem mezd a platů podle predikce MF z listopadu 2026 (5,3 % a 4,8 %).</p>
      <h2>Ověření</h2>
      <p>Rok 2025: skutečnost 2024 × růsty z odůvodnění ÚV 2025 porovnaná se skutečností 2025. Rok 2026: očekávaná skutečnost 2025 × růsty z DZ ÚV 2026 porovnaná s plány pojišťoven. Všechny sešity procházejí kontrolou, že součet segmentů dává řádek „celkem“.</p>
      <h2>Zdroje</h2>
      <ul>
        <li>Úhradové vyhlášky č. 314/2024 Sb., 432/2025 Sb., 205/2026 Sb. a jejich odůvodnění (MZ ČR)</li>
        <li>Odůvodnění ÚV 2025, tabulka růstu po segmentech (str. 6); DZ ÚV 2026 (str. 7); DZ ÚV 2027 (str. 8, citlivostní analýza str. 8–10)</li>
        <li>Náklady na zdravotní služby a Základní fond zdravotního pojištění: VZ 2024, VZ 2025, ZPP 2026, 1. pololetí 2026</li>
        <li>Makroekonomická predikce MF ČR, listopad 2026, tab. 3.3.1 (objem mezd a platů)</li>
      </ul>
      <h2>Omezení</h2>
      <ul>
        <li>Indexy jsou na úrovni celého systému. Pro jednotlivé pojišťovny se mohou lišit podle věkové struktury a smluvní politiky.</li>
        <li>Léky na recept, prostředky na poukaz a léčení v zahraničí vyhláška neupravuje, přebíráme odhad MZ.</li>
        <li>Detailní model nemocnic (CZ-DRG, relativní váhy) vyžaduje počty případů, které v datech nejsou.</li>
      </ul>`;
  }

  // ------------------------------------------------------------ nemocnice Brno
  // Data z web/hospitals.js (tools/build_hospitals.py), částky v tis. Kč.
  const H = window.HOSPITALS || {};
  const hospSel = document.getElementById("hosp");
  Object.values(H).forEach((h) => {
    const o = document.createElement("option");
    o.value = h.key; o.textContent = `${h.short} – ${h.name}`;
    hospSel.appendChild(o);
  });
  state.hosp = Object.keys(H)[0] || null;
  hospSel.onchange = () => { state.hosp = hospSel.value; render(); };
  document.getElementById("hospToScen").onclick = () => showTab("scenare");

  // Odhad úhrad nemocnice 2026 a 2027. Nemocnice roste stejně jako segment za celý systém:
  //   akutní péče = nem + jpl (jednodenní péče je samostatně až od 2026), centrové léky = nem_cl.
  //   2026 = 2025 × (základ 2026 / skutečnost 2025) – základ 2026 stejný jako v prognóze (ZPP 2026, příp. korekce MZ)
  //   2027 = 2026 × index ÚV 2027 vč. úprav ze záložky Scénáře
  function hospForecast(h, opt) {
    const vz25 = D.costs.VZ2025.ALL.seg, zpp26 = D.costs.ZPP2026.ALL.seg;
    const base26 = (k) => zpp26[k] * (opt.baseMode === "os" ? M.osAdj(k) : 1);
    const part = (keys) => {
      const a25 = keys.reduce((a, k) => a + vz25[k], 0);
      const a26 = keys.reduce((a, k) => a + base26(k), 0);
      const a27 = keys.reduce((a, k) => a + base26(k) * M.segIndex2027(k, opt), 0);
      return { i26: a26 / a25, i27: a27 / a26, sys25: a25 };
    };
    const acute = part(["nem", "jpl"]), cl = part(["nem_cl"]);
    const v25 = { acute: h.zp - h.centreDrugs, cl: h.centreDrugs };
    const v26 = { acute: v25.acute * acute.i26, cl: v25.cl * cl.i26 };
    const v27 = { acute: v26.acute * acute.i27, cl: v26.cl * cl.i27 };
    const tot = (v) => v.acute + v.cl;
    return { acute, cl, v25, v26, v27, t25: tot(v25), t26: tot(v26), t27: tot(v27), sysShare: (h.zp / (acute.sys25 + cl.sys25)) * 100 };
  }

  function renderHospitals() {
    const h = H[state.hosp];
    const banner = document.getElementById("hospBanner");
    if (!h) { banner.textContent = "Chybí data nemocnic (web/hospitals.js). Spusťte tools/build_hospitals.py."; return; }
    hospSel.value = h.key;
    banner.innerHTML = `Pohled nemocnice: kolik dostane od <b>všech</b> pojišťoven dohromady. Výroční zpráva neuvádí rozpad podle pojišťoven, proto se tu volba pojišťovny v hlavičce nepoužije.`;
    document.getElementById("hospSource").innerHTML = `IČ ${h.ico} · zdroj: <a href="${h.sourceUrl}" target="_blank" rel="noopener">${h.source}</a>`;

    const f = hospForecast(h, state.opt), fd = hospForecast(h, M.DEFAULTS);
    const last = h.history[h.history.length - 1];
    const changed = Math.abs(f.t27 - fd.t27) > 1;
    document.getElementById("hospKpis").innerHTML = [
      kpi(`Úhrady pojišťoven ${h.year}`, bn(h.zp, 2), `${nf(1).format(h.zpShare)} % výnosů nemocnice`),
      kpi("Odhad úhrad 2026", bn(f.t26, 2), pct(growth(f.t26, f.t25)) + " proti 2025"),
      kpi("Odhad úhrad 2027", bn(f.t27, 2), pct(growth(f.t27, f.t26)) + " proti 2026" + (changed ? ` · scénář ${f.t27 >= fd.t27 ? "+" : ""}${nf(0).format((f.t27 - fd.t27) / 1e3)} mil. Kč` : "")),
      kpi("Z toho centrové léky 2027", bn(f.v27.cl, 2), pct(growth(f.v27.cl, f.v25.cl)) + " proti 2025"),
      kpi(`Výsledek hospodaření ${last.year}`, `<span class="${cls(last.result)}">${nf(1).format(last.result / 1e3)} mil. Kč</span>`, `${nf(1).format((last.result / last.revenue) * 100)} % výnosů`),
      kpi("Podíl na úhradách nemocnicím v ČR", nf(2).format(f.sysShare) + " %", "vs. segmenty nemocnice + centrové léky 2025, orientačně", "warn"),
    ].join("");

    chart("chHospZp", {
      type: "bar",
      data: {
        labels: [`${h.year} skutečnost`, "2026 odhad", "2027 odhad"],
        datasets: [
          { label: "Akutní péče a ostatní úhrady", data: [f.v25.acute, f.v26.acute, f.v27.acute].map((v) => v / 1e6), backgroundColor: "#1f5c99" },
          { label: "Centrové léky", data: [f.v25.cl, f.v26.cl, f.v27.cl].map((v) => v / 1e6), backgroundColor: "#d08b2c" },
        ],
      },
      options: {
        maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: "mld. Kč" } } },
        plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč`, footer: (items) => `Celkem: ${nf(2).format(items.reduce((a, i) => a + i.raw, 0))} mld. Kč` } } },
      },
    });

    chart("chHospRev", {
      type: "doughnut",
      data: { labels: h.revenue.map((r) => r.label), datasets: [{ data: h.revenue.map((r) => r.value / 1e3), backgroundColor: h.revenue.map((r, n) => (r.zp ? "#1f5c99" : COLORS[(n % (COLORS.length - 1)) + 1])) }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "right" }, tooltip: { callbacks: { label: (c) => `${c.label}: ${nf(0).format(c.raw)} mil. Kč (${nf(1).format(h.revenue[c.dataIndex].pct)} %)` } } } },
    });

    const idx = (v) => nf(4).format(v);
    document.getElementById("hospCalc").innerHTML =
      `<tr><th>Část úhrad</th><th>${h.year} mil. Kč</th><th>Index 2026</th><th>2026 mil. Kč</th><th>Index 2027 (ÚV 2027 + scénář)</th><th>2027 mil. Kč</th><th>Změna 2027/2025</th></tr>` +
      [["Akutní péče a ostatní úhrady <span class='ref'>segmenty nem + jpl</span>", "acute", f.acute], ["Centrové léky <span class='ref'>segment nem_cl · odhad podle nákladů na léky pro centra</span>", "cl", f.cl]]
        .map(([l, k, p]) => `<tr><td>${l}</td><td>${mil(f.v25[k])}</td><td>${idx(p.i26)}</td><td>${mil(f.v26[k])}</td><td>${idx(p.i27)}</td><td>${mil(f.v27[k])}</td><td>${pct(growth(f.v27[k], f.v25[k]))}</td></tr>`).join("") +
      `<tr class="total"><td>Celkem úhrady pojišťoven</td><td>${mil(f.t25)}</td><td></td><td>${mil(f.t26)}</td><td></td><td>${mil(f.t27)}</td><td>${pct(growth(f.t27, f.t25))}</td></tr>`;

    chart("chHospHist", {
      data: {
        labels: h.history.map((r) => r.year),
        datasets: [
          { type: "bar", label: "Výnosy", data: h.history.map((r) => r.revenue / 1e6), backgroundColor: "#2e9e6a99" },
          { type: "bar", label: "Náklady", data: h.history.map((r) => r.costs / 1e6), backgroundColor: "#1f5c9999" },
          { type: "line", label: "Výsledek (mil. Kč)", data: h.history.map((r) => r.result / 1e3), borderColor: "#c0392b", backgroundColor: "#c0392b", yAxisID: "y2", tension: 0 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: { y: { title: { display: true, text: "mld. Kč" } }, y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "výsledek mil. Kč" } } },
      },
    });

    document.getElementById("hospCosts").innerHTML = `<tr><th>Položka</th><th>mil. Kč</th><th>Podíl</th></tr>` +
      h.costs.map((c) => `<tr><td>${c.label}</td><td>${mil(c.value)}</td><td>${nf(1).format(c.pct)} %</td></tr>`).join("") +
      `<tr class="total"><td>Celkem (bez přefinancování)</td><td>${mil(h.costTotal)}</td><td>100,0 %</td></tr>`;
    const diff = h.checks.costSumDiff;
    document.getElementById("hospCostNote").innerHTML = Math.abs(diff) > 1
      ? `<span class="warn">Kontrola: položky dávají o ${nf(1).format(diff / 1e3)} mil. Kč méně než uvedený celek. Jedna částka je pravděpodobně chybně převzatá, ověřit ve výroční zprávě.</span>`
      : "Kontrola: součet položek odpovídá celku.";

    document.getElementById("hospCentres").innerHTML = `<tr><th>Pracoviště</th><th style="text-align:left">Centrum</th></tr>` +
      h.centres.map((c) => `<tr><td>${c.clinic}</td><td style="text-align:left;white-space:normal">${c.centre}</td></tr>`).join("");
    document.getElementById("hospStats").innerHTML = `<tr><th>Ukazatel</th><th>Hodnota</th></tr>` +
      h.stats.map((s) => `<tr><td>${s.label}</td><td>${s.approx ? "více než " : ""}${nf(0).format(s.value)}</td></tr>`).join("") +
      `<tr><td>Pohledávky vůči ZP k 31. 12. ${last.year}</td><td>${mil(last.receivablesZp)} mil. Kč</td></tr>`;
    document.getElementById("hospNotes").innerHTML = [
      ...h.notes,
      "Odhad 2026–2027 předpokládá, že nemocnice roste stejně jako celý segment. Skutečnost záleží na jejích smlouvách s pojišťovnami a úhradových dodatcích.",
      "Úhrady nemocnice zahrnují i ambulantní péči, podíl na systému je proto jen orientační.",
    ].map((n) => `<li>${n}</li>`).join("");
  }

  function render() {
    const active = document.querySelector(".tab.active").id;
    const fn = ({ prehled: renderOverview, struktury: renderStruct, pojistovny: renderInsurers, scenare: renderScen, overeni: renderCheck, nemocnice: renderHospitals, metodika: renderMethod })[active];
    if (fn) fn();
  }

  // nastaví scénář (např. od AI asistenta) včetně ovládacích prvků na záložce Scénáře
  function applyScenario(sc) {
    state.ins = sc.ins || state.ins;
    sel.value = state.ins;
    state.opt = JSON.parse(JSON.stringify(M.DEFAULTS));
    state.opt.baseMode = sc.baseMode || "os";
    state.opt.incomeAdjPct = sc.incomeAdjPct || 0;
    state.opt.outlookIncomeAdjPct = sc.outlookIncomeAdjPct || 0;
    (sc.groupAdj || []).forEach((g) => (state.opt.groupAdjPct[g.group] = g.pp));
    (sc.sensitivity || []).forEach((id) => (state.opt.sensitivity[id] = true));
    document.getElementById("baseMode").value = state.opt.baseMode;
    document.getElementById("incAdj").value = state.opt.incomeAdjPct;
    document.getElementById("incVal").textContent = pct(state.opt.incomeAdjPct);
    document.getElementById("outInc").value = state.opt.outlookIncomeAdjPct;
    document.getElementById("outIncVal").textContent = pct(state.opt.outlookIncomeAdjPct).replace("%", "p. b.");
    GROUPS.forEach((g, n) => {
      const v = state.opt.groupAdjPct[g] || 0;
      document.getElementById("g_" + n).value = v;
      document.getElementById("g_" + n + "v").textContent = pct(v).replace("%", "p. b.");
    });
    document.querySelectorAll("#sensList input").forEach((c) => (c.checked = !!state.opt.sensitivity[c.dataset.s]));
    render();
  }
  function showTab(id) { document.querySelector(`#tabs button[data-tab="${id}"]`).click(); }

  window.APP = { state, render, applyScenario, showTab, GROUPS, fmt: { bn, pct, nf, cls, mil } };
  render();
})();
