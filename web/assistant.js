// AI asistent a čtečka vyhlášky. Volá server /api/* (server/main.py).
(function () {
  const D = window.DATA, M = window.MODEL, A = window.APP;
  const T = M.T, Y0 = M.ty(0), Ym1 = M.ty(-1), Ym2 = M.ty(-2), Yp1 = M.ty(1), Yp2 = M.ty(2);
  const { bn, pct, nf, cls } = A.fmt;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let health = null, healthChecked = false;
  const DEMO = window.DEMO;
  // demo režim: server neběží nebo nemá API klíč (odpovědi z web/demo.js, čísla živě z modelu)
  const demo = () => !health || !health.api_key;
  const demoBadge = (note) => `<div class="demo-badge">Demo režim · připravená odpověď, čísla počítá model${note ? " · " + esc(note) : ""}</div>`;

  async function api(path, body, isForm) {
    const r = await fetch(path, isForm ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    let data = null;
    try { data = await r.json(); } catch (e) { /* ne-JSON odpověď */ }
    if (!r.ok) throw new Error((data && data.detail) || `Server vrátil ${r.status}`);
    return data;
  }

  // ------------------------------------------------------------ stav serveru
  async function checkHealth() {
    const b = $("aiStatus");
    try {
      const r = await fetch("/api/health");
      if (!r.ok) throw new Error();
      health = await r.json();
      b.className = "banner " + (health.api_key ? "ok" : "warn");
      b.innerHTML = health.api_key
        ? `AI je připojená (model ${esc(health.model)}).`
        : `<b>Demo režim.</b> Server běží bez API klíče, asistent odpovídá připravenými odpověďmi a čísla v nich počítá model živě. Pro živou AI spusťte server s proměnnou <code>ANTHROPIC_API_KEY</code> (návod v SIMULATOR.md).`;
      $("exDoc").innerHTML = Object.entries(health.pdfs).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    } catch (e) {
      health = null;
      b.className = "banner warn";
      b.innerHTML = `<b>Demo režim.</b> AI server neběží (stránka je jen statické soubory), asistent odpovídá připravenými odpověďmi a čísla v nich počítá model živě. Pro živou AI spusťte <code>.venv/bin/uvicorn server.main:app --port 8765</code> s API klíčem.`;
      const dc = (D.meta && D.meta.decrees) || {};
      $("exDoc").innerHTML = Object.keys(dc).sort().reverse().map((y) => `<option value="dz${y}">${esc(dc[y].name || "Důvodová zpráva " + y)}</option>`).join("");
    }
    healthChecked = true;
  }

  // ------------------------------------------------------------ vysvětli a zdůvodni
  const SECTIONS = [
    ["prehled", "Pojišťovny"], ["struktury", "Struktury péče"], ["pojistovny", "Srovnání pojišťoven"],
    ["scenare", "Scénáře"], ["overeni", "Ověření výpočtu"], ["metodika", "Metodika a zdroje"], ["all", "Celý simulátor"],
  ];
  const WHY_EXAMPLES = {
    prehled: [`Proč vychází saldo ${Y0} záporné?`, "Proč je rozpětí salda tak široké?", "Co nejvíc táhne růst nákladů a proč?"],
    struktury: ["Proč rostou nemocnice jinak než praktičtí lékaři?", `Co znamená index ÚV ${Y0} u segmentu?`],
    pojistovny: ["Co jsou standardizovaní pojištěnci a proč je používáte?", "Proč se po standardizaci náklady na pojištěnce mezi pojišťovnami skoro neliší?"],
    scenare: ["Proč scénář mění saldo právě o tolik?", "Jak se do salda promítají rizika z citlivostní analýzy?"],
    overeni: [`Proč se odhad roku ${Ym2} liší od skutečnosti?`, "Jak víte, že výpočet sedí s ministerstvem?"],
    metodika: [`Proč příjmy dělíte podle podílu v plánu ${Ym1}?`, `Proč není výhled ${Yp1}–${Yp2} vyhláška?`],
    all: [`Jak simulátor celkově počítá prognózu ${Y0}?`],
  };
  const secName = (id) => SECTIONS.find((s) => s[0] === id)[1];
  $("whySection").innerHTML = SECTIONS.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join("");
  function paintWhyExamples() {
    const ex = WHY_EXAMPLES[$("whySection").value] || [];
    $("whyExamples").innerHTML = ex.map((q, i) => `<button data-i="${i}">${esc(q)}</button>`).join("");
    $("whyExamples").querySelectorAll("button").forEach((b) => (b.onclick = () => { $("whyQ").value = ex[+b.dataset.i]; askWhy(); }));
  }
  $("whySection").onchange = paintWhyExamples;
  paintWhyExamples();
  $("whyAsk").onclick = () => askWhy();
  $("whyQ").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) askWhy(); });

  // tlačítko „Zeptat se AI“ v každé části stránky
  SECTIONS.filter(([id]) => id !== "all").forEach(([id, n]) => {
    const b = document.createElement("button");
    b.className = "secondary askThis";
    b.textContent = `Zeptat se AI na „${n}“`;
    b.onclick = () => {
      $("whySection").value = id;
      paintWhyExamples();
      A.showTab("ai");
      $("whyCard").scrollIntoView({ behavior: "smooth", block: "start" });
      $("whyQ").focus();
    };
    $(id).appendChild(b);
  });

  function whyContext(section) {
    const ids = section === "all" ? SECTIONS.map((s) => s[0]).filter((id) => id !== "all" && id !== "metodika") : [section];
    const ctx = ids.map((id) => `### ${secName(id)}\n${A.sectionText(id)}`).join("\n\n");
    return { ctx, method: A.sectionText("metodika") };
  }

  async function askWhy(question, section, box) {
    const q = (question ?? $("whyQ").value).trim();
    section = section || $("whySection").value;
    if (!q) return;
    if (!healthChecked) await checkHealth();
    if (!box) {
      box = document.createElement("div");
      box.className = "msg";
      box.innerHTML = `<div class="q">${esc(q)}</div><div class="a"></div>`;
      $("whyLog").prepend(box);
    }
    const a = box.querySelector(".a");
    a.innerHTML = `<span class="spin"></span> Čtu část „${esc(secName(section))}“ a metodiku…`;
    $("whyAsk").disabled = true;
    try {
      let r, note = "";
      if (demo()) r = DEMO.why(q, section);
      else {
        try {
          // vykreslení ostatních částí nesmí rozbít tu, která je právě vidět
          const { ctx, method } = whyContext(section);
          A.render();
          r = await api("/api/why", { question: q, section, section_name: secName(section), context: ctx, methodology: method });
        } catch (e) { r = DEMO.why(q, section); note = "AI nedostupná: " + e.message; }
      }
      a.innerHTML = `${r.demo ? demoBadge(note) : ""}<div class="params">Část: <b>${esc(secName(section))}</b> · pojišťovna ${esc(D.insNames[A.state.ins])}${r.matched && r.matched !== q ? ` · odpovídám na: „${esc(r.matched)}“` : ""}</div>
        <div class="expl"><p>${esc(r.answer)}</p>
        ${r.reasons.length ? `<h4>Proč</h4><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        ${r.sources.length ? `<p class="ref">Zdroje: ${r.sources.map(esc).join(" · ")}</p>` : ""}
        ${r.not_in_data ? `<p class="warn">V podkladech není: ${esc(r.not_in_data)}</p>` : ""}</div>
        ${r.suggestions && r.suggestions.length ? `<div class="examples demo-sugg">${r.suggestions.map((x) => `<button data-q="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : ""}`;
      a.querySelectorAll(".demo-sugg button").forEach((bt) => (bt.onclick = () => askWhy(bt.dataset.q, section)));
    } catch (e) {
      a.innerHTML = `<span class="neg">Chyba: ${esc(e.message)}</span>`;
    } finally {
      $("whyAsk").disabled = false;
    }
  }

  // ------------------------------------------------------------ asistent
  const EXAMPLES = [
    "Co když nemocnice dostanou o 1 % víc a vstoupí léky na Alzheimera? Jak dopadne VoZP?",
    "Jak dopadne VZP, když bude výběr pojistného o 3 mld. vyšší a e-žádanka naběhne rychleji?",
    "Co když se potvrdí všechna rizika ze citlivostní analýzy MZ? Celý systém.",
    `Kdyby příjmy v letech ${Yp1}–${Yp2} rostly o 1 p. b. pomaleji než mzdy, jak na tom bude ZPMV?`,
  ];
  $("aiExamples").innerHTML = EXAMPLES.map((q, i) => `<button data-i="${i}">${esc(q)}</button>`).join("");
  $("aiExamples").querySelectorAll("button").forEach((b) => (b.onclick = () => { $("aiQ").value = EXAMPLES[+b.dataset.i]; ask(); }));
  $("aiAsk").onclick = ask;
  $("aiQ").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(); });

  function summarize(ins, sc) {
    const base = M.forecast(ins, M.DEFAULTS);
    const opt = JSON.parse(JSON.stringify(M.DEFAULTS));
    opt.baseMode = sc.baseMode; opt.incomeAdjPct = sc.incomeAdjPct; opt.outlookIncomeAdjPct = sc.outlookIncomeAdjPct;
    (sc.groupAdj || []).forEach((g) => (opt.groupAdjPct[g.group] = g.pp));
    (sc.sensitivity || []).forEach((id) => (opt.sensitivity[id] = true));
    const f = M.forecast(ins, opt);
    const mld = (v) => Math.round(v / 1e4) / 100; // tis. Kč -> mld. Kč, 2 des. místa
    const groups = A.GROUPS.map((g) => {
      const keys = D.segments.filter((s) => s.group === g).map((s) => s.key);
      const b = keys.reduce((a, k) => a + base.seg[k], 0), s = keys.reduce((a, k) => a + f.seg[k], 0);
      return { skupina: g, [`naklady_${Y0}_mld`]: mld(s), zmena_proti_vychozi_mld: mld(s - b) };
    }).filter((x) => x.zmena_proti_vychozi_mld !== 0);
    return {
      pojistovna: D.insNames[ins],
      vychozi_prognoza: { [`naklady_${Y0}_mld`]: mld(base.health), [`prijmy_${Y0}_mld`]: mld(base.income), [`saldo_${Y0}_mld`]: mld(base.saldo), [`saldo_${Yp1}_mld`]: mld(base.outlook[0].saldo), [`saldo_${Yp2}_mld`]: mld(base.outlook[1].saldo) },
      scenar: { [`naklady_${Y0}_mld`]: mld(f.health), [`prijmy_${Y0}_mld`]: mld(f.income), [`ostatni_cerpani_${Y0}_mld`]: mld(f.other), dopad_rizik_MZ_mld: mld(f.sens), [`saldo_${Y0}_mld`]: mld(f.saldo), [`saldo_${Yp1}_mld`]: mld(f.outlook[0].saldo), [`saldo_${Yp2}_mld`]: mld(f.outlook[1].saldo) },
      zmeny_po_skupinach: groups,
      opt, f, base,
    };
  }

  async function ask() {
    const q = $("aiQ").value.trim();
    if (!q) return;
    if (!healthChecked) await checkHealth();
    const box = document.createElement("div");
    box.className = "msg";
    box.innerHTML = `<div class="q">${esc(q)}</div><div class="a"><span class="spin"></span> Převádím otázku na scénář…</div>`;
    $("aiLog").prepend(box);
    const a = box.querySelector(".a");
    $("aiAsk").disabled = true;
    try {
      let sc, note = "";
      if (demo()) sc = DEMO.scenario(q);
      else {
        try {
          sc = await api("/api/scenario", {
            question: q, groups: A.GROUPS, sensitivity: D.mz[Y0].sensitivity, insurers: ["ALL", "SZP", ...D.insurers], current_ins: A.state.ins,
          });
        } catch (e) { sc = DEMO.scenario(q); note = "AI nedostupná: " + e.message; }
      }
      if (sc.kind === "explain") {
        // otázka na vysvětlení, ne scénář: odpoví režim „Vysvětli a zdůvodni“ nad celým simulátorem
        await askWhy(q, "all", box);
        return;
      }
      const sum = summarize(sc.ins, sc);
      const params = [
        ...(sc.groupAdj || []).map((g) => `${esc(g.group)} ${pct(g.pp).replace("%", "p. b.")}`),
        ...(sc.sensitivity || []).map((id) => esc(D.mz[Y0].sensitivity.find((s) => s.id === id).label)),
        sc.incomeAdjPct ? `příjmy ${Y0} ${pct(sc.incomeAdjPct)}` : "",
        sc.outlookIncomeAdjPct ? `příjmy ${Yp1}+ ${pct(sc.outlookIncomeAdjPct).replace("%", "p. b.")}` : "",
        sc.baseMode === "zpp" ? "základ: čistý plán ZPP" : "",
      ].filter(Boolean);
      a.innerHTML = `${sc.demo ? demoBadge(note) : ""}<div class="interp">${esc(sc.interpretation)}</div>
        <div class="params"><b>${esc(D.insNames[sc.ins])}</b> · ${params.length ? params.join(" · ") : "beze změn proti vyhlášce"}</div>
        ${resultTiles(sum)}
        <div class="expl"><span class="spin"></span> Píšu vysvětlení…</div>
        <button class="secondary showScen">Zobrazit ve scénářích</button>`;
      a.querySelector(".showScen").onclick = () => { A.applyScenario(sc); A.showTab("scenare"); };
      const { f, base, opt, ...results } = sum;
      results.nepodporovano = sc.unsupported || "";
      let ex;
      if (sc.demo) ex = DEMO.explain(q, sc, results);
      else { try { ex = await api("/api/explain", { question: q, scenario: sc, results }); } catch (e) { ex = DEMO.explain(q, sc, results); } }
      a.querySelector(".expl").innerHTML = `<p>${esc(ex.answer)}</p><ul>${ex.highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` +
        (sc.unsupported ? `<p class="warn">Simulátor neumí: ${esc(sc.unsupported)}</p>` : "");
    } catch (e) {
      a.innerHTML = `<span class="neg">Chyba: ${esc(e.message)}</span>`;
    } finally {
      $("aiAsk").disabled = false;
    }
  }

  function resultTiles(s) {
    const t = (l, b, v) => `<div class="mini"><div class="l">${l}</div><div class="v ${cls(v)}">${nf(2).format(v)} mld.</div><div class="d">výchozí ${nf(2).format(b)} · ${v - b >= 0 ? "+" : ""}${nf(2).format(v - b)}</div></div>`;
    return `<div class="minis">${t(`Saldo ${Y0}`, s.vychozi_prognoza[`saldo_${Y0}_mld`], s.scenar[`saldo_${Y0}_mld`])}${t(`Saldo ${Yp1}`, s.vychozi_prognoza[`saldo_${Yp1}_mld`], s.scenar[`saldo_${Yp1}_mld`])}${t(`Saldo ${Yp2}`, s.vychozi_prognoza[`saldo_${Yp2}_mld`], s.scenar[`saldo_${Yp2}_mld`])}</div>`;
  }

  // ------------------------------------------------------------ čtečka vyhlášky
  $("exRun").onclick = () => runExtract(() => api("/api/extract/" + $("exDoc").value), $("exDoc").selectedOptions[0]?.textContent, $("exDoc").value);
  $("exFile").onchange = () => {
    const file = $("exFile").files[0];
    if (!file) return;
    if (demo()) { $("exOut").innerHTML = `<p class="warn">Čtení vlastního PDF potřebuje živou AI (server s API klíčem). V demo režimu lze zobrazit jen zabudované důvodové zprávy.</p>`; return; }
    const fd = new FormData(); fd.append("file", file);
    runExtract(() => api("/api/extract-upload", fd, true), file.name);
  };

  async function runExtract(call, name, docId) {
    if (!healthChecked) await checkHealth();
    const out = $("exOut");
    out.innerHTML = `<p><span class="spin"></span> AI čte „${esc(name)}“… (obvykle desítky sekund)</p>`;
    $("exRun").disabled = true;
    try {
      const r = demo() ? DEMO.extract(docId) : await call();
      if (!r) throw new Error("Pro tento dokument nemáme v demo režimu uložené hodnoty.");
      const x = r.extracted, c = r.comparison;
      const segName = (k) => (D.segments.find((s) => s.key === k) || { name: k === "celkem" ? "Náklady celkem" : k }).name;
      let html = `<div class="minis">
        <div class="mini"><div class="l">Rok vyhlášky</div><div class="v">${x.year}</div><div class="d">tabulka na str. ${x.table_page}</div></div>
        <div class="mini"><div class="l">Příjmy systému</div><div class="v">${nf(1).format(x.income_total_mld)} mld.</div><div class="d">${esc(x.base_label)}</div></div>
        ${r.demo ? "" : `<div class="mini"><div class="l">Čas</div><div class="v">${nf(0).format(r.seconds)} s</div><div class="d">místo ručního přepisu</div></div>`}
        ${c ? `<div class="mini"><div class="l">Shoda s ověřenými hodnotami</div><div class="v ${c.matched === c.total ? "pos" : "warn"}">${c.matched} / ${c.total}</div><div class="d">čísel přesně</div></div>` : ""}
      </div>`;
      if (r.demo) html = demoBadge() + `<p class="hint">V demo režimu ukazujeme ručně ověřené hodnoty z <code>data/mz/uv${esc(x.year)}.json</code>, tedy to, co by AI z PDF měla vytěžit. Se živou AI se PDF opravdu přečte a porovná s nimi.</p>` + html;
      if (x.key_changes?.length) html += `<h3>Hlavní změny podle dokumentu</h3><ul>${x.key_changes.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>`;
      if (c) {
        const bad = c.rows.filter((r) => !r.match);
        html += `<h3>Kontrola proti ručně ověřeným hodnotám</h3>` + (bad.length
          ? `<table><tr><th>Segment</th><th>Sloupec</th><th>Ověřeno</th><th>AI</th></tr>${bad.map((r) => `<tr><td>${esc(segName(r.key))}</td><td>${r.col === "base" ? "výchozí rok" : "rok vyhlášky"}</td><td>${nf(0).format(r.truth)}</td><td class="neg">${r.ai == null ? "chybí" : nf(0).format(r.ai)}</td></tr>`).join("")}</table>`
          : `<p class="pos">✓ Všechna čísla sedí na tis. Kč.</p>`);
      } else if (!r.demo) {
        html += `<p class="hint">Pro tento rok nemáme ručně ověřené hodnoty, výsledek zkontrolujte proti dokumentu.</p>`;
      }
      html += `<h3>Vytěžená tabulka (tis. Kč)</h3><div class="tablewrap"><table><tr><th>Řádek v dokumentu</th><th>Výchozí</th><th>Odhad</th><th>Růst</th></tr>${x.rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${nf(0).format(r.base)}</td><td>${nf(0).format(r.forecast)}</td><td>${r.base ? pct((r.forecast / r.base - 1) * 100) : "–"}</td></tr>`).join("")}</table></div>`;
      if (x.sensitivity?.length) html += `<h3>Citlivostní analýza</h3><ul>${x.sensitivity.map((s) => `<li>${esc(s.label)}: <b class="${cls(s.value_mld)}">${s.value_mld > 0 ? "+" : ""}${nf(1).format(s.value_mld)} mld.</b> <span class="ref">(str. ${s.page})</span></li>`).join("")}</ul>`;
      if (c && x.year === T && Object.keys(c.segments).length >= 20) {
        html += `<button class="primary" id="exApply">Přepočítat simulátor s vytěženými parametry</button>`;
      }
      if (r.segments && Object.keys(r.segments).length) {
        html += `<button class="secondary" id="exSave">Stáhnout parametry jako data/mz/uv${esc(x.year)}.json</button>
          <p class="hint">Soubor uložte do <code>data/mz/</code>, doplňte ho do <code>data/config.json</code> → <code>decrees</code> a spusťte <code>tools/build_data.py</code>. U cílového roku ještě doplňte třetí sloupec (ZPP předchozího roku), <code>other_funds</code> a <code>id</code> rizik – to tabulka segmentů neobsahuje.</p>`;
      }
      out.innerHTML = html;
      const save = $("exSave");
      if (save) save.onclick = () => {
        const params = {
          _comment: `Vytěženo AI čtečkou z ${name || "PDF"} – před použitím zkontrolujte proti dokumentu.`,
          source: `${name || "Důvodová zpráva"}, tabulka na str. ${x.table_page}`,
          base_label: x.base_label, total: r.total || [0, 0],
          seg: Object.fromEntries(D.segments.map((s) => [s.key, r.segments[s.key] || [0, 0]])),
          income: Math.round(x.income_total_mld * 1e6),
          sensitivity: (x.sensitivity || []).map((s, i) => ({ id: `r${i + 1}`, label: s.label, value: Math.round(s.value_mld * 1e6) })),
        };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(params, null, 1)], { type: "application/json" }));
        a.download = `uv${x.year}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      const btn = $("exApply");
      if (btn) btn.onclick = () => {
        // nahradí indexy ÚV 2027 hodnotami z PDF (u segmentů, které AI našla)
        Object.entries(c.segments).forEach(([k, v]) => { if (D.mz[Y0].seg[k]) { D.mz[Y0].seg[k][0] = v[0]; D.mz[Y0].seg[k][1] = v[1]; } });
        btn.textContent = "✓ Simulátor teď počítá s parametry z PDF";
        btn.disabled = true;
        A.render();
      };
    } catch (e) {
      out.innerHTML = `<p class="neg">Chyba: ${esc(e.message)}</p>`;
    } finally {
      $("exRun").disabled = false;
    }
  }

  document.querySelector('#tabs button[data-tab="ai"]').addEventListener("click", checkHealth);
  checkHealth();
})();
