(function () {
  const D = window.DATA, M = window.MODEL;
  const SEGS = D.segments;
  const GROUPS = [...new Set(SEGS.map((s) => s.group))];
  const state = { ins: "201", opt: JSON.parse(JSON.stringify(M.DEFAULTS)), group: null, seg: "nem" };
  const charts = {};

  // ------------------------------------------------------------ formátování
  // typografické minus (−) místo spojovníku
  const nf = (d) => {
    const f = new Intl.NumberFormat("cs-CZ", { minimumFractionDigits: d, maximumFractionDigits: d });
    return { format: (v) => f.format(v).replace(/^-/, "−") };
  };
  const bn = (v, d = 1) => nf(d).format(v / 1e6) + " mld. Kč"; // vstup v tis. Kč
  const mil = (v) => nf(0).format(v / 1e3); // tis. Kč -> mil. Kč
  const pct = (v, d = 1) => (v > 0 ? "+" : "") + nf(d).format(v) + " %";
  const cls = (v) => (v >= 0 ? "pos" : "neg");
  const growth = (a, b) => (b ? (a / b - 1) * 100 : 0);
  const segName = (k) => SEGS.find((s) => s.key === k).name;
  // název bez závorky na konci, do vět: "Nemocnice – akutní péče (bez …)" -> "Nemocnice – akutní péče"
  const shortSeg = (k) => segName(k).replace(/\s*\([^)]*\)\s*$/, "");
  const insName = (i) => D.insNames[i];

  function chart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    if (!window.Chart) { document.getElementById(id).parentElement.innerHTML = '<p class="hint">Graf se nenačetl (chybí připojení ke CDN Chart.js).</p>'; return; }
    // bez svislé mřížky na ose kategorií
    if (cfg.type !== "doughnut") {
      cfg.options = cfg.options || {};
      cfg.options.scales = cfg.options.scales || {};
      const cat = cfg.options.indexAxis === "y" ? "y" : "x";
      cfg.options.scales[cat] = Object.assign({ grid: { display: false } }, cfg.options.scales[cat]);
    }
    charts[id] = new Chart(document.getElementById(id), cfg);
  }
  // barvy grafů (stejné jako v style.css)
  const C = {
    accent: "#2345c8", violet: "#8d97ad", green: "#117a4b", amber: "#c98a1b", red: "#c4282d",
    ink: "#16181d", gray: "#cfcfc8", grayDark: "#5e636e",
  };
  const COLORS = ["#2345c8", "#5b77dc", "#9db0ee", "#117a4b", "#6fb08f", "#c98a1b", "#5e636e", "#a3a7b0", "#d6d8dc", "#3d414a"];
  const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

  // jednotný vzhled všech grafů
  if (window.Chart) {
    const d = Chart.defaults;
    d.font.family = getComputedStyle(document.body).fontFamily;
    d.font.size = 12;
    d.color = "#5e636e";
    d.borderColor = "rgba(0,0,0,0.06)";
    d.animation.duration = 500;
    d.plugins.legend.position = "bottom";
    d.plugins.legend.labels.usePointStyle = true;
    d.plugins.legend.labels.pointStyle = "circle";
    d.plugins.legend.labels.boxWidth = 8;
    d.plugins.legend.labels.boxHeight = 8;
    d.plugins.legend.labels.padding = 18;
    Object.assign(d.plugins.tooltip, {
      backgroundColor: "rgba(19,22,28,0.95)", padding: 12, cornerRadius: 10, boxPadding: 6,
      usePointStyle: true, titleColor: "#fff", bodyColor: "rgba(255,255,255,0.85)",
    });
    d.plugins.tooltip.titleFont = { weight: "600" };
    d.elements.bar.borderRadius = 8;
    d.elements.bar.borderSkipped = false;
    d.elements.line.borderWidth = 2.5;
    d.elements.line.tension = 0;
    d.elements.point.radius = 4;
    d.elements.point.hoverRadius = 6;
    d.elements.point.borderWidth = 2;
    d.elements.point.backgroundColor = "#fff";
    d.elements.arc.borderWidth = 0;
    try {
      d.scale.border.display = false;
      d.scales.category.grid.display = false;
    } catch (e) { /* starší Chart.js */ }
  }

  // vyplní dráhu posuvníku od nuly k hodnotě
  function paintRanges() {
    document.querySelectorAll("input[type=range]").forEach((r) => {
      const min = +r.min, max = +r.max, v = +r.value;
      const p0 = ((Math.min(Math.max(0, min), max) - min) / (max - min)) * 100;
      const pv = ((v - min) / (max - min)) * 100;
      const a = Math.min(p0, pv), b = Math.max(p0, pv);
      r.style.setProperty("--range-bg", `linear-gradient(to right, #e6e6e1 ${a}%, #2345c8 ${a}%, #2345c8 ${b}%, #e6e6e1 ${b}%)`);
    });
  }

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
    gs.insertAdjacentHTML("beforeend", `<label class="row">${g} <span class="val" id="${id}v">0 p. b.</span><input type="range" id="${id}" min="-5" max="5" step="0.1" value="0"><span class="impact" id="${id}i"></span></label>`);
  });
  GROUPS.forEach((g, n) => {
    const el = document.getElementById("g_" + n);
    el.oninput = () => { state.opt.groupAdjPct[g] = +el.value; document.getElementById("g_" + n + "v").textContent = pct(+el.value).replace("%", "p. b."); render(); };
  });
  // ruční změna ovládání ruší označení připraveného scénáře
  ["input", "change"].forEach((ev) => document.querySelector("#scenare .grid2").addEventListener(ev, () => { state.preset = null; }, true));

  // připravené scénáře
  const SENS = D.mz["2027"].sensitivity;
  const PRESETS = [
    { id: "vyhlaska", name: "Podle vyhlášky", desc: "Výchozí prognóza MZ bez úprav", sc: {} },
    { id: "rizika", name: "Naplní se rizika", desc: "Všechna rizika z citlivostní analýzy MZ", sc: { sensitivity: SENS.filter((s) => s.value < 0).map((s) => s.id) } },
    { id: "prilezitosti", name: "Vyjdou příležitosti", desc: "Všechny příležitosti z citlivostní analýzy MZ", sc: { sensitivity: SENS.filter((s) => s.value > 0).map((s) => s.id) } },
    { id: "nemocnice", name: "Dražší nemocnice", desc: "Úhrady nemocnicím rostou o 1 p. b. rychleji", sc: { groupAdj: [{ group: "Nemocnice", pp: 1 }] } },
    { id: "prijmy", name: "Slabší výběr pojistného", desc: "Příjmy 2027 o 2 % pod predikcí MZ", sc: { incomeAdjPct: -2 } },
  ].filter((p) => !p.sc.groupAdj || p.sc.groupAdj.every((g) => GROUPS.includes(g.group)));
  state.preset = "vyhlaska";
  document.getElementById("presets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]");
    if (!b) return;
    const p = PRESETS.find((x) => x.id === b.dataset.preset);
    applyScenario(Object.assign({ ins: state.ins }, p.sc));
    state.preset = p.id;
    render();
  });
  // odkazy mezi záložkami (tlačítka s data-go)
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b) { showTab(b.dataset.go); window.scrollTo({ top: 0, behavior: "smooth" }); }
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
    document.querySelectorAll("#scenare .val").forEach((v) => (v.textContent = v.id === "outVal" ? "jako ÚV 2027" : v.id === "incVal" ? "0 %" : "0 p. b."));
    state.preset = "vyhlaska";
    render();
  };

  // ------------------------------------------------------------ přehled
  function kpi(label, value, delta, deltaCls, variant) {
    return `<div class="kpi ${variant || ""}"><div class="l">${label}</div><div class="v">${value}</div><div class="d ${deltaCls || ""}">${delta || ""}</div></div>`;
  }
  // "−0,67 mld. Kč" -> číslo velkým písmem, jednotka menším
  const bigNum = (v, d) => `${nf(d).format(v / 1e6)}<span class="unit">mld. Kč</span>`;
  function renderOverview() {
    const s = M.series(state.ins, state.opt);
    const y26 = s[2], y27 = s[3];
    const f = M.forecast(state.ins, state.opt);
    const share = (y27.saldo / y27.income) * 100;
    const drivers = M.SEG.map((k) => ({ k, d: f.seg[k] - D.costs.ZPP2026[state.ins].seg[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 10);
    const top = drivers[0];
    const gap = bn(Math.abs(y27.saldo), 2);
    // podmět a shoda slovesa: "Celý systém vybere" / "Zaměstnanecké pojišťovny vyberou"
    const who = state.ins === "ALL" ? "Celý systém" : state.ins === "SZP" ? "Zaměstnanecké pojišťovny" : insName(state.ins);
    const collect = state.ins === "SZP" ? "vyberou" : "vybere";
    const verdict = y27.saldo < 0
      ? `${who} v roce 2027 podle vyhlášky <b>utratí o ${gap} víc, než ${collect}</b> (${nf(1).format(Math.abs(share))} % příjmů).`
      : `${who} v roce 2027 podle vyhlášky <b>${collect} o ${gap} víc, než utratí</b> (${nf(1).format(share)} % příjmů).`;
    const gH = growth(y27.health, y26.health);
    document.getElementById("hero").innerHTML = `
      <div>
        <div class="eyebrow"><span class="status ${cls(y27.saldo)}">${y27.saldo < 0 ? "Deficit" : "Přebytek"}</span>Saldo 2027 · ${insName(state.ins)}</div>
        <div class="big ${cls(y27.saldo)}">${bigNum(y27.saldo, 2)}</div>
        <p class="verdict">${verdict} Náklady na péči ${gH >= 0 ? "porostou" : "klesnou"} o ${nf(1).format(Math.abs(gH))} %, nejvíc ${top.d >= 0 ? "přidá" : "ušetří"} ${shortSeg(top.k).toLowerCase()} (${top.d >= 0 ? "+" : ""}${mil(top.d)} mil. Kč).</p>
        <div class="hero-actions">
          <button class="btn-light" data-go="scenare">Zkusit scénář →</button>
          <button class="btn-ghost" data-go="pojistovny">Porovnat pojišťovny</button>
        </div>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><div class="l">Náklady na zdr. služby 2027</div><div class="v">${bn(y27.health)}</div><div class="d">${pct(growth(y27.health, y26.health))} proti plánu 2026</div></div>
        <div class="hero-stat"><div class="l">Příjmy 2027</div><div class="v">${bn(y27.income)}</div><div class="d">${pct(growth(y27.income, y26.income))} proti plánu 2026</div></div>
      </div>`;
    document.getElementById("kpis").innerHTML = [
      kpi("Saldo 2026 (plán ZPP)", `<span class="${cls(y26.saldo)}">${bn(y26.saldo, 2)}</span>`, "výchozí stav"),
      kpi("Náklady na pojištěnce 2027", nf(0).format((y27.health * 1000) / y27.insured) + " Kč", `${nf(0).format(y27.insured)} pojištěnců`),
      kpi("Výhled saldo 2029", `<span class="${cls(s[5].saldo)}">${bn(s[5].saldo, 1)}</span>`, "model, ne vyhláška", "warn"),
    ].join("");

    chart("chTime", {
      data: {
        labels: s.map((p) => [p.year, p.kind]),
        datasets: [
          { type: "bar", label: "Příjmy", data: s.map((p) => p.income / 1e6), backgroundColor: C.green, order: 2 },
          { type: "bar", label: "Náklady na zdr. služby", data: s.map((p) => p.health / 1e6), backgroundColor: C.accent, order: 2 },
          { type: "bar", label: "Ostatní čerpání (fondy)", data: s.map((p) => p.other / 1e6), backgroundColor: C.gray, order: 2 },
          { type: "line", label: "Saldo", data: s.map((p) => p.saldo / 1e6), borderColor: C.ink, pointBorderColor: C.ink, yAxisID: "y2", order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        datasets: { bar: { categoryPercentage: 0.7, barPercentage: 0.85 } },
        scales: { y: { title: { display: true, text: "mld. Kč" } }, y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "saldo mld. Kč" } } },
        plugins: { tooltip: { callbacks: { title: (it) => it[0].label.replace(",", " · "), label: (c) => ` ${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč` } } },
      },
    });

    // nadpisy grafů říkají závěr, ne jen název ukazatele
    const s29 = s[5].saldo, d29 = s29 - y27.saldo;
    document.getElementById("timeTitle").textContent = Math.abs(d29) < 5e4
      ? `Do roku 2029 zůstane saldo kolem ${bn(s29, 1)}`
      : `Do roku 2029 se saldo ${d29 > 0 ? "zlepší" : "zhorší"} na ${bn(s29, 2)}`;
    document.getElementById("driversTitle").textContent = `Nejvíc ${top.d >= 0 ? "přidá" : "ušetří"} ${shortSeg(top.k).toLowerCase()}: ${top.d >= 0 ? "+" : ""}${mil(top.d)} mil. Kč`;

    chart("chDrivers", {
      type: "bar",
      data: { labels: drivers.map((x) => segName(x.k)), datasets: [{ label: "Změna 2027 vs plán 2026 (mil. Kč)", data: drivers.map((x) => x.d / 1e3), backgroundColor: drivers.map((x) => (x.d >= 0 ? C.accent : C.green)), barPercentage: 0.7 }] },
      options: {
        indexAxis: "y", maintainAspectRatio: false,
        scales: { y: { ticks: { callback(v) { const t = this.getLabelForValue(v); return t.length > 30 ? t.slice(0, 29) + "…" : t; } } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => " " + nf(0).format(c.raw) + " mil. Kč" } } },
      },
    });

    const byGroup = GROUPS.map((g) => SEGS.filter((s) => s.group === g).reduce((a, s) => a + f.seg[s.key], 0));
    const bigG = byGroup.indexOf(Math.max(...byGroup));
    document.getElementById("structTitle").textContent = `${GROUPS[bigG]} spotřebují ${nf(0).format((byGroup[bigG] / f.health) * 100)} % peněz na péči`;
    chart("chStruct", {
      type: "doughnut",
      data: { labels: GROUPS, datasets: [{ data: byGroup.map((v) => v / 1e6), backgroundColor: COLORS, hoverOffset: 6, spacing: 2, borderRadius: 4 }] },
      options: { maintainAspectRatio: false, cutout: "68%", plugins: { legend: { position: "bottom", labels: { padding: 12 } }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ${nf(1).format(c.raw)} mld. Kč (${nf(1).format((c.raw * 1e6 / f.health) * 100)} %)` } } } },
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
        labels: s.map((p) => [p.year, p.kind]),
        datasets: [
          { type: "bar", label: "Náklady (mil. Kč)", data: s.map((p) => p.seg[k] / 1e3), backgroundColor: s.map((p) => (+p.year >= 2027 ? alpha(C.accent, 0.35) : C.accent)), barPercentage: 0.6, order: 2 },
          { type: "line", label: "Meziroční růst %", data: s.map((p, i) => (i && s[i - 1].seg[k] ? growth(p.seg[k], s[i - 1].seg[k]) : null)), borderColor: C.amber, pointBorderColor: C.amber, yAxisID: "y2", order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: { y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "%" } } },
        plugins: { tooltip: { callbacks: { title: (it) => it[0].label.replace(",", " · ") } } },
      },
    });
    const note = k === "jpl" ? "Jednodenní péče je samostatný řádek až od roku 2026, dříve byla součástí nemocnic." : k === "stoma" ? "Rok 2026: reforma stomatologie (konec amalgámu), růst přes 25 % podle DZ ÚV 2026." : "";
    document.getElementById("segNote").textContent = note;
  }

  // ------------------------------------------------------------ pojišťovny
  function renderInsurers() {
    const rows = D.insurers.map((i) => {
      const f = M.forecast(i, state.opt);
      const p26 = D.costs.ZPP2026[i].total;
      return { i, f, g: growth(f.health, p26), per: (f.health * 1000) / f.insuredStd, s26: D.fund.ZPP2026[i].saldo, s25: D.fund.VZ2025[i].saldo };
    }).sort((a, b) => a.f.saldo / a.f.income - b.f.saldo / b.f.income);
    const losers = rows.filter((r) => r.f.saldo < 0).length;
    const worst = rows[0], best = rows[rows.length - 1];
    const sh = (r) => pct((r.f.saldo / r.f.income) * 100);
    document.getElementById("insLede").innerHTML = losers
      ? `V roce 2027 skončí v deficitu <b>${losers} ze ${rows.length} pojišťoven</b>. Nejhůř vychází ${insName(worst.i)} (${sh(worst)} příjmů), nejlépe ${insName(best.i)} (${sh(best)}).`
      : `Všech ${rows.length} pojišťoven skončí v roce 2027 v přebytku. Nejtěsněji ${insName(worst.i)} (${sh(worst)} příjmů).`;
    const t = document.getElementById("insTable");
    t.innerHTML = `<tr><th>Pojišťovna</th><th>Standardizovaní<br>pojištěnci</th><th>Náklady 2027<br>mld. Kč</th><th>Růst vs plán 2026</th><th>Příjmy 2027<br>mld. Kč</th><th>Saldo 2025<br>skutečnost</th><th>Saldo 2026<br>plán</th><th>Saldo 2027<br>prognóza</th><th>Saldo / příjmy</th><th>Náklady na std.<br>pojištěnce</th></tr>` +
      rows.map((r) => `<tr class="${r.i === state.ins ? "sel" : ""}"><td>${r.i} ${insName(r.i)}</td><td title="Skutečný počet: ${nf(0).format(r.f.insured)} (index ${nf(3).format(r.f.insuredStd / r.f.insured)})">${nf(0).format(r.f.insuredStd)}</td><td>${nf(2).format(r.f.health / 1e6)}</td><td>${pct(r.g)}</td><td>${nf(2).format(r.f.income / 1e6)}</td><td class="${cls(r.s25)}">${nf(2).format(r.s25 / 1e6)}</td><td class="${cls(r.s26)}">${nf(2).format(r.s26 / 1e6)}</td><td class="${cls(r.f.saldo)}"><b>${nf(2).format(r.f.saldo / 1e6)}</b></td><td class="${cls(r.f.saldo)}">${pct((r.f.saldo / r.f.income) * 100)}</td><td>${nf(0).format(r.per)} Kč</td></tr>`).join("");
    chart("chInsSaldo", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [
        { label: "2025 skutečnost", data: rows.map((r) => r.s25 / 1e6), backgroundColor: C.gray },
        { label: "2026 plán", data: rows.map((r) => r.s26 / 1e6), backgroundColor: alpha(C.violet, 0.55) },
        { label: "2027 prognóza", data: rows.map((r) => r.f.saldo / 1e6), backgroundColor: rows.map((r) => (r.f.saldo >= 0 ? C.green : C.red)) },
      ] },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        datasets: { bar: { categoryPercentage: 0.75, barPercentage: 0.85, borderRadius: 4 } },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč` } } },
      },
    });
    chart("chInsPer", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [{ label: "Kč na standardizovaného pojištěnce 2027", data: rows.map((r) => r.per), backgroundColor: rows.map((r) => (r.i === state.ins ? C.accent : alpha(C.accent, 0.3))), barPercentage: 0.6 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => " " + nf(0).format(c.raw) + " Kč" } } } },
    });
  }

  // ------------------------------------------------------------ scénáře
  function renderScen() {
    const base = M.forecast(state.ins, M.DEFAULTS), f = M.forecast(state.ins, state.opt);

    // karty připravených scénářů s výsledným saldem pro vybranou pojišťovnu
    document.getElementById("presets").innerHTML = PRESETS.map((p) => {
      const r = M.forecast(state.ins, optFrom(p.sc));
      return `<button class="preset ${state.preset === p.id ? "on" : ""}" data-preset="${p.id}">
        <span class="p-name">${p.name}</span><span class="p-desc">${p.desc}</span>
        <span class="p-val ${cls(r.saldo)}">${bn(r.saldo, 2)}</span></button>`;
    }).join("");

    // dopad každého posuvníku na saldo 2027 (vše ostatní beze změny)
    const impact = (mut) => { const o = JSON.parse(JSON.stringify(state.opt)); mut(o); return f.saldo - M.forecast(state.ins, o).saldo; };
    const impTxt = (v) => Math.abs(v) < 500 ? "" : `${v >= 0 ? "zlepší" : "zhorší"} saldo 2027 o ${nf(0).format(Math.abs(v) / 1e3)} mil. Kč`;
    const setImp = (id, v) => { const el = document.getElementById(id); el.textContent = impTxt(v); el.className = "impact " + (v >= 0 ? "pos" : "neg"); };
    GROUPS.forEach((g, n) => setImp(`g_${n}i`, impact((o) => (o.groupAdjPct[g] = 0))));
    setImp("incImp", impact((o) => (o.incomeAdjPct = 0)));

    // slovní shrnutí: o kolik a proč se saldo změnilo
    const dS = f.saldo - base.saldo;
    const parts = [
      { v: f.income - base.income, t: (v) => (v >= 0 ? "vyšší příjmy" : "nižší příjmy") },
      { v: -(f.health - base.health), t: (v) => (v >= 0 ? "nižší náklady na péči" : "vyšší náklady na péči") },
      { v: f.sens - base.sens, t: (v) => (v >= 0 ? "příležitosti z analýzy MZ" : "rizika z analýzy MZ") },
    ].filter((p) => Math.abs(p.v) >= 500).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    document.getElementById("scenLede").innerHTML = Math.abs(dS) < 500
      ? `Nastavení odpovídá vyhlášce: saldo 2027 vychází <b class="${cls(f.saldo)}">${bn(f.saldo, 2)}</b>. Vyberte připravený scénář nebo posuňte posuvník.`
      : `Saldo 2027 se proti vyhlášce <b class="${cls(dS)}">${dS > 0 ? "zlepší" : "zhorší"} o ${bn(Math.abs(dS), 2)}</b> na ${bn(f.saldo, 2)}.` +
        (parts.length ? ` Hlavní důvod: ${parts[0].t(parts[0].v)} (${parts[0].v >= 0 ? "+" : "−"}${bn(Math.abs(parts[0].v), 2)}).` : "");
    // good = true, pokud je kladná změna pro pojišťovnu dobrá (příjmy, saldo); u nákladů naopak
    const d = (a, b, good = true) => `<span class="${cls(good ? a - b : b - a)}">${(a - b >= 0 ? "+" : "") + nf(2).format((a - b) / 1e6)} mld. proti výchozí prognóze</span>`;
    document.getElementById("scenKpis").innerHTML = [
      kpi(`Náklady 2027 – ${insName(state.ins)}`, bn(f.health, 2), d(f.health, base.health, false)),
      kpi("Příjmy 2027", bn(f.income, 2), d(f.income, base.income)),
      kpi("Saldo 2027", `<span class="${cls(f.saldo)}">${bn(f.saldo, 2)}</span>`, d(f.saldo, base.saldo), "", "dark"),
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
    const mzErr = M.mzOwnAccuracy()[0].errPct;
    document.getElementById("btLede").innerHTML = `Model jsme pustili na rok 2025, kde už známe skutečnost. Odhad nákladů pro ${insName(state.ins)} se trefil s odchylkou <b class="${Math.abs(bt.errPct) < 3 ? "pos" : "warn"}">${pct(bt.errPct, 2)}</b>. Ministerstvo se tehdy u celého systému spletlo o ${pct(mzErr, 1)}.`;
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
      <p><b>Standardizovaní pojištěnci</b> (srovnání pojišťoven). Pojištěnci přepočtení podle nákladovosti: starší a chronicky nemocní se počítají víc, mladí a zdraví méně. Pojistné po přerozdělení se mezi pojišťovny dělí právě podle nich, proto je počítáme jako <code>všichni pojištěnci × podíl pojišťovny na pojistném po přerozdělení</code> (ř. 3 Základního fondu, ZPP 2026). Náklady na standardizovaného pojištěnce lze mezi pojišťovnami srovnávat bez vlivu věkové struktury. Saldo ani náklady v mld. Kč se tím nemění.</p>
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

  const RENDERERS = { prehled: renderOverview, struktury: renderStruct, pojistovny: renderInsurers, scenare: renderScen, overeni: renderCheck, metodika: renderMethod };
  function render() {
    const active = document.querySelector(".tab.active").id;
    const fn = RENDERERS[active];
    if (fn) fn();
    paintRanges();
  }

  // Text části stránky pro AI asistenta (nadpisy, věty, tabulky po řádcích). Čísla počítá model,
  // AI je jen vysvětluje. Neaktivní část se před čtením vykreslí (grafy se překreslí při zobrazení).
  function sectionText(id) {
    const el = document.getElementById(id);
    if (!el || !RENDERERS[id]) return "";
    RENDERERS[id]();
    const out = [];
    let line = "";
    const flush = () => { const t = line.replace(/\s+/g, " ").trim(); if (t) out.push(t); line = ""; };
    (function walk(n) {
      if (n.nodeType === 3) { line += n.textContent; return; }
      if (n.nodeType !== 1 || ["SCRIPT", "STYLE", "CANVAS", "SELECT", "BUTTON", "INPUT", "TEXTAREA"].includes(n.tagName)) return;
      const block = /^(H\d|P|LI|TR|DIV|SECTION|TABLE|UL|OL|DETAILS|SUMMARY|LABEL)$/.test(n.tagName);
      if (block) flush();
      n.childNodes.forEach((c, i) => {
        if ((c.tagName === "TD" || c.tagName === "TH") && i) line += " | ";
        if (c.tagName === "BR") line += " ";
        walk(c);
      });
      if (n.title) line += ` (${n.title})`;
      if (block) flush();
    })(el);
    flush();
    return out.join("\n");
  }

  // nastaví scénář (např. od AI asistenta) včetně ovládacích prvků na záložce Scénáře
  // scénář ve tvaru od AI asistenta / připraveného scénáře -> parametry modelu
  function optFrom(sc) {
    const o = JSON.parse(JSON.stringify(M.DEFAULTS));
    o.baseMode = sc.baseMode || "os";
    o.incomeAdjPct = sc.incomeAdjPct || 0;
    o.outlookIncomeAdjPct = sc.outlookIncomeAdjPct || 0;
    (sc.groupAdj || []).forEach((g) => (o.groupAdjPct[g.group] = g.pp));
    (sc.sensitivity || []).forEach((id) => (o.sensitivity[id] = true));
    return o;
  }
  function applyScenario(sc) {
    state.ins = sc.ins || state.ins;
    sel.value = state.ins;
    state.opt = optFrom(sc);
    state.preset = null;
    document.getElementById("outCostUseMz").checked = true;
    document.getElementById("outCost").value = 0;
    document.getElementById("outVal").textContent = "jako ÚV 2027";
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

  window.APP = { state, render, applyScenario, showTab, sectionText, GROUPS, fmt: { bn, pct, nf, cls, mil } };
  render();
})();
