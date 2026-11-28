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
      b.className = "chat-status " + (health.api_key ? "ok" : "demo");
      b.textContent = health.api_key ? `Připojeno · ${health.model}` : "Demo režim";
      b.title = health.api_key ? "" : "Server běží bez API klíče: asistent odpovídá připravenými odpověďmi, čísla v nich počítá model živě. Pro živou AI spusťte server s proměnnou ANTHROPIC_API_KEY (SIMULATOR.md).";
      $("exDoc").innerHTML = Object.entries(health.pdfs).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    } catch (e) {
      health = null;
      b.className = "chat-status demo";
      b.textContent = "Demo režim · bez serveru";
      b.title = "AI server neběží (stránka je jen statické soubory): asistent odpovídá připravenými odpověďmi, čísla v nich počítá model živě.";
      const dc = (D.meta && D.meta.decrees) || {};
      $("exDoc").innerHTML = Object.keys(dc).sort().reverse().map((y) => `<option value="dz${y}">${esc(dc[y].name || "Důvodová zpráva " + y)}</option>`).join("");
    }
    healthChecked = true;
  }

  // ------------------------------------------------------------ chat
  // Jedno vlákno konverzace: otázka uživatele vpravo, odpověď asistenta vlevo, nejnovější dole.
  // Každá otázka jde nejdřív do /api/scenario (AI rozliší „co když“ od „proč“); scénář spočítá model,
  // otázku na vysvětlení zodpoví /api/why z obsahu zvolené části stránky. Čísla vždy počítá model.
  const SECTIONS = [
    ["all", "Celý simulátor"], ["prehled", "Pojišťovny"], ["struktury", "Struktury péče"], ["pojistovny", "Srovnání pojišťoven"],
    ["scenare", "Scénáře"], ["overeni", "Ověření výpočtu"], ["metodika", "Metodika a zdroje"],
  ];
  const secName = (id) => SECTIONS.find((s) => s[0] === id)[1];
  // otázky „co když“ (scénáře) a otázky „proč / jak“ podle části stránky (FAQ z web/demo.js)
  const WHAT_IF = [
    "Co když nemocnice dostanou o 1 % víc a vstoupí léky na Alzheimera? Jak dopadne VoZP?",
    "Co když se potvrdí všechna rizika ze citlivostní analýzy MZ? Celý systém.",
    "Jak dopadne VZP, když bude výběr pojistného o 3 mld. vyšší?",
    `Kdyby příjmy v letech ${Yp1}–${Yp2} rostly o 1 p. b. pomaleji než mzdy, jak na tom bude ZPMV?`,
    "Co když praktičtí lékaři dostanou o 2 % víc? Celý systém.",
    "Co když vycházíme z nezávislého odhadu skutečnosti a nemocnice porostou o 1 p. b. rychleji?",
  ];
  const asked = new Set(); // na co už v tomhle chatu padla otázka: nenabízet znovu
  const shown = new Map(); // kolikrát už byl návrh nabídnut: střídat, ať se témata neopakují
  const whyTopics = (section) => (DEMO && DEMO.questionsFor ? DEMO.questionsFor(section) : []);
  const kind = (q) => (WHAT_IF.includes(q) ? "Co když" : /^Proč/.test(q) ? "Proč" : "Jak to je");
  // n otázek pro daný kontext, střídavě „proč“ a „co když“, bez už položených
  function topics(section, n, preferWhy) {
    const w = whyTopics(section).filter((q) => !asked.has(q)), s = WHAT_IF.filter((q) => !asked.has(q));
    const out = [];
    while (out.length < n && (w.length || s.length)) {
      const a = preferWhy ? w : s, b = preferWhy ? s : w;
      if (a.length) out.push(a.shift());
      if (out.length < n && b.length) out.push(b.shift());
    }
    return out;
  }
  const log = $("chatLog"), input = $("chatQ"), sendBtn = $("chatSend"), empty = $("chatEmpty");
  $("whySection").innerHTML = SECTIONS.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join("");
  let starters = [];
  function paintStarters() {
    const sec = $("whySection").value;
    starters = topics(sec, 6, true);
    $("chatStarters").innerHTML = starters.map((q, i) => `<button type="button" data-i="${i}"><span>${esc(kind(q))}</span>${esc(q)}</button>`).join("");
  }
  $("chatStarters").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) send(starters[+b.dataset.i]); });
  // změna kontextu: nové návrhy, a když už se v chatu mluví, oddělovač s tématy nové části
  $("whySection").addEventListener("change", () => {
    paintStarters();
    if (!log.querySelector(".cmsg")) return;
    const sec = $("whySection").value;
    const div = document.createElement("div");
    div.className = "chat-divider";
    div.innerHTML = `<span>Kontext: ${esc(secName(sec))}</span>`;
    log.appendChild(div);
    const holder = document.createElement("div");
    holder.className = "chat-anchor";
    log.appendChild(holder);
    followUps(holder, topics(sec, 3, true), true);
    scrollDown(true);
  });

  let busy = false;
  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const scrollDown = (force) => { if (force || nearBottom()) log.scrollTo({ top: log.scrollHeight, behavior: "smooth" }); };
  function addMsg(role, html) {
    empty.hidden = true;
    const el = document.createElement("div");
    el.className = "cmsg " + role;
    el.innerHTML = role === "bot"
      ? `<img class="cavatar" src="img/logo-icon.svg" alt="" aria-hidden="true"><div class="bubble">${html}</div>`
      : `<div class="bubble">${html}</div>`;
    log.appendChild(el);
    scrollDown(true);
    return el.querySelector(".bubble");
  }
  const typing = (text) => `<div class="typing" aria-label="${esc(text)}"><i></i><i></i><i></i><span>${esc(text)}</span></div>`;
  // návrhy dalších otázek pod odpovědí: klik je pošle jako novou zprávu
  function followUps(bubble, list, replace) {
    list = (list || []).filter((q) => q && !asked.has(q));
    if (!replace) {
      // vlastní návrhy odpovědi první, pak témata kontextu; nejméně nabízená dřív
      const own = list.slice(0, 1), rest = [...list.slice(1), ...topics($("whySection").value, 99, true)].filter((q, i, a) => a.indexOf(q) === i && !own.includes(q));
      rest.sort((a, b) => (shown.get(a) || 0) - (shown.get(b) || 0));
      list = [...own, ...rest];
    }
    list = list.slice(0, 3);
    list.forEach((q) => shown.set(q, (shown.get(q) || 0) + 1));
    if (!list.length) return;
    const box = document.createElement("div");
    box.className = "chat-sugg";
    box.innerHTML = list.slice(0, 3).map((x) => `<button type="button">${esc(x)}</button>`).join("");
    box.querySelectorAll("button").forEach((b, i) => (b.onclick = () => send(list[i])));
    (bubble.closest(".cmsg") || bubble).after(box); // pod zprávu, ne vedle bubliny
  }

  function setBusy(on) {
    busy = on;
    sendBtn.disabled = on || !input.value.trim();
    input.setAttribute("aria-busy", String(on));
  }
  function autosize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 180) + "px";
    sendBtn.disabled = busy || !input.value.trim();
  }
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  $("chatForm").addEventListener("submit", (e) => { e.preventDefault(); send(); });
  $("chatNew").onclick = () => {
    log.querySelectorAll(".cmsg, .chat-sugg, .chat-divider, .chat-anchor").forEach((el) => el.remove());
    asked.clear();
    shown.clear();
    paintStarters();
    empty.hidden = false;
    input.value = ""; autosize(); input.focus();
  };

  paintStarters();

  function whyContext(section) {
    const ids = section === "all" ? SECTIONS.map((s) => s[0]).filter((id) => id !== "all" && id !== "metodika") : [section];
    const up = window.DATA_UPLOADED;
    const note = up ? `POZOR: čísla na stránce nejsou z dat simulátoru, ale z nahraných sešitů uživatele (${(up.files || []).join(", ")}). Ověření proti MZ (583,66 mld. Kč) a testy pro ně neplatí.\n\n` : "";
    const ctx = note + ids.map((id) => `### ${secName(id)}\n${A.sectionText(id)}`).join("\n\n");
    return { ctx, method: A.sectionText("metodika") };
  }

  async function send(text) {
    const q = String(text ?? input.value).trim();
    if (!q || busy) return;
    input.value = ""; autosize();
    asked.add(q);
    if (!healthChecked) await checkHealth();
    addMsg("user", esc(q));
    const bubble = addMsg("bot", typing("Přemýšlím…"));
    setBusy(true);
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
      if (sc.kind === "explain") await answerWhy(q, $("whySection").value, bubble);
      else await answerScenario(q, sc, note, bubble);
    } catch (e) {
      bubble.innerHTML = `<p class="neg">Odpověď se nepodařilo získat: ${esc(e.message)}</p>`;
    } finally {
      setBusy(false);
      scrollDown();
      input.focus();
    }
  }

  // otázka „proč / jak“: odpověď z obsahu zvolené části stránky a metodiky
  async function answerWhy(q, section, bubble) {
    bubble.innerHTML = typing(`Čtu část „${secName(section)}“ a metodiku…`);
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
    bubble.innerHTML = `${r.demo ? demoBadge(note) : ""}
      <p>${esc(r.answer)}</p>
      ${r.reasons.length ? `<ul class="reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${r.not_in_data ? `<p class="warn">V podkladech není: ${esc(r.not_in_data)}</p>` : ""}
      <div class="cmeta">${esc(secName(section))} · ${esc(D.insNames[A.state.ins])}${r.sources.length ? ` · Zdroje: ${r.sources.map(esc).join(" · ")}` : ""}${r.matched && r.matched !== q ? ` · odpovídám na: „${esc(r.matched)}“` : ""}</div>`;
    followUps(bubble, r.suggestions);
  }

  // otázka „co když“: AI ji převede na scénář, model ho spočítá, AI výsledek popíše
  async function answerScenario(q, sc, note, bubble) {
    const sum = summarize(sc.ins, sc);
    const params = [
      ...(sc.groupAdj || []).map((g) => `${esc(g.group)} ${pct(g.pp).replace("%", "p. b.")}`),
      ...(sc.sensitivity || []).map((id) => esc(D.mz[Y0].sensitivity.find((s) => s.id === id).label)),
      sc.incomeAdjPct ? `příjmy ${Y0} ${pct(sc.incomeAdjPct)}` : "",
      sc.outlookIncomeAdjPct ? `příjmy ${Yp1}+ ${pct(sc.outlookIncomeAdjPct).replace("%", "p. b.")}` : "",
      sc.baseMode === "zpp" ? "základ: čistý plán ZPP" : "",
      sc.baseMode === "own" ? `základ: nezávislý odhad ${Ym1}` : "",
    ].filter(Boolean);
    bubble.innerHTML = `${sc.demo ? demoBadge(note) : ""}
      ${sc.interpretation ? `<p class="interp">${esc(sc.interpretation)}</p>` : ""}
      <div class="cparams"><b>${esc(D.insNames[sc.ins])}</b>${params.length ? " · " + params.join(" · ") : " · beze změn proti vyhlášce"}</div>
      ${resultTiles(sum)}
      <div class="expl">${typing("Píšu vysvětlení…")}</div>
      <div class="cactions"><button type="button" class="secondary showScen">Otevřít ve Scénářích →</button></div>`;
    bubble.querySelector(".showScen").onclick = () => { A.applyScenario(sc); A.showTab("scenare"); };
    scrollDown();
    const { f, base, opt, ...results } = sum;
    results.nepodporovano = sc.unsupported || "";
    let ex;
    if (sc.demo) ex = DEMO.explain(q, sc, results);
    else { try { ex = await api("/api/explain", { question: q, scenario: sc, results }); } catch (e) { ex = DEMO.explain(q, sc, results); } }
    followUps(bubble, ["Proč scénář mění saldo právě o tolik?", ...WHAT_IF.filter((x) => x !== q).slice(0, 1)]);
    bubble.querySelector(".expl").innerHTML = `<p>${esc(ex.answer)}</p>${ex.highlights.length ? `<ul class="reasons">${ex.highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}` +
      (sc.unsupported ? `<p class="warn">Simulátor neumí: ${esc(sc.unsupported)}</p>` : "");
  }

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

  function resultTiles(s) {
    const t = (l, b, v) => `<div class="mini"><div class="l">${l}</div><div class="v ${cls(v)}">${nf(2).format(v)} mld.</div><div class="d">výchozí ${nf(2).format(b)} · ${v - b >= 0 ? "+" : ""}${nf(2).format(v - b)}</div></div>`;
    return `<div class="minis">${t(`Saldo ${Y0}`, s.vychozi_prognoza[`saldo_${Y0}_mld`], s.scenar[`saldo_${Y0}_mld`])}${t(`Saldo ${Yp1}`, s.vychozi_prognoza[`saldo_${Yp1}_mld`], s.scenar[`saldo_${Yp1}_mld`])}${t(`Saldo ${Yp2}`, s.vychozi_prognoza[`saldo_${Yp2}_mld`], s.scenar[`saldo_${Yp2}_mld`])}</div>`;
  }

  // ------------------------------------------------------------ AI panel vpravo (Legersky0)
  // Samostatný blok vedle chatu v záložce AI (Peter): panel z každé záložky, akce na stránce, paměť.
  (function () {
    // ------------------------------------------------------------ AI panel (chat vpravo, z každé záložky)
    // Jedno pole na otázku. AI (Claude přes /api/ask, jinak demo režim) vrátí odpověď a akce z pevného
    // seznamu: záložka, pojišťovna, segment, scénář, export PDF. Akce provede window.APP a dají se vrátit.
    // Čísla vždy počítá model (web/model.js), AI je jen nastavuje a popisuje.
    const panel = $("aiPanel"), thread = $("aiThread"), input = $("aiInput");
    let history = []; // {question, kind, answer, scenario, after}
    const SENS = D.mz[Y0].sensitivity || [];
    const insOk = (i) => i === "ALL" || i === "SZP" || D.insurers.includes(i);
    const segOk = (k) => D.segments.some((s) => s.key === k);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0));

    const SUGGEST = {
      prehled: [`Proč vychází saldo ${Y0} tak, jak vychází?`, "Proč je rozpětí salda tak široké?", "Co když se naplní všechna rizika MZ?"],
      scenare: ["Proč scénář mění saldo právě o tolik?", "Co když nemocnice dostanou o 1 % víc?", "Co znamená Nezávislý odhad?"],
      pojistovny: ["Která pojišťovna dopadne nejhůř a proč?", "Co jsou standardizovaní pojištěnci?", "Ukaž ZPMV"],
      struktury: ["Proč se Δ % z dat liší od růstu podle MZ?", "Ukaž praktické lékaře", "Proč rostou nemocnice jinak než praktičtí lékaři?"],
      overeni: ["Jak přesný je model?", "Jak víte, že výpočet sedí s ministerstvem?"],
      metodika: [`Jak simulátor počítá prognózu ${Y0}?`, "Odkud jsou data?", `Proč výhled ${Yp1}–${Yp2} není vyhláška?`],
      nemocnice: ["Co když nemocnice dostanou o 1 % víc?", "Ukaž srovnání pojišťoven"],
      ai: [`Proč vychází saldo ${Y0} tak, jak vychází?`, "Co když nemocnice dostanou o 1 % víc a vstoupí léky na Alzheimera? VoZP", "Ukaž praktické lékaře"],
    };
    function paintSuggest() {
      const list = SUGGEST[A.activeTab()] || SUGGEST.ai;
      $("aiSuggest").innerHTML = list.map((q) => `<button type="button">${esc(q)}</button>`).join("");
      $("aiSuggest").querySelectorAll("button").forEach((b, i) => (b.onclick = () => send(list[i])));
    }
    function paintCtx() {
      $("aiCtx").textContent = `Vidím: ${A.tabTitle(A.activeTab())} · ${D.insNames[A.state.ins]} · ${A.scenarioSummary()}`;
    }
    function paintEmpty() {
      if (thread.children.length) return;
      thread.innerHTML = `<div class="ai-empty"><b>Na co se chcete zeptat?</b><br>Vysvětlím, proč něco vychází, spočítám scénář („Co když…“) nebo stránku přepnu („Ukaž ZPMV“). Vidím záložku, na kterou se díváte.</div>`;
    }
    function paintMode() { $("aiMode").textContent = demo() ? "demo" : "živá AI"; $("aiMode").className = "ai-mode" + (demo() ? "" : " live"); }
    function openPanel() {
      panel.classList.add("open"); panel.setAttribute("aria-hidden", "false");
      document.body.classList.add("ai-open");
      $("aiOpenBtn").setAttribute("aria-expanded", "true");
      paintCtx(); paintSuggest(); paintEmpty();
      (healthChecked ? Promise.resolve() : checkHealth()).then(paintMode);
      setTimeout(() => input.focus(), 60);
    }
    function closePanel() {
      panel.classList.remove("open"); panel.setAttribute("aria-hidden", "true");
      document.body.classList.remove("ai-open");
      $("aiOpenBtn").setAttribute("aria-expanded", "false");
    }
    const togglePanel = () => (panel.classList.contains("open") ? closePanel() : openPanel());
    $("aiOpenBtn").onclick = togglePanel;
    $("aiFab").onclick = openPanel;
    $("aiClose").onclick = closePanel;
    $("aiClear").onclick = () => { history = []; thread.innerHTML = ""; paintEmpty(); input.focus(); };
    document.querySelectorAll("[data-ai-open]").forEach((b) => (b.onclick = openPanel));
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "j" || e.key === "J")) { e.preventDefault(); togglePanel(); }
      else if (e.key === "Escape" && panel.classList.contains("open")) closePanel();
    });
    // kontext a návrhy otázek sledují, kam se uživatel na stránce přepne
    document.addEventListener("click", () => { if (panel.classList.contains("open")) setTimeout(() => { paintCtx(); paintSuggest(); }, 0); });
    document.addEventListener("change", () => { if (panel.classList.contains("open")) setTimeout(paintCtx, 0); });
    $("aiForm").onsubmit = (e) => { e.preventDefault(); send(input.value); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); } });

    // aktuální scénář ve tvaru, kterému rozumí AI i applyScenario
    function currentScenario() {
      const o = A.state.opt;
      return {
        ins: A.state.ins, baseMode: o.baseMode || "os", incomeAdjPct: o.incomeAdjPct || 0, outlookIncomeAdjPct: o.outlookIncomeAdjPct || 0,
        groupAdj: Object.entries(o.groupAdjPct || {}).filter(([, v]) => v).map(([group, pp]) => ({ group, pp })),
        sensitivity: Object.keys(o.sensitivity || {}).filter((k) => o.sensitivity[k]),
      };
    }
    // výstup AI zkontrolovat proti povoleným hodnotám (nic mimo seznam se neprovede)
    function sanitize(r) {
      const nav = r.navigate || {};
      r.navigate = { tab: A.TAB_IDS.includes(nav.tab) ? nav.tab : "", ins: insOk(nav.ins) ? nav.ins : "", seg: segOk(nav.seg) ? nav.seg : "" };
      if (r.apply_scenario && r.scenario) {
        const s = r.scenario;
        r.scenario = {
          ins: insOk(s.ins) ? s.ins : r.navigate.ins || A.state.ins,
          baseMode: ["os", "zpp", "own"].includes(s.baseMode) ? s.baseMode : "os",
          incomeAdjPct: clamp(s.incomeAdjPct, -10, 10), outlookIncomeAdjPct: clamp(s.outlookIncomeAdjPct, -5, 5),
          groupAdj: (s.groupAdj || []).filter((g) => A.GROUPS.includes(g.group)).map((g) => ({ group: g.group, pp: clamp(g.pp, -10, 10) })),
          sensitivity: (s.sensitivity || []).filter((id) => SENS.some((x) => x.id === id)),
        };
        if (r.navigate.ins) r.scenario.ins = r.navigate.ins;
      } else r.apply_scenario = false;
      return r;
    }
    // provede akce, vrátí jejich popis pro odpověď
    function applyActions(r) {
      const did = [];
      if (r.apply_scenario) {
        A.applyScenario(r.scenario);
        did.push(`Scénář: ${D.insNames[r.scenario.ins]}`);
        if (A.activeTab() !== "scenare" && !r.navigate.seg) { A.showTab(r.navigate.tab && r.navigate.tab !== "ai" ? r.navigate.tab : "scenare"); }
        did.push(`Záložka ${A.tabTitle(A.activeTab())}`);
      } else if (r.navigate.ins && r.navigate.ins !== A.state.ins) {
        A.setIns(r.navigate.ins); did.push(`Pojišťovna ${D.insNames[r.navigate.ins]}`);
      }
      if (r.navigate.seg) {
        A.selectSeg(r.navigate.seg); did.push(`Segment ${D.segments.find((s) => s.key === r.navigate.seg).name.replace(/\s*\(.*\)$/, "")}`);
      } else if (!r.apply_scenario && r.navigate.tab && r.navigate.tab !== A.activeTab()) {
        A.showTab(r.navigate.tab); did.push(`Záložka ${A.tabTitle(r.navigate.tab)}`);
      }
      if (r.export_pdf) { setTimeout(() => A.exportPdf("tab"), 300); did.push("Export PDF"); }
      return did;
    }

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
      };
    }
    function resultTiles(s) {
      const t = (l, b, v) => `<div class="mini"><div class="l">${l}</div><div class="v ${cls(v)}">${nf(2).format(v)} mld.</div><div class="d">výchozí ${nf(2).format(b)} · ${v - b >= 0 ? "+" : ""}${nf(2).format(v - b)}</div></div>`;
      return `<div class="minis">${t(`Saldo ${Y0}`, s.vychozi_prognoza[`saldo_${Y0}_mld`], s.scenar[`saldo_${Y0}_mld`])}${t(`Saldo ${Yp1}`, s.vychozi_prognoza[`saldo_${Yp1}_mld`], s.scenar[`saldo_${Yp1}_mld`])}${t(`Saldo ${Yp2}`, s.vychozi_prognoza[`saldo_${Yp2}_mld`], s.scenar[`saldo_${Yp2}_mld`])}</div>`;
    }

    function bubble(kind, html) {
      const ph = thread.querySelector(".ai-empty"); if (ph) ph.remove();
      const d = document.createElement("div");
      d.className = "bub " + kind; d.innerHTML = html;
      thread.appendChild(d);
      thread.scrollTop = thread.scrollHeight;
      return d;
    }

    let busy = false;
    async function send(raw) {
      const q = String(raw || "").trim();
      if (!q || busy) return;
      if (!panel.classList.contains("open")) openPanel();
      // stejná otázka znovu a nic se mezitím nezměnilo: nepřidávat další stejnou odpověď
      const last = history[history.length - 1];
      if (last && last.question === q && last.after === JSON.stringify(A.snapshot())) {
        const b = thread.querySelector(".bub.bot:last-child");
        if (b) { b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash"); b.scrollIntoView({ block: "nearest" }); }
        input.value = ""; return;
      }
      busy = true; $("aiSend").disabled = true; input.value = "";
      if (!healthChecked) await checkHealth();
      paintMode();
      bubble("user", esc(q));
      const b = bubble("bot", `<span class="spin"></span> ${demo() ? "Hledám odpověď…" : "Přemýšlím…"}`);
      const ctx = { tab: A.activeTab(), ins: A.state.ins };
      let r, note = "";
      try {
        if (demo()) r = DEMO.ask(q, ctx, history);
        else {
          try {
            const tab = ctx.tab === "ai" ? "prehled" : ctx.tab;
            const page = A.sectionText(tab), method = A.sectionText("metodika");
            A.render();
            r = await api("/api/ask", {
              question: q,
              history: history.slice(-4).map((h) => ({ question: h.question, answer: h.answer, kind: h.kind })),
              context: { tab: ctx.tab, tab_name: A.tabTitle(ctx.tab), ins: ctx.ins, ins_name: D.insNames[ctx.ins], scenario_summary: A.scenarioSummary(), scenario: currentScenario() },
              page_text: page, methodology: method,
              enums: {
                tabs: A.TAB_IDS.map((id) => ({ id, name: A.tabTitle(id) })), insurers: ["ALL", "SZP", ...D.insurers].map((i) => ({ id: i, name: D.insNames[i] })),
                groups: A.GROUPS, sensitivity: SENS.map((s) => ({ id: s.id, label: s.label, value_mld: s.value / 1e6 })),
                segments: D.segments.map((s) => ({ id: s.key, name: s.name })),
              },
            });
          } catch (e) { r = DEMO.ask(q, ctx, history); note = "AI nedostupná: " + e.message; }
        }
        r = sanitize(r);
        const before = A.snapshot();
        const did = applyActions(r);
        let answer = r.answer || "", reasons = r.reasons || [], tiles = "";
        if (r.apply_scenario) {
          const sum = summarize(r.scenario.ins, r.scenario);
          tiles = resultTiles(sum);
          let ex;
          if (r.demo) ex = DEMO.explain(q, r.scenario, sum);
          else { try { ex = await api("/api/explain", { question: q, scenario: r.scenario, results: Object.assign({}, sum, { nepodporovano: r.unsupported || "" }) }); } catch (e) { ex = DEMO.explain(q, r.scenario, sum); } }
          answer = (r.answer ? r.answer + " " : "") + ex.answer;
          reasons = ex.highlights || [];
        }
        const details = reasons.length || (r.sources || []).length
          ? `<details><summary>Proč a zdroje</summary>${reasons.length ? `<ul>${reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${(r.sources || []).length ? `<p class="ref">Zdroje: ${r.sources.map(esc).join(" · ")}</p>` : ""}</details>` : "";
        b.innerHTML =
          (r.demo ? `<div class="demo-badge">Demo režim · připravená odpověď, čísla počítá model${note ? " · " + esc(note) : ""}</div>` : "") +
          (did.length ? `<div class="did">${did.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}<button type="button" class="undo">Vrátit zpět</button></div>` : "") +
          `<p>${esc(answer)}</p>${tiles}` +
          (r.unsupported ? `<p class="warn">Neumím: ${esc(r.unsupported)}</p>` : "") + details +
          ((r.suggestions || []).length ? `<div class="sugg">${r.suggestions.map((x) => `<button type="button" data-q="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : "");
        const undo = b.querySelector(".undo");
        if (undo) undo.onclick = () => { A.restore(before); undo.textContent = "Vráceno"; undo.disabled = true; paintCtx(); };
        b.querySelectorAll(".sugg button").forEach((x) => (x.onclick = () => send(x.dataset.q)));
        history.push({ question: q, kind: r.kind, answer: answer.slice(0, 600), scenario: r.apply_scenario ? r.scenario : (last && last.kind === "scenario" ? last.scenario : null), after: JSON.stringify(A.snapshot()) });
        history = history.slice(-6);
      } catch (e) {
        b.innerHTML = `<span class="neg">Chyba: ${esc(e.message)}</span>`;
      } finally {
        busy = false; $("aiSend").disabled = false;
        paintCtx(); paintSuggest();
        thread.scrollTop = thread.scrollHeight;
      }
    }
  })();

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
