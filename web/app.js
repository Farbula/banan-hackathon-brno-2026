(function () {
  const D = window.DATA, M = window.MODEL;
  // roky relativně k cílovému roku vyhlášky T (data/config.json → target); nic jiného s roky nepočítá
  const T = M.T, KP = M.K;
  const Y0 = M.ty(0), Ym1 = M.ty(-1), Ym2 = M.ty(-2), Ym3 = M.ty(-3), Yp1 = M.ty(1), Yp2 = M.ty(2);
  shiftStaticYears(); // dřív, než skript vloží do stránky vlastní texty s roky
  const SEGS = D.segments;
  const GROUPS = [...new Set(SEGS.map((s) => s.group))];
  // cmp = porovnání ve Strukturách péče: { a, b } sloupce, nebo "all" = všechny roky
  const state = { ins: "201", opt: JSON.parse(JSON.stringify(M.DEFAULTS)), group: null, seg: "nem", cmp: { a: "plan", b: "f" } };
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

  // popisky os bez zbytečných nul: 16 místo 16,0, ale 0,25 zůstane
  const tickNum = (v) => new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: Math.abs(v) < 1 ? 2 : 1 }).format(v);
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
    accent: "#f5b800", violet: "#4a4b55", green: "#0f9d58", amber: "#b07d00", red: "#e5383b",
    ink: "#1d1d1f", gray: "#c7c7cc", grayDark: "#8e8e93",
  };
  // banánová paleta: žluté odstíny, inkoust a šedé
  const COLORS = ["#ffd43b", "#1d1d1f", "#f5b800", "#8e8e93", "#ffe699", "#4a4b55", "#c99a00", "#c7c7cc", "#8a6200", "#e3e3e8"];
  const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

  // jednotný vzhled všech grafů
  if (window.Chart) {
    const d = Chart.defaults;
    d.font.family = getComputedStyle(document.body).fontFamily;
    d.font.size = 12;
    d.color = "#6e6e73";
    d.borderColor = "rgba(0,0,0,0.06)";
    d.animation.duration = 500;
    d.plugins.legend.position = "bottom";
    d.plugins.legend.labels.usePointStyle = true;
    d.plugins.legend.labels.pointStyle = "circle";
    d.plugins.legend.labels.boxWidth = 8;
    d.plugins.legend.labels.boxHeight = 8;
    d.plugins.legend.labels.padding = 18;
    Object.assign(d.plugins.tooltip, {
      backgroundColor: "rgba(29,29,31,0.94)", padding: 12, cornerRadius: 12, boxPadding: 6,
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
    // jemná mřížka bez čar os: graf je klidnější a vyniknou data
    d.scale.grid.color = "rgba(0,0,0,0.045)";
    d.scale.border.display = false;
    d.scale.ticks.padding = 8;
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
      // výplň od nuly, nebo od výchozí hodnoty posuvníku (data-zero, např. růst podle ÚV)
      const zero = r.dataset.zero != null ? +r.dataset.zero : 0;
      const p0 = ((Math.min(Math.max(zero, min), max) - min) / (max - min)) * 100;
      const pv = ((v - min) / (max - min)) * 100;
      const a = Math.min(p0, pv), b = Math.max(p0, pv);
      let bg = `linear-gradient(to right, #f3e4b5 ${a}%, #f5b800 ${a}%, #f5b800 ${b}%, #f3e4b5 ${b}%)`;
      // za hranicí vyhlášky (data-limit) šrafovaně: tady náklady rostou rychleji, než vyhláška platí.
      // Vrstvy odshora: žlutá výplň, zakrytí šraf vlevo od hranice, šrafy, podklad dráhy.
      // šrafovaný úsek = nemocnice je tam ve ztrátě (data-limit = hranice nuly, data-loss = na které straně);
      // když je hodnota v něm, posuvník (výplň, jezdec, hodnota) zčervená
      const side = r.dataset.loss, lim = +r.dataset.limit;
      const over = side === "all" || (side === "right" && v > lim + 1e-9) || (side === "left" && v < lim - 1e-9);
      r.classList.toggle("over", !!over);
      const row = r.closest("label.row"), val = row && row.querySelector(".val");
      if (val) val.classList.toggle("over", !!over);
      if (side) {
        const pl = side === "all" ? 0 : (Math.min(Math.max(lim, min), max) - min) / (max - min);
        const x = `calc(11px + (100% - 22px) * ${pl})`;
        // jen dvě pevná pásma: světlé (bez ztráty) a šrafované (ztráta); bez výplně, aby se při tažení
        // hýbal jen jezdec (ten ve ztrátě zčervená)
        const hatch = "repeating-linear-gradient(135deg, rgba(214, 69, 65, 0.6) 0 2px, transparent 2px 5px)";
        const place = side === "right" ? `right / calc(100% - ${x}) 100%` : side === "left" ? `left / ${x} 100%` : "0 0 / 100% 100%";
        bg = `${hatch} ${place} no-repeat, #f3e4b5`;
      }
      r.style.setProperty("--range-bg", bg);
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
  // po změně pojišťovny krátce znovu "vyjede" obsah, aby bylo vidět, že se změnila všechna čísla
  sel.onchange = () => {
    state.ins = sel.value;
    const t = document.querySelector(".tab.active");
    t.style.animation = "none"; void t.offsetHeight; t.style.animation = "";
    render();
  };

  // ------------------------------------------------------------ výběr pojišťovny (čipy pod nadpisem)
  const chipsEl = document.getElementById("insChips");
  const shortName = (i) => (i === "ALL" ? "Všechny" : i === "SZP" ? "Zaměstnanecké" : insName(i));
  const subName = (i) => (i === "ALL" ? "celý systém" : i === "SZP" ? "6 pojišťoven" : i);
  ["ALL", "SZP", ...D.insurers].forEach((i, n) => {
    if (n === 2) chipsEl.insertAdjacentHTML("beforeend", '<span class="ins-sep" aria-hidden="true"></span>');
    chipsEl.insertAdjacentHTML("beforeend",
      `<button type="button" role="radio" class="ins-chip${i.length === 3 ? "" : " agg"}" data-ins="${i}"><span class="ins-code">${subName(i)}</span><b>${shortName(i)}</b></button>`);
  });
  function pickIns(i) {
    if (i === state.ins) return;
    sel.value = i;
    sel.onchange();
  }
  chipsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-ins]"); if (b) pickIns(b.dataset.ins); });

  // nemocnice: stejné čipy, jen jiný seznam (záložka Nemocnice)
  const HOSPS = window.HOSPITALS || {};
  const hospChipsEl = document.getElementById("hospChips");
  Object.values(HOSPS).forEach((x) => hospChipsEl.insertAdjacentHTML("beforeend",
    `<button type="button" role="radio" class="ins-chip hosp" data-hosp="${x.key}" title="${x.name}"><span class="ins-code">${x.name}</span><b>${x.short}</b></button>`));
  function pickHosp(k) {
    if (k === state.hosp) return;
    const hs = document.getElementById("hosp");
    hs.value = k; hs.onchange();
  }
  hospChipsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-hosp]"); if (b) pickHosp(b.dataset.hosp); });
  state.scenMode = "ins";
  const isHospTab = () => {
    const t = document.querySelector(".tab.active").id;
    return t === "nemocnice" || (t === "scenare" && state.scenMode === "hosp");
  };

  // šipky vlevo/vpravo přepínají jako u přepínače
  [[chipsEl, "ins", () => state.ins, pickIns], [hospChipsEl, "hosp", () => state.hosp, pickHosp]].forEach(([el, key, cur, pick]) =>
    el.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const all = [...el.querySelectorAll(`[data-${key}]`)];
      let k = all.findIndex((x) => x.dataset[key] === cur());
      k = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (k + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
      e.preventDefault(); pick(all[k].dataset[key]); all[k].focus();
    }));
  function paintChips(el, key, cur) {
    el.querySelectorAll(`[data-${key}]`).forEach((b) => {
      const on = b.dataset[key] === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
  }
  function paintIns() {
    paintChips(chipsEl, "ins", state.ins);
    paintChips(hospChipsEl, "hosp", state.hosp);
    // karta v sidebaru a tlačítko v mobilní liště ukazují pojišťovnu, na záložce Nemocnice nemocnici
    const hospMode = isHospTab() && HOSPS[state.hosp];
    const code = hospMode ? "" : state.ins.length === 3 ? state.ins : "";
    const name = hospMode ? HOSPS[state.hosp].short : shortName(state.ins);
    document.querySelector(".side-ins-l").textContent = hospMode ? "Nemocnice" : "Pojišťovna";
    document.getElementById("sideIns").setAttribute("aria-label", hospMode ? "Změnit nemocnici" : "Změnit pojišťovnu");
    topIns.setAttribute("aria-label", hospMode ? "Změnit nemocnici" : "Změnit pojišťovnu");
    insMenu.setAttribute("aria-label", hospMode ? "Nemocnice" : "Pojišťovna");
    [["sideInsCode", "sideInsName"], ["topInsCode", "topInsName"]].forEach(([c, n]) => {
      document.getElementById(c).textContent = code;
      document.getElementById(c).hidden = !code;
      document.getElementById(n).textContent = name;
    });
    const on = chipsEl.querySelector(".ins-chip.on");
    if (on && chipsEl.scrollWidth > chipsEl.clientWidth) {
      const l = on.offsetLeft - chipsEl.offsetLeft, r = l + on.offsetWidth;
      if (l < chipsEl.scrollLeft || r > chipsEl.scrollLeft + chipsEl.clientWidth) chipsEl.scrollLeft = l - 24;
    }
  }
  // tlačítka „Změnit“ v sidebaru a v mobilní liště: vyjet nahoru k čipům
  function goPicker() {
    closeNav();
    window.scrollTo({ top: 0, behavior: reduceMotionPick ? "auto" : "smooth" });
    const pk = document.getElementById(isHospTab() ? "hospPicker" : "insPicker");
    const on = pk.querySelector(".ins-chip.on");
    if (on) setTimeout(() => on.focus({ preventScroll: true }), 250);
    pk.classList.remove("flash"); void pk.offsetWidth; pk.classList.add("flash");
  }
  const reduceMotionPick = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // karta v sidebaru se ukáže, až když hlavní výběr pod nadpisem odjede z obrazovky
  const pickerSeen = new Map();
  document.getElementById("pojistovny").addEventListener("click", (e) => {
    const r = e.target.closest("tr.pick[data-ins]");
    if (r) pickIns(r.dataset.ins);
  });
  function syncSideIns() {
    const seen = [...pickerSeen.values()].some(Boolean);
    document.body.classList.toggle("picker-in-view", seen);
    if (seen && !sideMenu.hidden) setMenu(sideIns, sideMenu, false);
  }
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => pickerSeen.set(en.target.id, en.isIntersecting));
      syncSideIns();
    });
    ["insPicker", "hospPicker"].forEach((id) => io.observe(document.getElementById(id)));
  }

  // mobilní lišta: tlačítko vpravo nahoře otevře seznam pojišťoven
  const topIns = document.getElementById("topIns");
  const insMenu = document.getElementById("insMenu");
  // seznam pojišťoven (nebo nemocnic) pro rozbalovací menu: v mobilní liště i u karty v sidebaru
  function menuHTML() {
    if (isHospTab()) return Object.values(HOSPS).map((x) =>
      `<button type="button" role="option" data-pick="${x.key}" aria-selected="${x.key === state.hosp}"><span class="nm"><b>${x.short}</b><small>${x.name}</small></span></button>`).join("");
    return ["ALL", "SZP", ...D.insurers].map((i, n) =>
      (n === 2 ? '<div class="ins-menu-sep" role="separator"></div>' : "") +
      `<button type="button" role="option" data-pick="${i}" aria-selected="${i === state.ins}"><span class="ins-code${i.length === 3 ? "" : " agg"}">${i.length === 3 ? i : i === "ALL" ? "Σ" : "ZP"}</span><span class="nm"><b>${shortName(i)}</b>${i.length === 3 ? "" : `<small>${subName(i)}</small>`}</span></button>`).join("");
  }
  const sideIns = document.getElementById("sideIns"), sideMenu = document.getElementById("sideMenu");
  const MENUS = [[topIns, insMenu], [sideIns, sideMenu]];
  function setMenu(btn, menu, open) {
    if (open) { MENUS.forEach(([b, m]) => m !== menu && setMenu(b, m, false)); menu.innerHTML = menuHTML(); }
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) (menu.querySelector('[aria-selected="true"]') || menu.querySelector("[data-pick]")).focus();
  }
  const setInsMenu = (open) => setMenu(topIns, insMenu, open);
  MENUS.forEach(([btn, menu]) => {
    btn.addEventListener("click", (e) => { e.stopPropagation(); setMenu(btn, menu, menu.hidden); });
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-pick]");
      if (!b) return;
      setMenu(btn, menu, false); btn.focus();
      if (isHospTab()) pickHosp(b.dataset.pick); else pickIns(b.dataset.pick);
    });
    menu.addEventListener("keydown", (e) => {
      const items = [...menu.querySelectorAll("[data-pick]")];
      const k = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); items[(k + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
      } else if (e.key === "Escape") { e.stopPropagation(); setMenu(btn, menu, false); btn.focus(); }
    });
  });
  document.addEventListener("click", (e) => MENUS.forEach(([b, m]) => { if (!m.hidden && !m.contains(e.target)) setMenu(b, m, false); }));

  // ------------------------------------------------------------ výsuvné menu (úzké obrazovky)
  const menuBtn = document.getElementById("menuBtn");
  const sidebar = document.getElementById("sidebar");
  const narrow = window.matchMedia("(max-width: 900px)");
  // zavřené výsuvné menu nesmí jít ani klávesnicí ani čtečkou (inert)
  function syncInert() { sidebar.inert = narrow.matches && !document.body.classList.contains("nav-open"); }
  function setNav(open, focusBack) {
    document.body.classList.toggle("nav-open", open);
    if (menuBtn) menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    syncInert();
    if (open) (sidebar.querySelector("#tabs button.active") || sidebar.querySelector("#tabs button")).focus();
    else if (focusBack && menuBtn && narrow.matches) menuBtn.focus();
  }
  function closeNav(focusBack) { if (document.body.classList.contains("nav-open")) setNav(false, focusBack); }
  if (menuBtn) menuBtn.addEventListener("click", () => setNav(!document.body.classList.contains("nav-open")));
  document.getElementById("scrim").addEventListener("click", () => closeNav(true));
  // logo = na úvod: záložka Pojišťovny, nahoru, na mobilu zavřít menu (Ctrl/⌘ + klik otevře novou kartu)
  document.querySelectorAll(".home-link").forEach((a) => a.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    closeNav(false);
    showTab("prehled");
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeNav(true); });
  if (narrow.addEventListener) narrow.addEventListener("change", () => { if (!narrow.matches) closeNav(); syncInert(); });
  syncInert();

  // přepnutí záložky; adresa nese #záložku, takže funguje tlačítko Zpět i sdílení odkazu
  const TAB_IDS = [...document.querySelectorAll("#tabs button")].map((x) => x.dataset.tab);
  function activateTab(id, opts) {
    const b = document.querySelector(`#tabs button[data-tab="${id}"]`);
    if (!b) return;
    const changed = !b.classList.contains("active");
    document.querySelectorAll("#tabs button").forEach((x) => {
      x.classList.toggle("active", x === b);
      if (x === b) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current");
    });
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === id));
    // na záložce AI asistent se PDF neexportuje (chat není zpráva)
    const pdfEx = document.getElementById("pdfExport");
    if (pdfEx) pdfEx.hidden = id === "ai";
    const pt = document.getElementById("pageTitle");
    if (pt) pt.textContent = b.querySelector(".lbl") ? b.querySelector(".lbl").textContent : b.textContent;
    document.title = (id === "prehled" ? "" : pt.textContent + " · ") + "Simulátor dopadů úhradové vyhlášky · tým Banán";
    if (opts && opts.push && changed) {
      history.pushState({ tab: id }, "", id === "prehled" ? location.pathname + location.search : "#" + id);
    }
    if (changed && !(opts && opts.keepScroll)) window.scrollTo(0, 0);
    render();
    updBar();
  }
  document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => {
    closeNav(true);
    activateTab(b.dataset.tab, { push: true });
  }));
  window.addEventListener("popstate", () => {
    const h = location.hash.slice(1);
    activateTab(h.startsWith("scenar=") ? "scenare" : TAB_IDS.includes(h) ? h : "prehled");
    window.scrollTo(0, 0);
  });

  // ------------------------------------------------------------ animace čísel
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const prevNum = {};
  // plynule přepočítá číslo z poslední zobrazené hodnoty na novou
  function countTo(el, key, to, fmt, from0) {
    if (!el) return;
    const from = key in prevNum ? prevNum[key] : from0;
    prevNum[key] = to;
    if (reduceMotion || from == null || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 550;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    el.textContent = fmt(from);
    requestAnimationFrame(step);
  }

  // scénáře
  const gs = document.getElementById("groupSliders");
  GROUPS.forEach((g) => {
    const id = "g_" + GROUPS.indexOf(g);
    gs.insertAdjacentHTML("beforeend", `<label class="row" data-group="${g}"${["Nemocnice", "Centrové léky"].includes(g) ? " data-hosp" : ""}><span class="gname">${g}</span> <span class="val" id="${id}v">0 p. b.</span><span class="field-note gnote" id="${id}n"></span><input type="range" id="${id}" min="-5" max="5" step="0.1" value="0"><span class="impact" id="${id}i"></span></label>`);
  });
  GROUPS.forEach((g, n) => {
    const el = document.getElementById("g_" + n);
    el.oninput = () => { state.opt.groupAdjPct[g] = +el.value; document.getElementById("g_" + n + "v").textContent = pct(+el.value).replace("%", "p. b."); render(); };
  });
  // ruční změna ovládání ruší označení připraveného scénáře
  ["input", "change"].forEach((ev) => document.querySelector("#scenare .scen-controls").addEventListener(ev, () => { state.preset = null; }, true));

  // přepínač výchozího základu: tlačítka nastavují skrytý select #baseMode
  const baseSel = document.getElementById("baseMode");
  document.getElementById("baseModeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (!b || baseSel.value === b.dataset.v) return;
    baseSel.value = b.dataset.v;
    baseSel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const BASE_LINE = {
    os: "Rozpočet pojišťoven 2026 opravený na očekávanou skutečnost. Stejně počítá ministerstvo.",
    zpp: "Rozpočet pojišťoven 2026 tak, jak ho schválily, bez opravy.",
    own: "Skutečnost 2025 z výročních zpráv × vyhláška 2026, bez plánů pojišťoven.",
  };
  function paintSegmented() {
    document.querySelectorAll("#baseModeSeg [data-v]").forEach((b) => {
      const on = b.dataset.v === baseSel.value;
      b.classList.toggle("on", on); b.setAttribute("aria-checked", on);
    });
    document.getElementById("baseModeLine").textContent = BASE_LINE[baseSel.value] || "";
  }

  // připravené scénáře
  const SENS = D.mz[Y0].sensitivity;
  const PRESETS = [
    { id: "vyhlaska", name: "Podle vyhlášky", desc: "Výchozí prognóza MZ bez úprav", sc: {} },
    { id: "rizika", name: "Naplní se rizika", desc: "Všechna rizika z citlivostní analýzy MZ", sc: { sensitivity: SENS.filter((s) => s.value < 0).map((s) => s.id) } },
    { id: "prilezitosti", name: "Vyjdou příležitosti", desc: "Všechny příležitosti z citlivostní analýzy MZ", sc: { sensitivity: SENS.filter((s) => s.value > 0).map((s) => s.id) } },
    { id: "nemocnice", name: "Dražší nemocnice", desc: "Úhrady nemocnicím rostou o 1 p. b. rychleji", sc: { groupAdj: [{ group: "Nemocnice", pp: 1 }] } },
    { id: "prijmy", name: "Slabší výběr pojistného", desc: `Příjmy ${Y0} o 2 % pod predikcí MZ`, sc: { incomeAdjPct: -2 } },
  ].filter((p) => !p.sc.groupAdj || p.sc.groupAdj.every((g) => GROUPS.includes(g.group)));
  state.preset = "vyhlaska";
  // předvolby pro scénář nemocnice: mění jen růst úhrad nemocnic a centrových léků
  const PRESETS_H = [
    { id: "vyhlaska", name: "Podle vyhlášky", desc: "Úhrady rostou přesně podle ÚV", sc: {} },
    { id: "h_nem_up", name: "Štědřejší vyhláška", desc: "Akutní péče v nemocnicích +1 p. b.", sc: { groupAdj: [{ group: "Nemocnice", pp: 1 }] } },
    { id: "h_nem_down", name: "Úspornější vyhláška", desc: "Akutní péče v nemocnicích −1 p. b.", sc: { groupAdj: [{ group: "Nemocnice", pp: -1 }] } },
    { id: "h_cl_up", name: "Dražší centrová léčba", desc: "Centrové léky +3 p. b. (nové léky)", sc: { groupAdj: [{ group: "Centrové léky", pp: 3 }] } },
    { id: "h_both", name: "Nemocnice i léky rostou", desc: "Akutní péče +1 p. b., centrové léky +2 p. b.", sc: { groupAdj: [{ group: "Nemocnice", pp: 1 }, { group: "Centrové léky", pp: 2 }] } },
  ].filter((p) => !p.sc.groupAdj || p.sc.groupAdj.every((g) => GROUPS.includes(g.group)));
  const activePresets = () => (isHospTab() ? PRESETS_H : PRESETS);
  document.getElementById("scenModeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b || b.dataset.mode === state.scenMode) return;
    state.scenMode = b.dataset.mode;
    if (!activePresets().some((p) => p.id === state.preset)) state.preset = null;
    render();
  });
  document.getElementById("presets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]");
    if (!b) return;
    const p = activePresets().find((x) => x.id === b.dataset.preset);
    applyScenario(Object.assign({ ins: state.ins }, p.sc));
    state.preset = p.id;
    render();
  });
  // odkazy mezi záložkami (tlačítka s data-go)
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    // tlačítko z Nemocnic otevře scénář pro nemocnici (vybraná nemocnice zůstane)
    if (b.dataset.scen === "hosp" || b.dataset.scen === "ins") {
      state.scenMode = b.dataset.scen;
      if (!activePresets().some((p) => p.id === state.preset)) state.preset = null;
    }
    showTab(b.dataset.go);
  });
  const sl = document.getElementById("sensList");
  D.mz[Y0].sensitivity.forEach((s) => {
    sl.insertAdjacentHTML("beforeend", `<div class="sens"><label><input type="checkbox" data-s="${s.id}"> ${s.label}</label><span class="${cls(s.value)}">${s.value > 0 ? "+" : ""}${nf(1).format(s.value / 1e6)} mld.</span></div>`);
  });
  sl.querySelectorAll("input").forEach((c) => (c.onchange = () => { state.opt.sensitivity[c.dataset.s] = c.checked; render(); }));
  const bind = (id, fn) => { document.getElementById(id).oninput = document.getElementById(id).onchange = (e) => { fn(e.target); render(); }; };
  bind("baseMode", (e) => (state.opt.baseMode = e.value));
  bind("incAdj", (e) => { state.opt.incomeAdjPct = +e.value; document.getElementById("incVal").textContent = pct(+e.value); });
  // Výhled: posuvník růstu nákladů. Výchozí poloha = průměrný růst podle ÚV (celý systém); rozsah ±3 p. b.
  // kolem něj, aby byl posun vidět. Pohnutím posuvníku se volba „jako ÚV“ sama vypne.
  const mzTot = D.mz[Y0].total, UV_PCT = Math.round((mzTot[1] / mzTot[0] - 1) * 1000) / 10;
  const outCostEl = document.getElementById("outCost");
  outCostEl.min = Math.max(0, Math.floor(UV_PCT) - 3); outCostEl.max = Math.ceil(UV_PCT) + 3; outCostEl.step = 0.1;
  outCostEl.value = UV_PCT; outCostEl.dataset.zero = UV_PCT;
  document.getElementById("outScale").innerHTML = `<span>${nf(0).format(+outCostEl.min)} %</span><span>${nf(0).format(+outCostEl.max)} %</span>`;
  bind("outCost", (e) => {
    state.opt.outlookCostPct = +e.value;
    document.getElementById("outCostUseMz").checked = false;
    updOut();
  });
  bind("outCostUseMz", (e) => {
    state.opt.outlookCostPct = e.checked ? null : +outCostEl.value;
    if (e.checked) outCostEl.value = UV_PCT;
    updOut();
  });
  updOut();
  bind("outInc", (e) => { state.opt.outlookIncomeAdjPct = +e.value; document.getElementById("outIncVal").textContent = pct(+e.value).replace("%", "p. b."); });
  function updOut() {
    const v = state.opt.outlookCostPct;
    document.getElementById("outVal").textContent = v == null ? `jako ÚV ${Y0} (≈ ${nf(1).format(UV_PCT)} % ročně)` : `${nf(1).format(v)} % ročně`;
    // dopad na saldo posledního roku výhledu proti růstu podle ÚV
    const el = document.getElementById("outImp");
    if (v == null) { el.textContent = ""; return; }
    const a = M.forecast(state.ins, Object.assign({}, state.opt, { outlookCostPct: null })).outlook[1].saldo;
    const b = M.forecast(state.ins, state.opt).outlook[1].saldo;
    el.textContent = `saldo ${Yp2}: ${bn(a, 2)} → ${bn(b, 2)}`;
    el.className = "impact " + (b - a >= 0 ? "pos" : "neg");
  }
  document.getElementById("reset").onclick = () => {
    state.hop = {};
    state.hsrc = { ...state.hsrc, acute: null, cl: null, cap: 0 };
    state.opt = JSON.parse(JSON.stringify(M.DEFAULTS));
    syncControls();
    state.preset = "vyhlaska";
    render();
  };

  // ovládací prvky na záložce Scénáře podle state.opt
  function syncControls() {
    const o = state.opt;
    sel.value = state.ins;
    baseSel.value = o.baseMode || "os";
    document.getElementById("incAdj").value = o.incomeAdjPct || 0;
    document.getElementById("incVal").textContent = pct(o.incomeAdjPct || 0);
    GROUPS.forEach((g, n) => {
      const v = (o.groupAdjPct || {})[g] || 0;
      document.getElementById("g_" + n).value = v;
      document.getElementById("g_" + n + "v").textContent = pct(v).replace("%", "p. b.");
    });
    document.querySelectorAll("#sensList input").forEach((c) => (c.checked = !!(o.sensitivity || {})[c.dataset.s]));
    document.getElementById("outCostUseMz").checked = o.outlookCostPct == null;
    document.getElementById("outCost").value = o.outlookCostPct == null ? UV_PCT : o.outlookCostPct;
    updOut();
    document.getElementById("outInc").value = o.outlookIncomeAdjPct || 0;
    document.getElementById("outIncVal").textContent = pct(o.outlookIncomeAdjPct || 0).replace("%", "p. b.");
  }

  // ------------------------------------------------------------ odkaz na scénář
  // v adrese je jen to, co se liší od výchozího nastavení
  function scenarioToHash() {
    const o = state.opt, c = { i: state.ins };
    if (o.baseMode && o.baseMode !== "os") c.b = o.baseMode;
    if (o.incomeAdjPct) c.ia = o.incomeAdjPct;
    const g = Object.entries(o.groupAdjPct || {}).filter(([, v]) => v);
    if (g.length) c.g = Object.fromEntries(g);
    const s = Object.keys(o.sensitivity || {}).filter((k) => o.sensitivity[k]);
    if (s.length) c.s = s;
    if (o.outlookCostPct != null) c.oc = o.outlookCostPct;
    if (o.outlookIncomeAdjPct) c.oi = o.outlookIncomeAdjPct;
    if (state.preset) c.p = state.preset;
    if (state.scenMode === "hosp") { c.m = "h"; c.h = state.hosp; }
    return "#scenar=" + encodeURIComponent(JSON.stringify(c));
  }
  function scenarioFromHash() {
    if (!location.hash.startsWith("#scenar=")) return false;
    try {
      const c = JSON.parse(decodeURIComponent(location.hash.slice(8)));
      const o = JSON.parse(JSON.stringify(M.DEFAULTS));
      o.baseMode = ["zpp", "own"].includes(c.b) ? c.b : "os";
      o.incomeAdjPct = +c.ia || 0;
      Object.entries(c.g || {}).forEach(([k, v]) => { if (GROUPS.includes(k)) o.groupAdjPct[k] = +v; });
      (c.s || []).forEach((id) => { if (SENS.some((x) => x.id === id)) o.sensitivity[id] = true; });
      o.outlookCostPct = c.oc == null ? null : +c.oc;
      o.outlookIncomeAdjPct = +c.oi || 0;
      if (c.i && (c.i === "ALL" || c.i === "SZP" || D.insurers.includes(c.i))) state.ins = c.i;
      if (c.m === "h") { state.scenMode = "hosp"; if (c.h && (window.HOSPITALS || {})[c.h]) state.hosp = c.h; }
      state.opt = o;
      state.preset = [...PRESETS, ...PRESETS_H].some((p) => p.id === c.p) ? c.p : null;
      return true;
    } catch (e) { return false; }
  }
  document.getElementById("share").onclick = async () => {
    const url = location.origin + location.pathname + scenarioToHash();
    history.replaceState(null, "", url);
    const msg = document.getElementById("shareMsg");
    try { await navigator.clipboard.writeText(url); msg.textContent = "Odkaz je zkopírovaný."; }
    catch (e) { msg.textContent = "Odkaz je v adresním řádku prohlížeče."; }
    clearTimeout(msg._t); msg._t = setTimeout(() => (msg.textContent = ""), 3500);
  };

  // ------------------------------------------------------------ přepínač vzhledu (patička)
  function paintLook() {
    const look = document.documentElement.dataset.look === "plain" ? "plain" : "banana";
    document.querySelectorAll(".look-switch [data-look]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.look === look));
  }
  document.querySelector(".look-switch").addEventListener("click", (e) => {
    const b = e.target.closest("[data-look]");
    if (!b) return;
    if (b.dataset.look === "plain") document.documentElement.dataset.look = "plain";
    else delete document.documentElement.dataset.look;
    try { localStorage.setItem("look", b.dataset.look); } catch (err) { /* bez úložiště se volba nepamatuje */ }
    paintLook();
  });
  paintLook();

  // ------------------------------------------------------------ lišta se saldem (mobil)
  const resultCard = document.getElementById("resultCard"), bar = document.getElementById("scenBar");
  let resultVisible = true;
  function updBar() {
    const show = document.getElementById("scenare").classList.contains("active") && !resultVisible;
    bar.classList.toggle("show", show); bar.setAttribute("aria-hidden", !show);
  }
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { resultVisible = e.isIntersecting; updBar(); }).observe(resultCard);
  document.getElementById("scenBarGo").onclick = () => resultCard.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });

  // ------------------------------------------------------------ přehled
  function kpi(label, value, delta, deltaCls, variant, extra) {
    return `<div class="kpi ${variant || ""}"><div class="l">${label}</div><div class="v">${value}</div><div class="d ${deltaCls || ""}">${delta || ""}</div>${extra || ""}</div>`;
  }
  // mini graf vývoje v dlaždici KPI; od indexu "from" dál (výhled) čárkovaně
  function spark(vals, from) {
    const w = 120, h = 30, p = 3, lo = Math.min(...vals), hi = Math.max(...vals), k = hi - lo || 1;
    const y = (v) => (h - p - ((v - lo) / k) * (h - 2 * p)).toFixed(1);
    const pt = vals.map((v, i) => [(p + (i * (w - 2 * p)) / (vals.length - 1)).toFixed(1), y(v)]);
    const path = (a) => a.map((q, i) => (i ? "L" : "M") + q[0] + " " + q[1]).join("");
    const cut = from == null ? pt.length : from + 1;
    const last = pt[pt.length - 1];
    const zero = lo < 0 && hi > 0 ? `<line class="sp-zero" x1="0" x2="${w}" y1="${y(0)}" y2="${y(0)}"/>` : "";
    const out = cut < pt.length ? `<path class="sp-line sp-out" d="${path(pt.slice(cut - 1))}"/>` : "";
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${zero}<path class="sp-line" d="${path(pt.slice(0, cut))}"/>${out}<circle class="sp-dot" cx="${last[0]}" cy="${last[1]}" r="2.6"/></svg>`;
  }
  // pásmo neistoty jako škála: kde leží saldo, rozpětí a nula
  function rangeBar(b, v) {
    const lo = Math.min(b.lo, 0), hi = Math.max(b.hi, 0), pad = (hi - lo) * 0.12 || 1;
    const x = (n) => (((n - lo + pad) / (hi - lo + 2 * pad)) * 100).toFixed(2) + "%";
    return `<div class="range" aria-hidden="true"><div class="range-track"><span class="range-band" style="left:${x(b.lo)};right:calc(100% - ${x(b.hi)})"></span><span class="range-zero" style="left:${x(0)}"><i>0</i></span><span class="range-dot" style="left:${x(v)}"></span></div><div class="range-scale"><span style="left:${x(b.lo)}">${sgn(b.lo)}</span><span style="left:${x(b.hi)}">${sgn(b.hi)}</span></div></div>`;
  }
  // pásmo neistoty salda (MODEL.forecast -> band): "−1,37 až +0,04 mld. Kč"
  const sgn = (v, d = 2) => (v > 0 ? "+" : "") + nf(d).format(v / 1e6);
  const rng = (b, d = 2) => `${sgn(b.lo, d)} až ${sgn(b.hi, d)} mld. Kč`;
  // je výsledek jistý i při typické chybě modelu?
  const bandVerdict = (b) => b.hi < 0 ? "I při typické chybě modelu skončí v deficitu."
    : b.lo > 0 ? "I při typické chybě modelu skončí v přebytku."
    : "Při přesnosti modelu nelze vyloučit deficit ani přebytek.";
  // "−0,67 mld. Kč" -> číslo velkým písmem, jednotka menším
  const bigNum = (v, d) => `<span id="heroNum">${nf(d).format(v / 1e6)}</span><span class="unit">mld. Kč</span>`;
  // rozdělí text po slovech na řádky o nejvýš `width` znacích; víc než `lines` řádků zkrátí „…“
  function wrapLabel(text, width, lines) {
    const out = [];
    let cur = "";
    String(text).split(/\s+/).forEach((w) => {
      if (cur && (cur + " " + w).length > width) {
        // jednopísmenná předložka (v, k, s, z…) nezůstane na konci řádku
        const m = cur.match(/^(.*\S)\s+([aikosuvzAIKOSUVZ])$/);
        if (m) { out.push(m[1]); cur = m[2] + " " + w; } else { out.push(cur); cur = w; }
      } else cur = cur ? cur + " " + w : w;
    });
    if (cur) out.push(cur);
    if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, "") + "…"; }
    return out.length > 1 ? out : out[0];
  }
  function renderOverview() {
    const s = M.series(state.ins, state.opt);
    const y26 = s[2], y27 = s[3];
    const f = M.forecast(state.ins, state.opt);
    const share = (y27.saldo / y27.income) * 100;
    const drivers = M.SEG.map((k) => ({ k, d: f.seg[k] - D.costs[KP.plan1][state.ins].seg[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 10);
    const top = drivers[0];
    const gap = bn(Math.abs(y27.saldo), 2);
    // podmět a shoda slovesa: "Celý systém vybere" / "Zaměstnanecké pojišťovny vyberou"
    const who = state.ins === "ALL" ? "Celý systém" : state.ins === "SZP" ? "Zaměstnanecké pojišťovny" : insName(state.ins);
    const collect = state.ins === "SZP" ? "vyberou" : "vybere";
    const verdict = y27.saldo < 0
      ? `${who} v roce ${Y0} podle vyhlášky <b>utratí o ${gap} víc, než ${collect}</b> (${nf(1).format(Math.abs(share))} % příjmů).`
      : `${who} v roce ${Y0} podle vyhlášky <b>${collect} o ${gap} víc, než utratí</b> (${nf(1).format(share)} % příjmů).`;
    const gH = growth(y27.health, y26.health);
    document.getElementById("hero").innerHTML = `
      <div>
        <div class="eyebrow"><span class="status ${f.band.hi < 0 ? "neg" : f.band.lo > 0 ? "pos" : "unsure"}">${f.band.hi < 0 ? "Deficit" : f.band.lo > 0 ? "Přebytek" : "Na hraně"}</span>Saldo ${Y0} · ${insName(state.ins)}</div>
        <div class="big ${cls(y27.saldo)}">${bigNum(y27.saldo, 2)}</div>
        ${rangeBar(f.band, y27.saldo)}
        <p class="band-note" title="Typická chyba modelu na minulých letech: náklady ±${nf(1).format(f.band.costPct)} %, příjmy ±${nf(1).format(f.band.incPct)} %. Podrobně v Metodice.">Rozpětí podle minulých chyb modelu: <b>${rng(f.band)}</b>. ${bandVerdict(f.band)}</p>
        <p class="verdict">${verdict} Náklady na péči ${gH >= 0 ? "porostou" : "klesnou"} o ${nf(1).format(Math.abs(gH))} %, nejvíc ${top.d >= 0 ? "přidá" : "ušetří"} ${shortSeg(top.k).toLowerCase()} (${top.d >= 0 ? "+" : ""}${mil(top.d)} mil. Kč).</p>
        <div class="hero-actions">
          <button class="btn-light" data-go="scenare" data-scen="ins">Zkusit scénář →</button>
          <button class="btn-ghost" data-go="pojistovny">Porovnat pojišťovny</button>
        </div>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><div class="l">Náklady na zdr. služby ${Y0}</div><div class="v">${bn(y27.health)}</div><div class="d">${pct(growth(y27.health, y26.health))} proti plánu ${Ym1}</div></div>
        <div class="hero-stat"><div class="l">Příjmy ${Y0}</div><div class="v">${bn(y27.income)}</div><div class="d">${pct(growth(y27.income, y26.income))} proti plánu ${Ym1}</div></div>
      </div>`;
    countTo(document.getElementById("heroNum"), "hero", y27.saldo, (v) => nf(2).format(v / 1e6), 0);
    document.getElementById("kpis").innerHTML = [
      kpi(`Saldo ${Ym1} (plán ZPP)`, `<span class="${cls(y26.saldo)}">${bn(y26.saldo, 2)}</span>`, `výchozí stav · vývoj ${s[0].year}–${Ym1}`, "", "", spark(s.slice(0, 3).map((p) => p.saldo))),
      kpi(`Náklady na pojištěnce ${Y0}`, nf(0).format((y27.health * 1000) / y27.insured) + " Kč", `${nf(0).format(y27.insured)} pojištěnců`, "", "", spark(s.map((p) => p.health / p.insured), 3)),
      kpi(`Výhled saldo ${Yp2}`, `<span class="${cls(s[5].saldo)}">${bn(s[5].saldo, 1)}</span>`, `model, ne vyhláška · rozpětí ${rng(s[5].band, 1)}`, "warn", "", spark(s.map((p) => p.saldo), 3)),
    ].join("");

    // roky výhledu (model, ne vyhláška) jsou světlejší
    const outl = (c) => s.map((p) => (+p.year > T ? alpha(c, 0.4) : c));
    chart("chTime", {
      data: {
        labels: s.map((p) => [p.year, p.kind]),
        datasets: [
          { type: "bar", label: "Příjmy", data: s.map((p) => p.income / 1e6), backgroundColor: outl(C.green), order: 2 },
          { type: "bar", label: "Náklady na zdr. služby", data: s.map((p) => p.health / 1e6), backgroundColor: outl(C.accent), order: 2 },
          { type: "bar", label: "Ostatní čerpání (fondy)", data: s.map((p) => p.other / 1e6), backgroundColor: outl(C.gray), order: 2 },
          { type: "line", label: "Saldo", data: s.map((p) => p.saldo / 1e6), borderColor: C.ink, pointBorderColor: C.ink, yAxisID: "y2", order: 1 },
          // pásmo neistoty salda od cílového roku: spodní hrana + horní hrana vyplněná k ní
          { type: "line", label: "", bandEdge: true, data: s.map((p) => (p.band ? p.band.lo / 1e6 : null)), borderWidth: 0, pointRadius: 0, pointHitRadius: 0, fill: false, yAxisID: "y2", order: 0 },
          { type: "line", label: "Rozpětí salda (chyba modelu)", bandEdge: true, data: s.map((p) => (p.band ? p.band.hi / 1e6 : null)), borderWidth: 0, pointRadius: 0, pointHitRadius: 0, fill: "-1", backgroundColor: alpha(C.ink, 0.12), yAxisID: "y2", order: 0 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        datasets: { bar: { categoryPercentage: 0.7, barPercentage: 0.85 } },
        scales: { y: { title: { display: true, text: "mld. Kč" } }, y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "saldo mld. Kč" } } },
        plugins: {
          legend: { labels: { filter: (it) => it.text !== "" } },
          tooltip: {
            filter: (c) => !(c.dataset.bandEdge && (c.raw == null || c.dataset.label === "")),
            callbacks: {
              title: (it) => it[0].label.replace(",", " · "),
              label: (c) => c.dataset.bandEdge ? ` Rozpětí salda: ${rng(s[c.dataIndex].band)}` : ` ${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč`,
            },
          },
        },
      },
    });

    // nadpisy grafů říkají závěr, ne jen název ukazatele
    const s29 = s[5].saldo, d29 = s29 - y27.saldo;
    // změna menší než 0,5 % příjmů (aspoň 50 mil. Kč) je v šumu modelu: neříkat „zhorší / zlepší“
    document.getElementById("timeTitle").textContent = Math.abs(d29) < Math.max(5e4, 0.005 * Math.abs(y27.income))
      ? `Do roku ${Yp2} zůstane saldo zhruba stejné, kolem ${bn(s29, 1)}`
      : `Do roku ${Yp2} se saldo ${d29 > 0 ? "zlepší" : "zhorší"} na ${bn(s29, 2)}`;
    renderBridge(y26, y27, f);
    document.getElementById("driversTitle").textContent = `Nejvíc ${top.d >= 0 ? "přidá" : "ušetří"} ${shortSeg(top.k).toLowerCase()}: ${top.d >= 0 ? "+" : ""}${mil(top.d)} mil. Kč`;

    chart("chDrivers", {
      type: "bar",
      data: { labels: drivers.map((x) => segName(x.k)), datasets: [{ label: `Změna ${Y0} vs plán ${Ym1} (mil. Kč)`, data: drivers.map((x) => x.d / 1e3), backgroundColor: drivers.map((x) => (x.d >= 0 ? C.accent : C.green)), barPercentage: 0.7 }] },
      options: {
        indexAxis: "y", maintainAspectRatio: false,
        // dlouhý název segmentu se zalomí na dva řádky (po slovech), místo aby se usekl
        scales: { y: { ticks: { autoSkip: false, callback(v) { return wrapLabel(this.getLabelForValue(v), 26, 2); } } } },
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

  // mostík: saldo plánu 2026 -> příjmy, náklady po skupinách, fondy -> saldo 2027
  function renderBridge(y26, y27, f) {
    const groups = GROUPS.map((g) => ({
      t: g, v: -SEGS.filter((x) => x.group === g).reduce((a, x) => a + (y27.seg[x.key] || 0) - (y26.seg[x.key] || 0), 0),
    })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const steps = [{ t: "Příjmy", v: y27.income - y26.income }, ...groups.slice(0, 5)];
    const rest = groups.slice(5).reduce((a, g) => a + g.v, 0);
    if (Math.abs(rest) >= 500) steps.push({ t: "Ostatní skupiny péče", v: rest });
    steps.push({ t: "Fondy a provoz", v: -(y27.other - y26.other) });
    if (Math.abs(f.sens) >= 500) steps.push({ t: "Rizika a příležitosti", v: f.sens });
    const resid = y27.saldo - y26.saldo - steps.reduce((a, s) => a + s.v, 0);
    if (Math.abs(resid) >= 500) steps.push({ t: "Ostatní vlivy", v: resid });

    const rows = [{ t: `Saldo ${Ym1} (plán)`, a: 0, b: y26.saldo, total: true }];
    let run = y26.saldo;
    steps.forEach((s) => { rows.push({ t: s.t, a: run, b: run + s.v, v: s.v }); run += s.v; });
    rows.push({ t: `Saldo ${Y0}`, a: 0, b: y27.saldo, total: true });

    const dS = y27.saldo - y26.saldo;
    const top = steps.filter((s) => (dS >= 0 ? s.v > 0 : s.v < 0)).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0];
    const why = (s) => {
      const up = s.v > 0;
      if (s.t === "Příjmy") return up ? "hlavně díky vyšším příjmům" : "hlavně kvůli nižším příjmům";
      if (s.t === "Fondy a provoz") return up ? "hlavně díky nižším výdajům fondů" : "hlavně kvůli vyšším výdajům fondů";
      if (s.t === "Rizika a příležitosti") return up ? "hlavně díky příležitostem z analýzy MZ" : "hlavně kvůli rizikům z analýzy MZ";
      if (s.t === "Ostatní vlivy" || s.t === "Ostatní skupiny péče") return "";
      return up ? `hlavně díky úsporám – ${s.t}` : `hlavně kvůli růstu nákladů – ${s.t}`;
    };
    const reason = top ? why(top) : "";
    document.getElementById("bridgeTitle").textContent = Math.abs(dS) < 5e4
      ? `Saldo ${Y0} zůstane proti plánu ${Ym1} zhruba stejné`
      : `Saldo se proti plánu ${Ym1} ${dS > 0 ? "zlepší" : "zhorší"} o ${bn(Math.abs(dS), 2)}` + (reason ? `, ${reason}` : "");

    const signed = (v) => (v > 0 ? "+" : "") + nf(2).format(v / 1e6);
    // popisky hodnot přímo u sloupců
    const labels = {
      id: "bridgeLabels",
      afterDatasetsDraw(ch) {
        const { ctx } = ch, meta = ch.getDatasetMeta(0);
        ctx.save();
        ctx.font = `600 12px ${Chart.defaults.font.family}`;
        ctx.textBaseline = "middle";
        meta.data.forEach((bar, i) => {
          const r = rows[i], txt = r.total ? nf(2).format(r.b / 1e6) : signed(r.v);
          const right = Math.max(bar.x, bar.base);
          ctx.fillStyle = r.total ? C.ink : r.v >= 0 ? C.green : C.red;
          ctx.textAlign = "left";
          ctx.fillText(txt, right + 6, bar.y);
        });
        ctx.restore();
      },
    };
    chart("chBridge", {
      type: "bar",
      data: { labels: rows.map((r) => r.t), datasets: [{
        data: rows.map((r) => [r.a / 1e6, r.b / 1e6]),
        backgroundColor: rows.map((r) => (r.total ? C.ink : r.v >= 0 ? C.green : C.red)),
        borderRadius: 6, borderSkipped: false, barPercentage: 0.72, categoryPercentage: 0.9,
      }] },
      options: {
        indexAxis: "y", maintainAspectRatio: false, layout: { padding: { right: 56 } },
        scales: { x: { title: { display: true, text: "mld. Kč" } }, y: { ticks: { autoSkip: false, callback(v) { return wrapLabel(this.getLabelForValue(v), 26, 2); } } } }, // dlouhé popisky na dva řádky
        plugins: { legend: { display: false }, tooltip: { callbacks: {
          label: (c) => { const r = rows[c.dataIndex]; return " " + (r.total ? nf(2).format(r.b / 1e6) : signed(r.v)) + " mld. Kč"; },
        } } },
      },
      plugins: [labels],
    });
  }

  // ------------------------------------------------------------ struktury
  function renderStruct() {
    const chips = document.getElementById("groupChips");
    chips.innerHTML = [`<button data-g="" class="${state.group ? "" : "on"}">Vše</button>`, ...GROUPS.map((g) => `<button data-g="${g}" class="${state.group === g ? "on" : ""}">${g}</button>`)].join("");
    // výběr skupiny nahoře zároveň přepne graf na celou skupinu („Vše“ = všechny náklady)
    chips.querySelectorAll("button").forEach((b) => (b.onclick = () => { state.group = b.dataset.g || null; state.seg = state.group ? "g:" + state.group : "all"; renderStruct(); }));

    const s = M.series(state.ins, state.opt);
    const cols = s.slice(0, 4);
    // růst podle důvodové zprávy MZ (celý systém): odhad T / očekávaná skutečnost T−1, u skupin a celku ze součtu segmentů
    const mzSeg = D.mz[Y0].seg, dcT = (D.meta.decrees || {})[Y0] || {};
    const mzGrowth = (keys) => {
      const b = keys.reduce((a, k) => a + (mzSeg[k] ? mzSeg[k][0] : 0), 0), f = keys.reduce((a, k) => a + (mzSeg[k] ? mzSeg[k][1] : 0), 0);
      return b ? growth(f, b) : null;
    };
    // buňky "Růst dle MZ" a "Rozdíl" (p. b. = náš Δ % − růst MZ)
    const mzCells = (ours, keys, title) => {
      const m = mzGrowth(keys);
      if (m == null) return `<td>–</td><td>–</td>`;
      const diff = ours - m;
      return `<td${title ? ` title="${title}"` : ""}>${pct(m)}</td><td class="${Math.abs(diff) < 0.05 ? "" : Math.abs(diff) < 1 ? "warn" : "neg"}">${Math.abs(diff) < 0.05 ? "0,0" : (diff > 0 ? "+" : "") + nf(1).format(diff)}</td>`;
    };
    const mzSrc = `${dcT.name || "Důvodová zpráva k ÚV " + Y0}${dcT.tablePage ? ", str. " + dcT.tablePage : ""}`;
    // očekávaná skutečnost T−1 podle MZ a nezávislý odhad z dat (MODEL.ownEstimate), vloženo mezi plán a prognózu
    const oe = M.ownEstimate(state.ins);
    const sumK = (o, keys) => keys.reduce((a, k) => a + (o[k] || 0), 0);
    const estCells = (keys) => {
      if (!oe) return "";
      const m = sumK(oe.mzSeg, keys), e = sumK(oe.seg, keys), d = growth(e, m);
      return `<td>${mil(m)}</td><td class="own-est">${mil(e)}<div class="band-cell">${m ? (d > 0 ? "+" : "") + nf(1).format(d) + " % vs MZ" : ""}</div></td>`;
    };
    const valCells = (v, keys) => `${v.slice(0, 3).map((n) => `<td>${mil(n)}</td>`).join("")}${estCells(keys)}<td>${mil(v[3])}</td>`;
    const estHead = oe ? `<th title="${mzSrc}: plán pojišťovny ${Ym1} opravený MZ po segmentech na očekávanou skutečnost">${Ym1}<br><span class="ref">oček. skutečnost MZ</span></th>` +
      `<th class="own-est" title="Skutečnost ${oe.baseYear} (výroční zprávy) × indexy ÚV ${oe.indexYear} × (1 + ${nf(2).format(oe.biasPct)} %) – o tolik stejný postup podhodnotil test na roce ${oe.baseYear}">${Ym1}<br><span class="ref">nezávislý odhad</span></th>` : "";
    // ---------------- porovnání dvou sloupců (výchozí: prognóza T proti plánu T−1 = stejná čísla jako plná tabulka)
    const COLS = [
      { id: "a3", y: Ym3, kind: "skutečnost", v: (k) => s[0].seg[k] || 0 },
      { id: "a2", y: Ym2, kind: "skutečnost", v: (k) => s[1].seg[k] || 0 },
      { id: "plan", y: Ym1, kind: "plán ZPP", v: (k) => s[2].seg[k] || 0 },
      oe && { id: "os", y: Ym1, kind: "oček. skutečnost MZ", v: (k) => oe.mzSeg[k] || 0 },
      oe && { id: "own", y: Ym1, kind: "nezávislý odhad", v: (k) => oe.seg[k] || 0, cls: "own-est" },
      { id: "f", y: Y0, kind: s[3].kind, v: (k) => s[3].seg[k] || 0 },
      { id: "o1", y: Yp1, kind: "výhled (model)", v: (k) => s[4].seg[k] || 0 },
      { id: "o2", y: Yp2, kind: "výhled (model)", v: (k) => s[5].seg[k] || 0 },
    ].filter(Boolean);
    const PAIRS = [
      { a: "plan", b: "f", t: `${Y0} proti plánu ${Ym1}` },
      oe && { a: "os", b: "f", t: `${Y0} proti oček. skutečnosti (jako MZ)` },
      { a: "a3", b: "a2", t: `Skutečnost ${Ym2} proti ${Ym3}` },
      { a: "a2", b: "plan", t: `Plán ${Ym1} proti skutečnosti ${Ym2}` },
      oe && { a: "os", b: "own", t: `${Ym1}: nezávislý odhad proti MZ` },
      { a: "f", b: "o2", t: `Výhled ${Yp2} proti ${Y0}` },
    ].filter(Boolean);
    const colOf = (id) => COLS.find((c) => c.id === id);
    if (state.cmp !== "all" && !(state.cmp && colOf(state.cmp.a) && colOf(state.cmp.b))) state.cmp = { a: "plan", b: "f" };
    const cmpBox = document.getElementById("segCmp");
    const isPair = (p) => state.cmp !== "all" && state.cmp.a === p.a && state.cmp.b === p.b;
    const opts = (sel) => COLS.map((c) => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${c.y} ${c.kind}</option>`).join("");
    cmpBox.innerHTML = `<span class="cmp-l">Porovnat</span>` +
      PAIRS.map((p, n) => `<button type="button" data-p="${n}" class="${isPair(p) ? "on" : ""}">${p.t}</button>`).join("") +
      `<button type="button" data-p="all" class="${state.cmp === "all" ? "on" : ""}">Všechny roky</button>` +
      `<span class="cmp-own">${state.cmp === "all" ? "" : `<label>Od <select id="cmpA" data-pop>${opts(state.cmp.a)}</select></label><label>do <select id="cmpB" data-pop>${opts(state.cmp.b)}</select></label>`}</span>`;
    cmpBox.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => {
      state.cmp = b.dataset.p === "all" ? "all" : { a: PAIRS[+b.dataset.p].a, b: PAIRS[+b.dataset.p].b }; renderStruct();
    }));
    ["cmpA", "cmpB"].forEach((id) => { const el = document.getElementById(id); if (el) el.onchange = () => { state.cmp = { a: document.getElementById("cmpA").value, b: document.getElementById("cmpB").value }; renderStruct(); }; });

    let head, body = "";
    const groups = state.group ? [state.group] : GROUPS;
    if (state.cmp !== "all") {
      const A = colOf(state.cmp.a), B = colOf(state.cmp.b);
      const sumC = (c, keys) => keys.reduce((t, k) => t + c.v(k), 0);
      const allKeys = SEGS.map((x) => x.key), totB = sumC(B, allKeys);
      // růst podle MZ má smysl jen u prognózy T (MZ ho měří od očekávané skutečnosti T−1)
      const withMz = B.id === "f" && (A.id === "plan" || A.id === "os");
      const lbl = (c) => `${c.y}<br><span class="ref">${c.kind}</span>`;
      head = `<tr><th>Segment</th><th class="${A.cls || ""}">${lbl(A)}</th><th class="${B.cls || ""}">${lbl(B)}</th><th>Změna<br><span class="ref">mil. Kč</span></th><th>Změna<br><span class="ref">%</span></th>` +
        (withMz ? `<th title="${mzSrc}: odhad ${Y0} proti očekávané skutečnosti ${Ym1}, celý systém">Růst dle MZ<br><span class="ref">DZ ÚV ${Y0}</span></th><th title="Změna % minus růst podle MZ, v procentních bodech">Rozdíl<br><span class="ref">p. b.</span></th>` : "") +
        `<th>Podíl<br><span class="ref">${B.y} ${B.kind}</span></th></tr>`;
      const row = (cls0, dk, title, name, keys, mzTitle) => {
        const a = sumC(A, keys), b = sumC(B, keys);
        return `<tr class="${cls0} ${state.seg === dk ? "sel" : ""}" data-k="${dk}"${title ? ` title="${title}"` : ""}><td>${name}</td><td class="${A.cls || ""}">${mil(a)}</td><td class="${B.cls || ""}">${mil(b)}</td><td>${mil(b - a)}</td><td class="${cls(b - a)}">${a || !b ? pct(growth(b, a)) : "–"}</td>` +
          (withMz ? mzCells(growth(b, a), keys, mzTitle) : "") + `<td>${dk === "all" ? "100" : totB ? nf(1).format((b / totB) * 100) : "0,0"} %</td></tr>`;
      };
      groups.forEach((g) => {
        const segs = SEGS.filter((x) => x.group === g);
        body += row("group seg", "g:" + g, "Zobrazit vývoj celé skupiny", g, segs.map((x) => x.key), "součet segmentů skupiny");
        segs.forEach((x) => (body += row("seg", x.key, "", `${x.name}<div class="ref">${x.ref}</div>`, [x.key], `index ÚV ${Y0} ve výpočtu: ${nf(4).format(M.segIndexT(x.key, state.opt))}`)));
      });
      if (!state.group) body += row("total seg", "all", "Zobrazit vývoj všech nákladů", "Náklady na zdravotní služby celkem", allKeys, "součet všech segmentů");
      // poznámky jen k tomu, co je v tabulce vidět
      const notes = [`<b>${A.y} ${A.kind}</b> → <b>${B.y} ${B.kind}</b> pro ${insName(state.ins)}, částky v mil. Kč. Podíl = podíl segmentu na nákladech ve sloupci ${B.y}.`];
      if (withMz) notes.push(`<b>Růst dle MZ</b> = tabulka ${mzSrc} za celý systém (odhad ${Y0} / očekávaná skutečnost ${Ym1}). ${A.id === "plan" ? `Rozdíl vzniká hlavně tím, že MZ měří růst od očekávané skutečnosti ${Ym1}, ne od plánu pojišťoven.` : `Za celý systém je změna stejná jako u MZ (stejný základ), u pojišťovny se liší skladbou péče.`}`);
      if ([A.id, B.id].includes("own") || [A.id, B.id].includes("os")) notes.push(`<b>Oček. skutečnost MZ</b> = plán pojišťovny opravený ministerstvem. <b>Nezávislý odhad</b> = skutečnost ${oe.baseYear} × indexy ÚV ${oe.indexYear} × (1 + ${nf(2).format(oe.biasPct)} %).`);
      if ([A.id, B.id].some((id) => ["o1", "o2"].includes(id))) notes.push(`Roky ${Yp1}–${Yp2} jsou modelový výhled, ne vyhláška.`);
      if (SEGS.some((x) => x.foldInto) && [A, B].some((c) => +c.y <= T - 2) && [A, B].some((c) => +c.y >= T - 1))
        notes.push("Jednodenní péče je samostatný řádek až od roku " + Ym1 + ", dříve byla součástí nemocnic; srovnávejte proto skupinu Nemocnice.");
      document.getElementById("segMzNote").innerHTML = notes.join(" ");
    } else {
      head = `<tr><th>Segment</th>${cols.slice(0, 3).map((p) => `<th>${p.year}<br><span class="ref">${p.kind}</span></th>`).join("")}${estHead}<th>${cols[3].year}<br><span class="ref">${cols[3].kind}</span></th><th>Δ ${Y0}/${Ym1}<br>mil. Kč</th><th title="Náš výpočet: prognóza ${Y0} proti plánu ${Ym1} vybrané pojišťovny">Δ %<br><span class="ref">data</span></th><th title="${mzSrc}: odhad ${Y0} proti očekávané skutečnosti ${Ym1}, celý systém">Růst dle MZ<br><span class="ref">DZ ÚV ${Y0}</span></th><th title="Δ % z dat minus růst podle MZ, v procentních bodech">Rozdíl<br><span class="ref">p. b.</span></th><th>Podíl ${Y0}</th></tr>`;
      let tot = [0, 0, 0, 0];
      groups.forEach((g) => {
        const segs = SEGS.filter((x) => x.group === g);
        const gv = cols.map((p) => segs.reduce((a, x) => a + p.seg[x.key], 0));
        gv.forEach((v, i) => (tot[i] += v));
        body += `<tr class="group seg ${state.seg === "g:" + g ? "sel" : ""}" data-k="g:${g}" title="Zobrazit vývoj celé skupiny"><td>${g}</td>${valCells(gv, segs.map((x) => x.key))}<td>${mil(gv[3] - gv[2])}</td><td class="${cls(gv[3] - gv[2])}">${pct(growth(gv[3], gv[2]))}</td>${mzCells(growth(gv[3], gv[2]), segs.map((x) => x.key), "součet segmentů skupiny")}<td>${nf(1).format((gv[3] / s[3].health) * 100)} %</td></tr>`;
        segs.forEach((x) => {
          const v = cols.map((p) => p.seg[x.key]);
          body += `<tr class="seg ${state.seg === x.key ? "sel" : ""}" data-k="${x.key}"><td>${x.name}<div class="ref">${x.ref}</div></td>${valCells(v, [x.key])}<td>${mil(v[3] - v[2])}</td><td class="${cls(v[3] - v[2])}">${pct(growth(v[3], v[2]))}</td>${mzCells(growth(v[3], v[2]), [x.key], `index ÚV ${Y0} ve výpočtu: ${nf(4).format(M.segIndexT(x.key, state.opt))}`)}<td>${nf(1).format((v[3] / s[3].health) * 100)} %</td></tr>`;
        });
      });
      if (!state.group) body += `<tr class="total seg ${state.seg === "all" ? "sel" : ""}" data-k="all" title="Zobrazit vývoj všech nákladů"><td>Náklady na zdravotní služby celkem</td>${valCells(tot, groups.flatMap((g) => SEGS.filter((x) => x.group === g).map((x) => x.key)))}<td>${mil(tot[3] - tot[2])}</td><td>${pct(growth(tot[3], tot[2]))}</td>${mzCells(growth(tot[3], tot[2]), SEGS.map((x) => x.key), "součet všech segmentů")}<td>100 %</td></tr>`;
      document.getElementById("segMzNote").innerHTML = `<b>Δ % z dat</b> = naše prognóza ${Y0} proti plánu ${Ym1} pro ${insName(state.ins)}. <b>Růst dle MZ</b> = tabulka ${mzSrc} za celý systém (odhad ${Y0} / očekávaná skutečnost ${Ym1}), u skupin a celku ze součtu segmentů. ` +
        `Rozdíl vzniká hlavně tím, že MZ měří růst od očekávané skutečnosti ${Ym1}, kdežto pojišťovny plánovaly jinak (korekce OS / ZPP), a u jednotlivé pojišťovny jinou skladbou péče. Úpravy ve Scénářích se promítnou jen do Δ % z dat.`;
      if (oe) document.getElementById("segMzNote").innerHTML += `<br><b>${Ym1} oček. skutečnost MZ</b> = plán pojišťovny opravený ministerstvem po segmentech (z plánů). <b>${Ym1} nezávislý odhad</b> = skutečnost ${oe.baseYear} z výročních zpráv × indexy ÚV ${oe.indexYear} × (1 + ${nf(2).format(oe.biasPct)} %); přirážka je systematické podhodnocení stejného postupu v testu na roce ${oe.baseYear}. ` +
        `Za ${insName(state.ins)}: MZ ${bn(oe.mzTotal, 1)}, nezávislý odhad <b>${bn(oe.total, 1)}</b> (${pct(growth(oe.total, oe.mzTotal))}). U jednotlivých segmentů je odhad méně spolehlivý než u součtů.`;
    }
    const t = document.getElementById("segTable");
    t.innerHTML = head + body;
    t.querySelectorAll("tr.seg").forEach((r) => (r.onclick = () => {
      state.seg = r.dataset.k; renderStruct();
      // graf je až pod dlouhou tabulkou: po kliknutí na řádek k němu sjet, jinak změna není vidět
      const card = document.getElementById("segTitle").closest(".card");
      card.classList.add("in");
      card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    }));

    // vybraný řádek: segment (klíč) nebo celá skupina ("g:Primární péče") = součet jejích segmentů
    const k = state.seg;
    const grpName = k.startsWith("g:") ? k.slice(2) : null;
    const keys = k === "all" ? SEGS.map((x) => x.key) : grpName ? SEGS.filter((x) => x.group === grpName).map((x) => x.key) : [k];
    const val = (p) => keys.reduce((a, kk) => a + (p.seg[kk] || 0), 0);
    document.getElementById("segTitle").textContent = `Vývoj: ${k === "all" ? "Náklady na zdravotní služby celkem" : grpName ? grpName + " (celá skupina)" : segName(k)} (${insName(state.ins)})`;
    chart("chSeg", {
      type: "bar",
      data: {
        labels: s.map((p) => [p.year, p.kind]),
        datasets: [
          { type: "bar", label: "Náklady (mld. Kč)", data: s.map((p) => val(p) / 1e6), backgroundColor: s.map((p) => (+p.year >= T ? alpha(C.accent, 0.35) : C.accent)), barPercentage: 0.6, yAxisID: "y", order: 2 },
          { type: "line", label: "Meziroční růst %", data: s.map((p, i) => (i && val(s[i - 1]) ? growth(val(p), val(s[i - 1])) : null)), borderColor: C.ink, pointBorderColor: C.ink, yAxisID: "y2", order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        // obě osy výslovně: bez osy "y" by Chart.js dal sloupce (mil. Kč) na osu procent
        scales: {
          y: { position: "left", beginAtZero: true, title: { display: true, text: "mld. Kč" }, ticks: { callback: (v) => tickNum(v) } },
          y2: { position: "right", grace: "15%", grid: { drawOnChartArea: false }, title: { display: true, text: "meziroční růst %" }, ticks: { callback: (v) => tickNum(v) + " %" } },
        },
        plugins: { tooltip: { callbacks: {
          title: (it) => it[0].label.replace(",", " · "),
          label: (c) => c.datasetIndex === 1 ? `Meziroční růst: ${pct(c.raw)}` : `Náklady: ${nf(2).format(c.raw)} mld. Kč`,
        } } },
      },
    });
    // poznámky k segmentu z dat (config → segments.note / notes podle roku), jen pro roky zobrazené v řadě
    const shown = new Set(s.map((p) => p.year));
    const note = keys.map((kk) => SEGS.find((x) => x.key === kk))
      .flatMap((sd) => [sd.note, ...Object.entries(sd.notes || {}).filter(([y]) => shown.has(y)).map(([, t]) => t)]).filter(Boolean).join(" ");
    document.getElementById("segNote").textContent = note;
  }

  // ------------------------------------------------------------ pojišťovny
  function renderInsurers() {
    const rows = D.insurers.map((i) => {
      const f = M.forecast(i, state.opt);
      const p26 = D.costs[KP.plan1][i].total;
      return { i, f, g: growth(f.health, p26), per: (f.health * 1000) / f.insuredStd, s26: D.fund[KP.plan1][i].saldo, s25: D.fund[KP.a2][i].saldo };
    }).sort((a, b) => a.f.saldo / a.f.income - b.f.saldo / b.f.income);
    const losers = rows.filter((r) => r.f.saldo < 0).length;
    const worst = rows[0], best = rows[rows.length - 1];
    const sh = (r) => pct((r.f.saldo / r.f.income) * 100);
    document.getElementById("insLede").innerHTML = losers
      ? `V roce ${Y0} skončí v deficitu <b>${losers} ze ${rows.length} pojišťoven</b>. Nejhůř vychází ${insName(worst.i)} (${sh(worst)} příjmů), nejlépe ${insName(best.i)} (${sh(best)}).`
      : `Všech ${rows.length} pojišťoven skončí v roce ${Y0} v přebytku. Nejtěsněji ${insName(worst.i)} (${sh(worst)} příjmů).`;
    // které výsledky platí i při typické chybě modelu
    const sureNeg = rows.filter((r) => r.f.band.hi < 0).map((r) => insName(r.i)), surePos = rows.filter((r) => r.f.band.lo > 0).map((r) => insName(r.i));
    document.getElementById("insLede").innerHTML += ` I při typické chybě modelu skončí v deficitu ${sureNeg.length ? "<b>" + sureNeg.join(", ") + "</b>" : "žádná pojišťovna"}` +
      `${surePos.length ? `, v přebytku <b>${surePos.join(", ")}</b>` : ""}. U ostatních rozhodne odchylka v řádu procent.`;
    const t = document.getElementById("insTable");
    t.innerHTML = `<tr><th>Pojišťovna</th><th>Standardizovaní<br>pojištěnci</th><th>Náklady ${Y0}<br>mld. Kč</th><th>Růst vs plán ${Ym1}</th><th>Příjmy ${Y0}<br>mld. Kč</th><th>Saldo ${Ym2}<br>skutečnost</th><th>Saldo ${Ym1}<br>plán</th><th title="Pod číslem rozpětí podle typické chyby modelu na minulých letech, viz Metodika">Saldo ${Y0}<br>prognóza</th><th>Saldo / příjmy</th><th>Náklady na std.<br>pojištěnce</th></tr>` +
      rows.map((r) => `<tr class="pick${r.i === state.ins ? " sel" : ""}" data-ins="${r.i}" title="Kliknutím vyberete ${insName(r.i)} pro celou stránku"><td>${r.i} ${insName(r.i)}</td><td title="Skutečný počet: ${nf(0).format(r.f.insured)} (index ${nf(3).format(r.f.insuredStd / r.f.insured)})">${nf(0).format(r.f.insuredStd)}</td><td>${nf(2).format(r.f.health / 1e6)}</td><td>${pct(r.g)}</td><td>${nf(2).format(r.f.income / 1e6)}</td><td class="${cls(r.s25)}">${nf(2).format(r.s25 / 1e6)}</td><td class="${cls(r.s26)}">${nf(2).format(r.s26 / 1e6)}</td><td class="${cls(r.f.saldo)}"><b>${nf(2).format(r.f.saldo / 1e6)}</b><div class="band-cell">${sgn(r.f.band.lo)} až ${sgn(r.f.band.hi)}</div></td><td class="${cls(r.f.saldo)}">${pct((r.f.saldo / r.f.income) * 100)}</td><td>${nf(0).format(r.per)} Kč</td></tr>`).join("");
    chart("chInsSaldo", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [
        { label: `${Ym2} skutečnost`, data: rows.map((r) => r.s25 / 1e6), backgroundColor: C.gray },
        { label: `${Ym1} plán`, data: rows.map((r) => r.s26 / 1e6), backgroundColor: alpha(C.violet, 0.55) },
        { label: `${Y0} prognóza`, data: rows.map((r) => r.f.saldo / 1e6), backgroundColor: rows.map((r) => (r.f.saldo >= 0 ? C.green : C.red)) },
      ] },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        datasets: { bar: { categoryPercentage: 0.75, barPercentage: 0.85, borderRadius: 4 } },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč` } } },
      },
    });
    chart("chInsPer", {
      type: "bar",
      data: { labels: rows.map((r) => insName(r.i)), datasets: [{ label: `Kč na standardizovaného pojištěnce ${Y0}`, data: rows.map((r) => r.per), backgroundColor: rows.map((r) => (r.i === state.ins ? C.accent : alpha(C.accent, 0.3))), barPercentage: 0.6 }] },
      options: {
        maintainAspectRatio: false,
        // pevná osa 50–60 tis. Kč, aby byly rozdíly mezi pojišťovnami vidět (sloupce nezačínají od nuly)
        scales: { y: { min: 50000, max: 60000, ticks: { stepSize: 2000, callback: (v) => nf(0).format(v) } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => " " + nf(0).format(c.raw) + " Kč" } } },
      },
    });
  }

  // ------------------------------------------------------------ scénáře
  function renderScen() {
    const hospNames = { Nemocnice: "Akutní péče v nemocnicích", "Centrové léky": "Centrové léky v nemocnicích" };
    const hm = isHospTab() && H[state.hosp];
    document.querySelectorAll("#groupSliders [data-group]").forEach((l) => {
      l.querySelector(".gname").textContent = hm && hospNames[l.dataset.group] ? hospNames[l.dataset.group] : l.dataset.group;
    });
    document.getElementById("groupHead").textContent = hm
      ? "Úhrady pojišťoven: rychlejší nebo pomalejší růst než ve vyhlášce (p. b.)"
      : "Rychlejší nebo pomalejší růst nákladů než ve vyhlášce (p. b.)";
    document.getElementById("step2Title").textContent = hm ? `Nastavte úhrady a provoz nemocnice pro rok ${Y0}` : `Dolaďte předpoklady pro rok ${Y0}`;
    document.getElementById("scenBarL").textContent = hm ? `Úhrady ${Y0} · ${H[state.hosp].short}` : `Saldo ${Y0}`;
    if (hm) return renderScenHosp(H[state.hosp]);
    GROUPS.forEach((g, n) => clearZone(document.getElementById("g_" + n)));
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
    const impTxt = (v) => Math.abs(v) < 500 ? "" : `${v >= 0 ? "zlepší" : "zhorší"} saldo ${Y0} o ${nf(0).format(Math.abs(v) / 1e3)} mil. Kč`;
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
      ? `Nastavení odpovídá vyhlášce: saldo ${Y0} vychází <b class="${cls(f.saldo)}">${bn(f.saldo, 2)}</b>. Vyberte připravený scénář nebo posuňte posuvník.`
      : `Saldo ${Y0} se proti vyhlášce <b class="${cls(dS)}">${dS > 0 ? "zlepší" : "zhorší"} o ${bn(Math.abs(dS), 2)}</b> na ${bn(f.saldo, 2)}.` +
        (parts.length ? ` Hlavní důvod: ${parts[0].t(parts[0].v)} (${parts[0].v >= 0 ? "+" : "−"}${bn(Math.abs(parts[0].v), 2)}).` : "");
    // good = true, pokud je kladná změna pro pojišťovnu dobrá (příjmy, saldo); u nákladů naopak
    const d = (a, b, good = true) => `<span class="${cls(good ? a - b : b - a)}">${(a - b >= 0 ? "+" : "") + nf(2).format((a - b) / 1e6)} mld. proti výchozí prognóze</span>`;
    document.getElementById("resultTitle").textContent = `Výsledek scénáře · ${insName(state.ins)}`;
    // saldo 2027 je hlavní číslo, proto první a přes celou šířku
    document.getElementById("scenKpis").innerHTML = [
      kpi(`Saldo ${Y0}`, `<span class="${cls(f.saldo)}" id="scenSaldo">${bn(f.saldo, 2)}</span>`, `${d(f.saldo, base.saldo)}<br><span class="band-note">rozpětí podle chyb modelu ${rng(f.band)}</span>`, "", "dark wide"),
      kpi(`Náklady ${Y0}`, bn(f.health, 2), d(f.health, base.health, false)),
      kpi(`Příjmy ${Y0}`, bn(f.income, 2), d(f.income, base.income)),
      kpi(`Saldo ${Yp1} (výhled)`, `<span class="${cls(f.outlook[0].saldo)}">${bn(f.outlook[0].saldo, 2)}</span>`, `rozpětí ${sgn(f.outlook[0].band.lo, 1)} až ${sgn(f.outlook[0].band.hi, 1)} · mzdy +${nf(1).format(D.mfWages[Yp1])} %`),
      kpi(`Saldo ${Yp2} (výhled)`, `<span class="${cls(f.outlook[1].saldo)}">${bn(f.outlook[1].saldo, 2)}</span>`, `rozpětí ${sgn(f.outlook[1].band.lo, 1)} až ${sgn(f.outlook[1].band.hi, 1)} · mzdy +${nf(1).format(D.mfWages[Yp2])} %`),
    ].join("");
    const fmtBn = (v) => bn(v, 2);
    countTo(document.getElementById("scenSaldo"), "scen", f.saldo, fmtBn);

    // lišta se saldem pro mobil
    const bv = document.getElementById("scenBarV");
    bv.className = cls(f.saldo);
    countTo(bv, "bar", f.saldo, fmtBn);
    document.getElementById("scenBarD").textContent = Math.abs(dS) < 500 ? "jako vyhláška" : `${dS > 0 ? "+" : "−"}${bn(Math.abs(dS), 2)} proti vyhlášce`;
  }

  // scénář pro nemocnici: kolik dostane od všech pojišťoven (částky v tis. Kč)
  // ------------------------------------------------------------ provoz nemocnice (posuvníky nákladů)
  // Nemocnice jako „linka“: úhrady podle vyhlášky proti nákladům na lidi, materiál a provoz.
  // Výchozí poloha posuvníků = náklady rostou stejně jako úhrady podle vyhlášky; čárkovaná čára
  // ukazuje tuto hranici, za ní (šrafovaně) rostou náklady rychleji, než vyhláška platí.
  const HM = window.HOSPMODEL;
  state.hop = {};
  // podmínky úhrady nemocnici: vyhláška (celý systém), konkrétní pojišťovna, nebo údaje od pojišťovny zadané ručně
  state.hsrc = { mode: "uv", ins: "111", acute: null, cl: null, cap: 0 };
  const hsrcIns = document.getElementById("hsrcIns");
  hsrcIns.innerHTML = D.insurers.map((i) => `<option value="${i}">${i} ${insName(i)}</option>`).join("");
  hsrcIns.value = state.hsrc.ins;
  hsrcIns.onchange = () => { state.hsrc.ins = hsrcIns.value; render(); };
  document.getElementById("hsrcSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (b && b.dataset.v !== state.hsrc.mode) { state.hsrc.mode = b.dataset.v; render(); }
  });
  const HSRC = [
    { k: "acute", name: "Růst úhrady za péči podle smlouvy", unit: "% ročně", min: 0, max: 10, step: 0.1 },
    { k: "cl", name: "Růst úhrady centrových léků", unit: "% ročně", min: -5, max: 15, step: 0.1 },
    { k: "cap", name: "Péči navíc platí plně do", unit: "% objemu", min: 0, max: 10, step: 0.5 },
  ];
  document.getElementById("hsrcOwn").innerHTML = HSRC.map((s) => `<label class="row hop-row">${s.name} <span class="val" id="hs_${s.k}v"></span>
      <span class="field-note" id="hs_${s.k}n"></span>
      <input type="range" id="hs_${s.k}" min="${s.min}" max="${s.max}" step="${s.step}"></label>`).join("");
  HSRC.forEach((s) => document.getElementById("hs_" + s.k).addEventListener("input", (e) => { state.hsrc[s.k] = +e.target.value; render(); }));
  const yearRate = (a, b, n) => (Math.pow(a / b, 1 / n) - 1) * 100;
  // úhrady nemocnici podle zvolených podmínek (scénář nemocnice)
  function hospU(h, opt) {
    const s = state.hsrc;
    if (s.mode === "ins") return hospForecast(h, opt, s.ins);
    const f = hospForecast(h, opt);
    if (s.mode !== "own") return f;
    const n = +Y0 - h.year, uv = hospForecast(h, M.DEFAULTS);
    const ra = s.acute != null ? s.acute : yearRate(uv.v27.acute, uv.v25.acute, n);
    const rc = s.cl != null ? s.cl : uv.v25.cl ? yearRate(uv.v27.cl, uv.v25.cl, n) : ra;
    const g1a = 1 + ra / 100, g1c = 1 + rc / 100;
    const v25 = f.v25, v26 = { acute: v25.acute * g1a, cl: v25.cl * g1c }, v27 = { acute: v26.acute * g1a, cl: v26.cl * g1c };
    const tot = (v) => v.acute + v.cl;
    return { ...f, acute: { ...f.acute, i26: g1a, i27: g1a }, cl: { ...f.cl, i26: g1c, i27: g1c }, v26, v27, t26: tot(v26), t27: tot(v27) };
  }
  // popisek hranice podle zdroje podmínek
  const hsrcLabel = () => (state.hsrc.mode === "ins" ? insName(state.hsrc.ins) : state.hsrc.mode === "own" ? "smlouva" : "vyhláška");
  function renderHsrc(h) {
    const s = state.hsrc, n = +Y0 - h.year, uv = hospForecast(h, M.DEFAULTS);
    document.querySelectorAll("#hsrcSeg [data-v]").forEach((b) => { const on = b.dataset.v === s.mode; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    document.body.classList.toggle("hs-mode-ins", s.mode === "ins");
    document.body.classList.toggle("hs-mode-own", s.mode === "own");
    if (document.activeElement !== hsrcIns) hsrcIns.value = s.ins;
    const uvA = yearRate(uv.v27.acute, uv.v25.acute, n), uvC = uv.v25.cl ? yearRate(uv.v27.cl, uv.v25.cl, n) : null;
    const def = { acute: uvA, cl: uvC != null ? uvC : uvA, cap: 0 };
    HSRC.forEach((x) => {
      const el = document.getElementById("hs_" + x.k), v = s[x.k] != null ? s[x.k] : def[x.k];
      if (document.activeElement !== el) el.value = v;
      el.dataset.zero = def[x.k];
      document.getElementById(`hs_${x.k}v`).textContent = `${x.k !== "cap" && v > 0 ? "+" : ""}${nf(1).format(v)} ${x.unit}${s[x.k] == null && x.k !== "cap" ? " · jako vyhláška" : ""}`;
      document.getElementById(`hs_${x.k}n`).textContent = {
        acute: "Dohodnutý růst úhrady akutní péče (DRG, paušály, individuální dohody) proti roku " + h.year + ".",
        cl: h.centreDrugs == null ? "Výroční zpráva centrové léky zvlášť neuvádí." : "Centrové léky se proplácejí v ceně nákupu: jak roste úhrada, roste i náklad.",
        cap: "Kolik péče nad sjednaný objem pojišťovna zaplatí v plné výši. Nad touto hranicí platí jen podíl z posuvníku „Péči navíc pojišťovny proplatí“.",
      }[x.k];
    });
    const f = hospU(h, state.opt);
    const ra = yearRate(f.v27.acute, f.v25.acute, n);
    const chip = (l, v, c = "") => `<span class="info-chip ${c}"><span>${l}</span><b>${v}</b></span>`;
    document.getElementById("hsrcNote").innerHTML =
      chip("Úhrada za péči", `${ra > 0 ? "+" : ""}${nf(1).format(ra)} % ročně`, "accent") +
      (s.mode === "uv" ? chip("Zdroj", "indexy vyhlášky, celý systém")
        : s.mode === "ins" ? chip("Zdroj", `plán ${insName(s.ins)} ${Ym1} × vyhláška ${Y0}`) + chip("Celý systém", `${nf(1).format(uvA)} % ročně`)
        : chip("Zdroj", "smlouva s pojišťovnou"));
  }
  const HOP = [
    { k: "wage", name: "Mzdy a odvody na úvazek", unit: "% ročně", min: 0, max: 12, step: 0.1, mark: "uhr" },
    { k: "fte", name: "Počet úvazků", unit: "%", min: -5, max: 10, step: 0.5, mark: 0 },
    { k: "vol", name: "Objem péče (hospitalizace)", unit: "%", min: -5, max: 10, step: 0.5, mark: 0 },
    { k: "pay", name: "Péči navíc pojišťovny proplatí", unit: "%", min: 0, max: 100, step: 5 },
    { k: "mat", name: "Ceny léků a zdravotnického materiálu", unit: "% ročně", min: 0, max: 12, step: 0.1, mark: "uhr" },
    { k: "opx", name: "Energie a ostatní provoz", unit: "% ročně", min: 0, max: 12, step: 0.1, mark: "uhr" },
    { k: "orev", name: "Ostatní výnosy (granty, lékárna, služby)", unit: "% ročně", min: -10, max: 15, step: 0.1, mark: "uhr" },
  ];
  const hopBox = document.getElementById("hospOps");
  hopBox.innerHTML = HOP.map((s) => `<label class="row hop-row">${s.name} <span class="val" id="hop_${s.k}v"></span>
      <span class="field-note" id="hop_${s.k}n"></span>
      <input type="range" id="hop_${s.k}" min="${s.min}" max="${s.max}" step="${s.step}">
      <span class="impact" id="hop_${s.k}i"></span></label>`).join("");
  HOP.forEach((s) => document.getElementById("hop_" + s.k).addEventListener("input", (e) => { state.hop[s.k] = +e.target.value; render(); }));
  const opsVal = (h, k) => { const o = h.ops && h.ops[k]; if (!o) return null; const y = String(h.year); return o.values[y] != null ? { v: o.values[y], page: o.page, unit: o.unit } : null; };

  // výsledek hospodaření nemocnice pro dané nastavení (úhrady, podmínky, provoz)
  function hospResult(h, opt, hsrc, hop) {
    const keep = state.hsrc; state.hsrc = hsrc;
    const f = hospU(h, opt); state.hsrc = keep;
    const years = +Y0 - h.year, b = HM.base(h, H), rate = HM.uhrRate(f, years);
    const p = Object.assign({}, HM.defaults(rate), hop, { cap: hsrc.mode === "own" ? hsrc.cap || 0 : 0 });
    return HM.pnl(b, f, p, years).result;
  }
  // ztrátový úsek posuvníku (ostatní posuvníky, jak jsou): kde je výsledek < 0
  function lossZone(el, fn) {
    const min = +el.min, max = +el.max, r0 = fn(min), r1 = fn(max);
    if (r0 >= 0 && r1 >= 0) { delete el.dataset.loss; delete el.dataset.limit; return null; }
    if (r0 < 0 && r1 < 0) { el.dataset.loss = "all"; el.dataset.limit = min; return { side: "all" }; }
    let lo = min, hi = max;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((fn(mid) < 0) === (r0 < 0)) lo = mid; else hi = mid; }
    const x = (lo + hi) / 2, side = r1 < 0 ? "right" : "left";
    el.dataset.loss = side; el.dataset.limit = x;
    return { side, x };
  }
  function clearZone(el) { delete el.dataset.loss; delete el.dataset.limit; }
  function hospZones(h) {
    const opt = state.opt, hs = state.hsrc, hop = state.hop;
    HOP.forEach((s) => lossZone(document.getElementById("hop_" + s.k), (x) => hospResult(h, opt, hs, { ...hop, [s.k]: x })));
    // u posuvníků úhrad drží náklady tam, kde právě jsou (jinak by výchozí náklady rostly s úhradou a ztráta by nenastala nikdy)
    const rateNow = HM.uhrRate(hospU(h, opt), +Y0 - h.year);
    const costs = Object.assign(HM.defaults(rateNow), hop);
    delete costs.cap;
    HSRC.forEach((s) => {
      const el = document.getElementById("hs_" + s.k);
      if (hs.mode === "own") lossZone(el, (x) => hospResult(h, opt, { ...hs, [s.k]: x }, costs)); else clearZone(el);
    });
    GROUPS.forEach((g, n) => {
      const el = document.getElementById("g_" + n);
      if (hs.mode !== "own" && ["Nemocnice", "Centrové léky"].includes(g))
        lossZone(el, (x) => hospResult(h, { ...opt, groupAdjPct: { ...opt.groupAdjPct, [g]: x } }, hs, costs));
      else clearZone(el);
    });
  }

  function renderHospOps(h, f) {
    const years = +Y0 - h.year;
    const b = HM.base(h, H), rate = HM.uhrRate(f, years);
    const def = HM.defaults(rate), p = Object.assign({}, def, state.hop);
    // strop plně hrazené péče navíc jen z údajů od pojišťovny
    p.cap = state.hsrc.mode === "own" ? state.hsrc.cap || 0 : 0;
    const r = HM.pnl(b, f, p, years), w = HM.breakEvenWage(b, f, p, years);
    const fmtP = (v, s) => `${v > 0 && s.k !== "pay" ? "+" : ""}${nf(1).format(v)} ${s.unit}`;
    const src = (o) => (o ? ` (výroční zpráva, s. ${o.page})` : "");
    const hosp = opsVal(h, "hospitalizace"), fte = opsVal(h, "uvazky"), emp = opsVal(h, "zamestnanci"), wage = opsVal(h, "plat"), cmi = opsVal(h, "case_mix");
    const notes = {
      wage: `Osobní náklady ${h.year}: ${bn(b.personnel, 2)}${wage ? ` · průměrný plat ${nf(0).format(wage.v)} Kč${src(wage)}` : ""}.` +
        (w != null ? ` Ztráta začíná při růstu nad <b>${nf(1).format(w)} % ročně</b>.` : " Nemocnice je ve ztrátě i bez růstu mezd."),
      fte: fte ? `${nf(0).format(fte.v)} úvazků v roce ${h.year}${src(fte)}. Víc lidí = vyšší mzdové náklady, vyhláška na ně nepřidá.`
        : emp ? `Výroční zpráva uvádí jen ${nf(0).format(emp.v)} zaměstnanců (fyzických osob)${src(emp)}, úvazky ne.` : "Výroční zpráva úvazky neuvádí.",
      vol: (hosp ? `${nf(0).format(hosp.v)} ${hosp.unit} v roce ${h.year}${src(hosp)}${cmi ? `, case-mix ${nf(0).format(cmi.v)}${src(cmi)}` : ""}. ` : "") +
        "Víc péče = víc léků a materiálu; vyhláška počítá s objemem bez změny. Péče navíc bez dalších úvazků znamená přesčasy, úvazky nastavte zvlášť.",
      pay: "Za péči nad objem, se kterým počítá vyhláška, pojišťovny platí obvykle jen zčásti (regulační omezení, smlouvy). Při poklesu objemu nemocnice přijde o úhradu celou.",
      mat: `Léky a zdravotnický materiál ${h.year}: ${bn(b.material, 2)}${b.splitKnown ? "" : " (FN Brno je uvádí v jednom řádku i s energiemi)"}. Rostou i s objemem péče.`,
      opx: `Energie, služby, odpisy, opravy a ostatní ${h.year}: ${bn(b.energy + b.other, 2)}.`,
      orev: `Granty, lékárna, služby mimo pojištění a další výnosy ${h.year}: ${bn(b.otherRev, 2)}.`,
    };
    document.getElementById("hospOpsYears").textContent = `${h.year} → ${Y0}`;
    document.getElementById("hospOpsHint").innerHTML =
      `<span class="info-chip"><i class="hatch-swatch"></i><span>ztráta v roce ${Y0}</span></span>` +
      `<span class="info-chip"><span>Náklady výchozí</span><b>${rate > 0 ? "+" : ""}${nf(1).format(rate)} % ročně</b></span>` +
      (h.key === "NOC" ? `<span class="info-chip"><span>NOC</span><b>MOÚ + FN Brno + FNUSA</b></span>` : "");
    document.getElementById("hospOpsMore").innerHTML =
      `Šrafovaný úsek = nemocnice by v roce ${Y0} skončila ve ztrátě, když ostatní posuvníky necháte, jak jsou. Bez šrafování = v celém rozsahu bez ztráty. ` +
      `Náklady ve výchozí poloze rostou stejně jako úhrada za péči podle ${state.hsrc.mode === "uv" ? "vyhlášky" : state.hsrc.mode === "ins" ? insName(state.hsrc.ins) : "smlouvy"}. ` +
      `Péče navíc a její proplacení se projeví jen při změně objemu péče. Centrové léky pojišťovny proplácejí v ceně nákupu, výsledek nemění.`;
    HOP.forEach((s) => {
      const el = document.getElementById("hop_" + s.k), v = p[s.k];
      if (document.activeElement !== el) el.value = v;
      const lim = s.mark === "uhr" ? rate : s.k === "vol" ? p.cap : s.mark;
      if (lim != null) el.dataset.zero = lim;
      document.getElementById(`hop_${s.k}v`).textContent = state.hop[s.k] == null && s.mark === "uhr" ? `${fmtP(v, s)} · ${s.k === "orev" ? "jako úhrady" : "jako " + hsrcLabel()}`
        : fmtP(v, s);
      document.getElementById(`hop_${s.k}n`).innerHTML = notes[s.k];
      // dopad tohoto posuvníku na výsledek proti výchozí poloze
      const d = r.result - HM.pnl(b, f, Object.assign({}, p, { [s.k]: def[s.k] }), years).result;
      const imp = document.getElementById(`hop_${s.k}i`);
      imp.textContent = Math.abs(d) < 500 ? "" : `${d >= 0 ? "zlepší" : "zhorší"} výsledek ${Y0} o ${nf(0).format(Math.abs(d) / 1e3)} mil. Kč`;
      imp.className = "impact " + (d >= 0 ? "pos" : "neg");
    });
    const last = h.history[h.history.length - 1];
    return { b, rate, p, r, w, last };
  }

  const hospPrevRes = {};
  function renderScenHosp(h) {
    renderHsrc(h);
    const base = hospForecast(h, M.DEFAULTS), f = hospU(h, state.opt);
    const dMil = (v) => `${v >= 0 ? "+" : "−"}${nf(0).format(Math.abs(v) / 1e3)} mil. Kč`;
    document.getElementById("presets").innerHTML = PRESETS_H.map((p) => {
      const r = hospU(h, optFrom(p.sc)), dd = r.t27 - base.t27;
      return `<button class="preset ${state.preset === p.id ? "on" : ""}" data-preset="${p.id}">
        <span class="p-name">${p.name}</span><span class="p-desc">${p.desc}</span>
        <span class="p-val">${bn(r.t27, 2)}</span><span class="p-desc ${Math.abs(dd) < 500 ? "" : cls(dd)}" style="min-height:0">${Math.abs(dd) < 500 ? "jako vyhláška" : dMil(dd) + " proti vyhlášce"}</span></button>`;
    }).join("");
    // vysvětlivka u posuvníků úhrad, stejně jako u provozu
    GROUPS.forEach((g, n) => {
      const el = document.getElementById(`g_${n}n`);
      if (g === "Nemocnice") el.textContent = `Úhrady za péči ${h.year}: ${bn(f.v25.acute, 2)}. Vyhláška ${Y0} je zvedá indexem ${nf(4).format(f.acute.i27)} proti ${Ym1}.`;
      else if (g === "Centrové léky") el.textContent = h.centreDrugs == null ? "Výroční zpráva centrové léky zvlášť neuvádí, rostou s akutní péčí." : `Centrové léky ${h.year}: ${bn(f.v25.cl, 2)}. Vyhláška ${Y0}: index ${nf(4).format(f.cl.i27)}. Proplácejí se v ceně nákupu.`;
      else el.textContent = "";
    });
    // dopad posuvníku na úhrady nemocnice
    GROUPS.forEach((g, n) => {
      const el = document.getElementById(`g_${n}i`);
      const o = JSON.parse(JSON.stringify(state.opt)); o.groupAdjPct[g] = 0;
      const v = f.t27 - hospU(h, o).t27;
      el.textContent = Math.abs(v) < 500 ? "" : `${v >= 0 ? "přidá" : "ubere"} nemocnici ${nf(0).format(Math.abs(v) / 1e3)} mil. Kč v roce ${Y0}`;
      el.className = "impact " + (v >= 0 ? "pos" : "neg");
    });
    const dT = f.t27 - base.t27;
    document.getElementById("scenLede").innerHTML = Math.abs(dT) < 500
      ? `Podle vyhlášky dostane ${h.short} v roce ${Y0} od všech pojišťoven <b>${bn(f.t27, 2)}</b>. Vyberte připravený scénář nebo posuňte posuvník.`
      : `${h.short} dostane v roce ${Y0} <b class="${cls(dT)}">o ${nf(0).format(Math.abs(dT) / 1e3)} mil. Kč ${dT > 0 ? "víc" : "méně"}</b> než podle vyhlášky, celkem ${bn(f.t27, 2)}.`;
    const ops = renderHospOps(h, f);
    hospZones(h);
    document.getElementById("scenLede").innerHTML += ` Při zvoleném provozu skončí rok ${Y0} <b class="${cls(ops.r.result)}">${ops.r.result >= 0 ? "ziskem" : "ztrátou"} ${nf(0).format(Math.abs(ops.r.result) / 1e3)} mil. Kč</b>.`;
    document.getElementById("resultTitle").textContent = `Výsledek scénáře · ${h.short}`;
    const d = (a, b) => `<span class="${Math.abs(a - b) < 500 ? "" : cls(a - b)}">${Math.abs(a - b) < 500 ? "jako vyhláška" : dMil(a - b) + " proti vyhlášce"}</span>`;
    // hlavní číslo: výsledek hospodaření 2027; ve ztrátě zčervená, při změně krátce ukáže, o kolik se pohnul
    // změna od začátku tažení: série změn bez pauzy delší než 1,2 s se počítá jako jedna
    const res = ops.r.result, resKey = "hospRes" + h.key, now = Date.now(), pr = hospPrevRes[resKey];
    if (!pr || now - pr.t > 1200) hospPrevRes[resKey] = { base: pr ? pr.last : res, last: res, t: now };
    else Object.assign(pr, { last: res, t: now });
    const delta = res - hospPrevRes[resKey].base;
    const fmtMil = (v) => `${v >= 0 ? "+" : "−"}${nf(0).format(Math.abs(v) / 1e3)} mil. Kč`;
    document.getElementById("scenKpis").innerHTML = [
      kpi(`Výsledek hospodaření ${Y0}`, `<span id="hospResV" class="${cls(res)}">${fmtMil(res)}</span>` +
        (Math.abs(delta) >= 500 ? `<span class="res-delta ${delta > 0 ? "up" : "down"}">${delta > 0 ? "▲" : "▼"} ${nf(0).format(Math.abs(delta) / 1e3)} mil.</span>` : ""),
        `${res >= 0 ? "zisk" : "ztráta"} · ${ops.last.year}: ${fmtMil(ops.last.result)} · náklady ${Y0} ${bn(ops.r.costs, 2)}`, "", `dark wide res-kpi ${res < 0 ? "is-loss" : "is-profit"}${Math.abs(delta) >= 500 ? (delta > 0 ? " flash-up" : " flash-down") : ""}`),
      kpi(`Úhrady pojišťoven ${Y0}`, `<span id="scenSaldo">${bn(f.t27, 2)}</span>`, `${d(f.t27, base.t27)}<br><span class="band-note">${pct(growth(f.t27, f.t25))} proti skutečnosti ${h.year}</span>`),
      kpi("Mzdy unesou růst nejvýš", ops.w == null ? "–" : `${nf(1).format(ops.w)} % ročně`,
        ops.w == null ? "ztráta i bez růstu mezd" : `${hsrcLabel()}: úhrady ${nf(1).format(ops.rate)} % ročně`, ops.w != null && ops.w < ops.rate ? "warn" : ""),
      kpi(`Úhrady ${Ym1}`, bn(f.t26, 2), d(f.t26, base.t26)),
      kpi(`Akutní péče ${Y0}`, bn(f.v27.acute, 2), `index ${nf(4).format(f.acute.i27)}`),
      h.centreDrugs == null
        ? kpi(`Centrové léky ${Y0}`, "neuvádí", "výroční zpráva je nemá zvlášť", "warn")
        : kpi(`Centrové léky ${Y0}`, bn(f.v27.cl, 2), `index ${nf(4).format(f.cl.i27)}`),
      kpi(`Úhrady ${h.year}`, bn(f.t25, 2), "skutečnost z výroční zprávy"),
    ].join("");
    const fmtBn = (v) => bn(v, 2);
    countTo(document.getElementById("hospResV"), "resH" + h.key, res, fmtMil);
    // spodní lišta (mobil): taky výsledek hospodaření
    document.getElementById("scenBarL").textContent = `Výsledek ${Y0} · ${h.short}`;
    const bv = document.getElementById("scenBarV");
    bv.className = cls(res);
    countTo(bv, "barR" + h.key, res, fmtMil);
    document.getElementById("scenBarD").textContent = `${res >= 0 ? "zisk" : "ztráta"} · úhrady ${bn(f.t27, 2)}`;
  }

  // ------------------------------------------------------------ ověření
  function btTable(bt, labels) {
    return `<tr><th>Segment</th><th>${labels[0]}</th><th>Výpočet</th><th>${labels[1]}</th><th>Rozdíl mil. Kč</th><th>Chyba %</th></tr>` +
      bt.rows.map((r) => `<tr><td>${segName(r.k)}</td><td>${mil(r.base)}</td><td>${mil(r.pred)}</td><td>${mil(r.actual)}</td><td>${mil(r.err)}</td><td class="${Math.abs(r.errPct) < 3 ? "pos" : Math.abs(r.errPct) < 8 ? "warn" : "neg"}">${pct(r.errPct)}</td></tr>`).join("") +
      `<tr class="total"><td>Celkem</td><td></td><td>${mil(bt.pred)}</td><td>${mil(bt.actual)}</td><td>${mil(bt.err)}</td><td>${pct(bt.errPct, 2)}</td></tr>`;
  }
  function renderCheck() {
    const bt = M.backtestActual(state.ins);
    const perIns = D.insurers.map((i) => M.backtestActual(i).errPct);
    const mae = perIns.reduce((a, v) => a + Math.abs(v), 0) / perIns.length;
    const mzErr = M.mzOwnAccuracy()[0].errPct;
    document.getElementById("btLede").innerHTML = `Model jsme pustili na rok ${Ym2}, kde už známe skutečnost. Odhad nákladů pro ${insName(state.ins)} se trefil s odchylkou <b class="${Math.abs(bt.errPct) < 3 ? "pos" : "warn"}">${pct(bt.errPct, 2)}</b>. Ministerstvo se tehdy u celého systému spletlo o ${pct(mzErr, 1)}.`;
    document.getElementById("bt25Kpis").innerHTML = [
      kpi(`Výpočet ${Ym2} – ${insName(state.ins)}`, bn(bt.pred, 2), `skutečnost ${Ym3} × růsty ÚV ${Ym2}`),
      kpi(`Skutečnost ${Ym2}`, bn(bt.actual, 2), "výroční zprávy"),
      kpi("Chyba celkem", pct(bt.errPct, 2), Math.abs(bt.errPct) < 3 ? "v toleranci" : "mimo toleranci", Math.abs(bt.errPct) < 3 ? "pos" : "warn"),
      kpi("Průměrná chyba po pojišťovnách", nf(2).format(mae) + " %", "absolutní, 7 pojišťoven"),
    ].join("");
    document.getElementById("bt25Table").innerHTML = btTable(bt, [`Skutečnost ${Ym3}`, `Skutečnost ${Ym2}`]);
    document.getElementById("bt26Table").innerHTML = btTable(M.backtestPlan(state.ins), [`Oček. skutečnost ${Ym2}`, `Plán ZPP ${Ym1}`]);
    document.getElementById("mzAcc").innerHTML = `<tr><th>Ukazatel</th><th>Odhad MZ</th><th>Skutečnost</th><th>Rozdíl</th></tr>` +
      M.mzOwnAccuracy().map((r) => `<tr><td>${r.label}</td><td>${bn(r.pred)}</td><td>${bn(r.actual)}</td><td>${pct(r.errPct)}</td></tr>`).join("") +
      `<tr><td colspan="4" class="ref">MZ v roce ${Ym2} vycházelo z plánů ${Ym3}, ne ze skutečnosti. Část rozdílu proto plyne ze základu, ne z indexů.</td></tr>`;

    const rc = M.reconcile();
    const sums = Object.keys(D.costs).map((p) => [p, Object.values(D.costs[p]).every((c) => Math.abs(c.check_diff) < 1)]);
    const h1 = D.costs[KP.half1][state.ins].total / D.costs[KP.plan1][state.ins].total * 100;
    const mark = (k) => `<span class="mark ${k}" aria-label="${k === "ok" ? "v pořádku" : k === "warn" ? "pozor" : "informace"}"></span>`;
    const allSums = sums.every(([, ok]) => ok);
    document.getElementById("checks").innerHTML = [
      `${mark(allSums ? "ok" : "warn")}Součet segmentů = řádek „celkem“ ve všech sešitech (${sums.map(([p, ok]) => p + (ok ? " ✓" : " ✗")).join(", ")})`,
      `${mark(Math.abs(rc.diffPct) < 0.05 ? "ok" : "warn")}Prognóza ${Y0} za celý systém: <b>${bn(rc.modelAll, 2)}</b> vs důvodová zpráva MZ <b>${bn(rc.mz, 2)}</b> (rozdíl ${pct(rc.diffPct, 3)})`,
      `${mark("ok")}Součet 7 pojišťoven = celý systém (${bn(rc.sumInsurers, 2)})`,
      `${mark("ok")}Příjmy ${Y0} celkem ${bn(rc.incomeModel, 1)} = predikce MZ ${bn(rc.incomeMz, 1)}`,
      `${mark("info")}Čerpání plánu ${Ym1} za 1. pololetí (${insName(state.ins)}): ${nf(1).format(h1)} % (pololetí není polovina roku, část nákladů jsou dohadné položky)`,
    ].map((x) => `<li>${x}</li>`).join("");
  }

  // ------------------------------------------------------------ metodika
  function renderMethod() {
    // všechny roky, čísla a zdroje se skládají z dat (DATA.meta, DATA.mz), ne natvrdo
    const mzT = D.mz[Y0], dc = D.meta.decrees || {};
    const dName = (y) => (dc[y] && dc[y].name) || `Důvodová zpráva k ÚV ${y}`;
    const page = (y) => (dc[y] && dc[y].tablePage ? `str. ${dc[y].tablePage}` : "");
    const acts = Object.keys(dc).sort().map((y) => dc[y].act).filter(Boolean);
    const per = (k) => M.PERIODS.find((p) => p.key === k);
    const perName = (p) => ({ actual: "VZ", plan: "ZPP", expected: "OS" }[p.kind] ? `${{ actual: "VZ", plan: "ZPP", expected: "OS" }[p.kind]} ${p.year}` : `${p.label} ${p.year}`);
    const funds = mzT.other_funds ? `fond prevence a ostatní fondy z ${nf(1).format(mzT.other_funds[0] / 1e6)} na ${nf(1).format(mzT.other_funds[1] / 1e6)} mld. Kč` : "beze změny (MZ neuvádí růst fondů)";
    const wages = M.OUTLOOK.map((y) => `${nf(1).format(D.mfWages[y])} %`).join(" a ");
    const MU = M.uncertainty("ALL"), MS = M.uncertainty(state.ins), MF = M.forecast(state.ins, state.opt);
    const decreeList = [Ym2, Ym1, Y0].filter((y) => dc[y]).map((y) => `${dName(y)} (${[page(y), y === Y0 && dc[y].sensitivityPages ? `citlivostní analýza str. ${dc[y].sensitivityPages}` : ""].filter(Boolean).join(", ")})`).join("; ");
    document.getElementById("method").innerHTML = `
      <h2>Jak počítáme</h2>
      <p class="hint">Cílový rok vyhlášky: <b>${Y0}</b>. Roky i čísla na této stránce se berou z dat (<code>data/config.json</code> → <code>web/data.js</code>).</p>
      <p><b>1. Výchozí částky.</b> Náklady každé pojišťovny po druzích péče ze zdravotně pojistného plánu ${Ym1} (příloha 11). Ve výchozím nastavení je korigujeme stejně jako MZ na očekávanou skutečnost ${Ym1} (poměr OS ${Ym1} / ZPP ${Ym1} po segmentech z tabulky${page(Y0) ? " na " + page(Y0) : ""} ${dName(Y0).replace("Důvodová zpráva", "důvodové zprávy")}).</p>
      <p><b>2. Růst podle vyhlášky.</b> <code>náklady ${Y0} = základ ${Ym1} × index segmentu</code>. Index je poměr odhadu ${Y0} a očekávané skutečnosti ${Ym1} z tabulky MZ. Vyhláška sama neuvádí jedno číslo, ceny stanovuje hodnotou bodu, kapitací, základní sazbou nebo stropem úhrady. MZ je převádí na růst segmentu a ten přebíráme, aby výsledek seděl s oficiálním dopadem (${nf(2).format(mzT.total[1] / 1e6)} mld. Kč).</p>
      <p><b>3. Příjmy.</b> Predikce MZ ${nf(mzT.income % 1e6 ? 1 : 0).format(mzT.income / 1e6)} mld. Kč pro rok ${Y0} rozdělená podle podílu pojišťovny na příjmech v plánu ${Ym1} (předpoklad stabilního přerozdělování).</p>
      <p><b>4. Ostatní čerpání</b> (fondy, provoz) roste jako u MZ: ${funds}.</p>
      <p><b>5. Saldo</b> = příjmy − náklady na zdravotní služby − ostatní čerpání + vybrané položky citlivostní analýzy MZ.</p>
      <p><b>Standardizovaní pojištěnci</b> (srovnání pojišťoven). Pojištěnci přepočtení podle nákladovosti: starší a chronicky nemocní se počítají víc, mladí a zdraví méně. Pojistné po přerozdělení se mezi pojišťovny dělí právě podle nich, proto je počítáme jako <code>všichni pojištěnci × podíl pojišťovny na pojistném po přerozdělení</code> (ř. 3 Základního fondu, ZPP ${Ym1}). Náklady na standardizovaného pojištěnce lze mezi pojišťovnami srovnávat bez vlivu věkové struktury. Saldo ani náklady v mld. Kč se tím nemění.</p>
      <p><b>Rozpětí salda.</b> Ukazuje, jak moc se model mýlil na minulých letech, přenesené na saldo ${Y0}. Nejde o statistický interval spolehlivosti s danou pravděpodobností, ale o typickou chybu modelu.</p>
      <ul>
        <li><b>Náklady:</b> chyba testu na roce ${MU.btYear} (skutečnost ${Ym3} × indexy ÚV ${MU.btYear} proti skutečnosti ${MU.btYear}). Každá pojišťovna má vlastní chybu, ale aspoň chybu za celý systém (${nf(2).format(MU.systemCostPct)} %), protože jeden rok je jen jedno měření.</li>
        <li><b>Příjmy:</b> chyba vlastního odhadu příjmů MZ pro rok ${Ym2} (${nf(2).format(MU.mzIncPct)} %) a posun podílu pojišťovny na příjmech mezi lety ${Ym3} a ${Ym2} (model počítá se stálým podílem).</li>
        <li><b>Spojení:</b> <code>rozpětí = saldo ± √((chyba nákladů × náklady)² + (chyba příjmů × příjmy)²)</code>. Výhled ${Yp1} a ${Yp2} má pásmo širší (× √2 a × √3), protože chyby se s roky sčítají.</li>
        <li>Pro ${insName(state.ins)}: náklady ±${nf(2).format(MS.costPct)} %, příjmy ±${nf(2).format(MS.incPct)} %, saldo ${Y0} ${rng(MF.band)}.</li>
      </ul>
      <p><b>6. Výhled ${Yp1}–${Yp2}</b> není vyhláška. Náklady rostou indexy ÚV ${Y0} (nebo zvoleným tempem), příjmy rostou s objemem mezd a platů podle predikce MF (${wages}).</p>
      <h2>Ověření</h2>
      <p>Rok ${Ym2}: skutečnost ${Ym3} × růsty z ${dName(Ym2).replace("Odůvodnění k", "odůvodnění").replace("Důvodová zpráva k", "DZ")} porovnaná se skutečností ${Ym2}. Rok ${Ym1}: očekávaná skutečnost ${Ym2} × růsty z ${dName(Ym1).replace("Důvodová zpráva k", "DZ").replace("Odůvodnění k", "odůvodnění")} porovnaná s plány pojišťoven. Všechny sešity procházejí kontrolou, že součet segmentů dává řádek „celkem“.</p>
      <h2>Zdroje</h2>
      <ul>
        <li>Úhradové vyhlášky${acts.length ? " č. " + acts.join(", ") : ""} a jejich odůvodnění (MZ ČR)</li>
        <li>${decreeList}</li>
        <li>Náklady na zdravotní služby a Základní fond zdravotního pojištění: ${M.PERIODS.map(perName).join(", ")}</li>
        <li>${D.meta.mfSource || "Makroekonomická predikce MF ČR (objem mezd a platů)"}</li>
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
  // z Nemocnic rovnou do scénáře pro tutéž nemocnici (režim „Nemocnice“, vybraná nemocnice zůstane)
  document.getElementById("hospToScen").onclick = () => {
    state.scenMode = "hosp";
    if (!activePresets().some((p) => p.id === state.preset)) state.preset = null;
    showTab("scenare");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Odhad úhrad nemocnice na roky T−1 a T. Nemocnice roste stejně jako segment za celý systém:
  //   akutní péče = nem + jpl (jednodenní péče je samostatně až od 2026), centrové léky = nem_cl.
  //   T−1 = skutečnost × (základ T−1 / skutečnost T−2) – základ T−1 stejný jako v prognóze (ZPP T−1, příp. korekce MZ)
  //   T   = T−1 × index ÚV T vč. úprav ze záložky Scénáře
  // ins = pojišťovna, podle jejíchž plateb za nemocniční péči se úhrada počítá (výchozí celý systém)
  function hospForecast(h, opt, ins) {
    const vz25 = D.costs[KP.a2][ins || "ALL"].seg;
    const b26 = M.baseFor(ins || "ALL", opt.baseMode), base26 = (k) => b26[k] || 0;
    const part = (keys) => {
      const a25 = keys.reduce((a, k) => a + (vz25[k] || 0), 0);
      const a26 = keys.reduce((a, k) => a + base26(k), 0);
      const a27 = keys.reduce((a, k) => a + base26(k) * M.segIndexT(k, opt), 0);
      return { i26: a26 / a25, i27: a27 / a26, sys25: a25 };
    };
    const acute = part(["nem", "jpl"]), cl = part(["nem_cl"]);
    // centrové léky: když je nemocnice neuvádí zvlášť (centreDrugs = null), roste celá úhrada indexem akutní péče
    const clBase = h.centreDrugs == null ? 0 : h.centreDrugs;
    const v25 = { acute: h.zp - clBase, cl: clBase };
    const v26 = { acute: v25.acute * acute.i26, cl: v25.cl * cl.i26 };
    const v27 = { acute: v26.acute * acute.i27, cl: v26.cl * cl.i27 };
    const tot = (v) => v.acute + v.cl;
    return { acute, cl, v25, v26, v27, t25: tot(v25), t26: tot(v26), t27: tot(v27), sysShare: (h.zp / (acute.sys25 + cl.sys25)) * 100 };
  }

  // barvy koláče výnosů: úhrady pojišťoven v odstínech žluté (u NOC jedna za každého člena),
  // ostatní výnosy v neutrálních odstínech; každá položka má jinou barvu
  function hospRevColors(items) {
    const zp = ["#f5b800", "#ffdc5c", "#a87900", "#ffeeb0"], other = [C.ink, C.grayDark, C.violet, C.gray, "#d9d9de", "#5c5d68"];
    let iz = 0, io = 0;
    return items.map((r) => (r.zp ? zp[iz++ % zp.length] : other[io++ % other.length]));
  }
  function renderHospitals() {
    const h = H[state.hosp];
    const banner = document.getElementById("hospBanner");
    if (!h) { banner.hidden = false; banner.textContent = "Chybí data nemocnic (web/hospitals.js). Spusťte tools/build_hospitals.py."; return; }
    hospSel.value = h.key;
    const hy = h.history.map((r) => r.year);
    document.getElementById("hospZpTitle").textContent = `Úhrady pojišťoven: skutečnost ${h.year} a odhad ${Ym1}–${Y0}`;
    document.getElementById("hospRevTitle").textContent = `Struktura výnosů ${h.year}`;
    document.getElementById("hospHistTitle").textContent = `Hospodaření ${hy[0]}–${hy[hy.length - 1]}`;
    document.getElementById("hospCostTitle").textContent = `Struktura nákladů ${h.year}`;
    document.getElementById("hospStatsTitle").textContent = `Vybrané ukazatele ${h.year}`;

    const f = hospForecast(h, state.opt), fd = hospForecast(h, M.DEFAULTS);
    const last = h.history[h.history.length - 1];
    const changed = Math.abs(f.t27 - fd.t27) > 1;
    const g27 = growth(f.t27, f.t25);
    const scen = changed ? ` Nastavený scénář to mění o <b>${f.t27 >= fd.t27 ? "+" : "−"}${nf(0).format(Math.abs(f.t27 - fd.t27) / 1e3)} mil. Kč</b> proti vyhlášce.` : "";
    document.getElementById("hospHero").innerHTML = `
      <div>
        <div class="eyebrow"><span class="status ${cls(g27)}">${g27 >= 0 ? "+" : "−"}${nf(1).format(Math.abs(g27))} % proti ${h.year}</span>Úhrady pojišťoven ${Y0} · ${h.short}</div>
        <div class="big"><span id="hospNum">${nf(2).format(f.t27 / 1e6)}</span><span class="unit">mld. Kč</span></div>
        <p class="verdict">${h.name} dostane v roce ${Y0} od všech pojišťoven odhadem <b>${bn(f.t27, 2)}</b>, o ${nf(1).format(Math.abs(g27))} % ${g27 >= 0 ? "víc" : "méně"} než v roce ${h.year}. Úhrady pojišťoven tvoří ${nf(1).format(h.zpShare)} % jejích výnosů.${scen}</p>
        <div class="hero-actions">
          <button class="btn-light" data-go="scenare" data-scen="hosp">Upravit růst ve Scénářích →</button>
          <a class="btn-ghost" href="${h.sourceUrl}" target="_blank" rel="noopener">Výroční zpráva ${h.year} ↗</a>
        </div>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><div class="l">Úhrady pojišťoven ${h.year}</div><div class="v">${bn(h.zp, 2)}</div><div class="d">skutečnost · IČ ${h.ico}</div></div>
        <div class="hero-stat"><div class="l">Výsledek hospodaření ${last.year}</div><div class="v"><span class="${cls(last.result)}">${nf(1).format(last.result / 1e3)} mil.</span></div><div class="d">${nf(1).format((last.result / last.revenue) * 100)} % výnosů</div></div>
      </div>`;
    countTo(document.getElementById("hospNum"), "hosp" + h.key, f.t27, (v) => nf(2).format(v / 1e6), 0);
    document.getElementById("hospKpis").innerHTML = [
      kpi(`Odhad úhrad ${Ym1}`, bn(f.t26, 2), pct(growth(f.t26, f.t25)) + ` proti ${h.year}`),
      h.centreDrugs == null
        ? kpi(`Z toho centrové léky ${Y0}`, "neuvádí", "výroční zpráva je nemá zvlášť", "warn")
        : kpi(`Z toho centrové léky ${Y0}`, bn(f.v27.cl, 2), pct(growth(f.v27.cl, f.v25.cl)) + ` proti ${h.year}`),
      kpi("Podíl na úhradách nemocnicím v ČR", nf(2).format(f.sysShare) + " %", `vs. segmenty nemocnice + centrové léky ${Ym2}, orientačně`, "warn"),
    ].join("");

    chart("chHospZp", {
      type: "bar",
      data: {
        labels: [`${h.year} skutečnost`, `${Ym1} odhad`, `${Y0} odhad`],
        datasets: [
          // skládaný sloupec: centrové léky nahoře zaoblené jen shora, akutní péče pod nimi bez zaoblení nahoře
          { label: "Akutní péče a ostatní úhrady", data: [f.v25.acute, f.v26.acute, f.v27.acute].map((v) => v / 1e6), backgroundColor: C.accent, barPercentage: 0.55,
            borderRadius: h.centreDrugs != null ? { topLeft: 0, topRight: 0, bottomLeft: 8, bottomRight: 8 } : 8 },
          { label: "Centrové léky", data: [f.v25.cl, f.v26.cl, f.v27.cl].map((v) => v / 1e6), backgroundColor: C.ink, barPercentage: 0.55,
            borderRadius: { topLeft: 8, topRight: 8, bottomLeft: 0, bottomRight: 0 } },
        ].filter((ds) => h.centreDrugs != null || ds.label !== "Centrové léky"),
      },
      options: {
        maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: "mld. Kč" } } },
        plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${nf(2).format(c.raw)} mld. Kč`, footer: (items) => `Celkem: ${nf(2).format(items.reduce((a, i) => a + i.raw, 0))} mld. Kč` } } },
      },
    });

    chart("chHospRev", {
      type: "doughnut",
      data: { labels: h.revenue.map((r) => r.label), datasets: [{ data: h.revenue.map((r) => r.value / 1e3), backgroundColor: hospRevColors(h.revenue), borderColor: "#fff", borderWidth: 2 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "right" }, tooltip: { callbacks: { label: (c) => `${c.label}: ${nf(0).format(c.raw)} mil. Kč (${nf(1).format(h.revenue[c.dataIndex].pct)} %)` } } } },
    });

    const idx = (v) => nf(4).format(v);
    document.getElementById("hospCalc").innerHTML =
      `<tr><th>Část úhrad</th><th>${h.year} mil. Kč</th><th>Index ${Ym1}</th><th>${Ym1} mil. Kč</th><th>Index ${Y0} (ÚV ${Y0} + scénář)</th><th>${Y0} mil. Kč</th><th>Změna ${Y0}/${h.year}</th></tr>` +
      (h.centreDrugs == null
        ? [["Všechny úhrady <span class='ref'>segmenty nem + jpl · centrové léky nejsou ve zprávě zvlášť</span>", "acute", f.acute]]
        : [["Akutní péče a ostatní úhrady <span class='ref'>segmenty nem + jpl</span>", "acute", f.acute], ["Centrové léky <span class='ref'>segment nem_cl · odhad podle nákladů na centrové léky</span>", "cl", f.cl]])
        .map(([l, k, p]) => `<tr><td>${l}</td><td>${mil(f.v25[k])}</td><td>${idx(p.i26)}</td><td>${mil(f.v26[k])}</td><td>${idx(p.i27)}</td><td>${mil(f.v27[k])}</td><td>${pct(growth(f.v27[k], f.v25[k]))}</td></tr>`).join("") +
      `<tr class="total"><td>Celkem úhrady pojišťoven</td><td>${mil(f.t25)}</td><td></td><td>${mil(f.t26)}</td><td></td><td>${mil(f.t27)}</td><td>${pct(growth(f.t27, f.t25))}</td></tr>`;

    // levá osa: nejmenší rozpětí v celých mld. Kč, které pokryje výnosy i náklady této nemocnice
    const hv = h.history.flatMap((r) => [r.revenue / 1e6, r.costs / 1e6]);
    const yMin = Math.floor(Math.min(...hv)), yMax = Math.max(Math.ceil(Math.max(...hv)), yMin + 1);
    // mezi dolní a horní hranicí aspoň 3 čáry (aspoň 4 dílky): největší „hezký“ krok, který to splní
    const ySpan = yMax - yMin;
    const yStep = [5, 2, 1, 0.5, 0.25, 0.2, 0.1].find((st) => ySpan / st >= 4 && Math.abs(ySpan / st - Math.round(ySpan / st)) < 1e-9) || 0.1;
    const yDec = yStep >= 1 ? 0 : yStep >= 0.5 || yStep === 0.2 || yStep === 0.1 ? 1 : 2;
    chart("chHospHist", {
      data: {
        labels: h.history.map((r) => r.year),
        datasets: [
          // výsledek (černá čára) se kreslí před sloupci: nižší order = navrchu
          { type: "line", label: "Výsledek (mil. Kč)", data: h.history.map((r) => r.result / 1e3), borderColor: C.ink, backgroundColor: C.ink, yAxisID: "y2", tension: 0, order: 0 },
          { type: "bar", label: "Výnosy", data: h.history.map((r) => r.revenue / 1e6), backgroundColor: C.accent, order: 1 },
          { type: "bar", label: "Náklady", data: h.history.map((r) => r.costs / 1e6), backgroundColor: C.gray, order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        scales: {
          y: { min: yMin, max: yMax, ticks: { stepSize: yStep, callback: (v) => nf(yDec).format(v) }, title: { display: true, text: "mld. Kč" } },
          y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "výsledek mil. Kč" } },
        },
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
      (last.receivablesZp != null ? `<tr><td>Pohledávky vůči ZP k 31. 12. ${last.year}</td><td>${mil(last.receivablesZp)} mil. Kč</td></tr>`
        : last.receivablesTrade != null ? `<tr><td>Pohledávky z obchodního styku k 31. 12. ${last.year}</td><td>${mil(last.receivablesTrade)} mil. Kč</td></tr>` : "");
    document.getElementById("hospNotes").innerHTML = [
      ...h.notes,
      `Odhad ${Ym1}–${Y0} předpokládá, že nemocnice roste stejně jako celý segment. Skutečnost záleží na jejích smlouvách s pojišťovnami a úhradových dodatcích.`,
      "Úhrady nemocnice zahrnují i ambulantní péči, podíl na systému je proto jen orientační.",
      ...(String(h.year) !== Ym2 ? [`Data nemocnice jsou za rok ${h.year}, růst počítáme od systémové skutečnosti ${Ym2}. Pro přesnější odhad doplňte výroční zprávu za ${Ym2}.`] : []),
    ].map((n) => `<li>${n}</li>`).join("");
  }

  const RENDERERS = { prehled: renderOverview, struktury: renderStruct, pojistovny: renderInsurers, scenare: renderScen, overeni: renderCheck, nemocnice: renderHospitals, metodika: renderMethod };
  function render() {
    paintIns();
    const active = document.querySelector(".tab.active").id;
    // záložka Nemocnice počítá za všechny pojišťovny dohromady, výběr pojišťovny tam nemá smysl
    const noIns = isHospTab();
    document.body.classList.toggle("on-scen", active === "scenare");
    document.body.classList.toggle("scen-hosp", active === "scenare" && noIns);
    document.querySelectorAll("#scenModeSeg [data-mode]").forEach((x) => {
      const on = x.dataset.mode === state.scenMode;
      x.classList.toggle("on", on); x.setAttribute("aria-checked", on ? "true" : "false");
    });
    document.body.classList.toggle("no-ins", noIns);
    // Srovnání pojišťoven ukazuje všechny pojišťovny, Metodika na pojišťovně nezávisí: výběr tam nedává smysl
    document.body.classList.toggle("no-picker", active === "pojistovny" || active === "metodika" || active === "ai");
    sel.disabled = noIns;
    const fn = RENDERERS[active];
    if (fn) fn();
    paintRanges();
    paintSegmented();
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
    syncControls();
    render();
  }
  function showTab(id) { activateTab(id, { push: true }); }

  // Statické texty v index.html jsou napsané pro ÚV 2027. Při jiném cílovém roku se všechny roky
  // v textech a popiscích posunou o stejný počet let (kromě míst s data-noshift, např. patička).
  function shiftStaticYears() {
    const delta = T - 2027;
    const sh = (t) => t.replace(/\b(20[2-3]\d)\b/g, (m) => String(+m + delta));
    if (delta) {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement.closest("[data-noshift], script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeValue = sh(n.nodeValue);
      document.querySelectorAll("[aria-label], [placeholder], [title]").forEach((el) => {
        if (el.closest("[data-noshift]")) return;
        ["aria-label", "placeholder", "title"].forEach((a) => el.hasAttribute(a) && el.setAttribute(a, sh(el.getAttribute(a))));
      });
      document.title = sh(document.title);
      const md = document.querySelector('meta[name="description"]');
      if (md) md.content = sh(md.content);
    }
    const dy = Object.keys(D.mz).sort();
    const fd = document.getElementById("footData");
    if (fd) fd.textContent = `Data: MZ ČR (úhradové vyhlášky a důvodové zprávy ${dy[0]}–${dy[dy.length - 1]}), výroční zprávy a zdravotně pojistné plány pojišťoven${D.meta.mfSource ? ", " + D.meta.mfSource.split(",").slice(0, 2).join(",").replace("Makroekonomická predikce MF ČR", "MF ČR (makroekonomická predikce") + ")" : ""}.`;
  }
  // ------------------------------------------------------------ export do PDF
  // Používá tisk prohlížeče („Uložit jako PDF“): grafy jsou ostré, text zůstane text a nic se neinstaluje.
  // "tab" = aktuální záložka, "all" = všechny záložky kromě AI pod sebou, každá od nové stránky.
  const pdfBtn = document.getElementById("pdfBtn"), pdfMenu = document.getElementById("pdfMenu");
  const tabTitle = (id) => {
    const b = document.querySelector(`#tabs button[data-tab="${id}"]`);
    return b ? (b.querySelector(".lbl") || b).textContent : id;
  };
  function scenarioSummary() {
    const o = state.opt, parts = [];
    const preset = PRESETS.find((p) => p.id === state.preset);
    if (o.baseMode === "zpp") parts.push("základ: čistý plán pojišťoven");
    if (o.baseMode === "own") parts.push(`základ: nezávislý odhad skutečnosti ${Ym1}`);
    if (o.incomeAdjPct) parts.push(`příjmy ${Y0} ${pct(o.incomeAdjPct)}`);
    Object.entries(o.groupAdjPct || {}).filter(([, v]) => v).forEach(([g, v]) => parts.push(`${g} ${pct(v).replace("%", "p. b.")}`));
    SENS.filter((x) => o.sensitivity[x.id]).forEach((x) => parts.push(x.label));
    if (o.outlookCostPct != null) parts.push(`výhled: náklady ${pct(o.outlookCostPct)} ročně`);
    if (o.outlookIncomeAdjPct) parts.push(`výhled: příjmy ${pct(o.outlookIncomeAdjPct).replace("%", "p. b.")} proti mzdám`);
    if (typeof imported === "string" && imported) parts.push(`vlastní data: ${imported}`);
    if (!parts.length) return preset ? preset.name : "podle vyhlášky (bez úprav)";
    return (preset ? preset.name + ": " : "") + parts.join(" · ");
  }
  // počká, až podmínka platí (nebo vyprší čas); setTimeout místo requestAnimationFrame,
  // protože ten se na kartě na pozadí nevolá
  const until = (cond, ms) => new Promise((res) => {
    const t0 = Date.now();
    (function tick() { if (cond() || Date.now() - t0 > ms) res(cond()); else setTimeout(tick, 50); })();
  });
  // je plátno grafu opravdu nakreslené (má aspoň nějaké neprůhledné pixely)?
  function drawn(cv) {
    if (!cv.width || !cv.height) return false;
    try {
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      for (let k = 3; k < d.length; k += 64) if (d[k]) return true;
    } catch (e) { return true; }
    return false;
  }
  let exporting = false;
  async function exportPdf(mode) {
    pdfMenu.hidden = true; pdfBtn.setAttribute("aria-expanded", "false");
    if (exporting) return;
    exporting = true;
    // náhled tisku se otevře až po načtení a vykreslení grafů; do té doby ukazujeme, že se pracuje
    const wait = document.createElement("div");
    wait.className = "pdf-wait no-print";
    wait.setAttribute("role", "status");
    wait.textContent = "Připravuji PDF, načítám grafy…";
    document.body.appendChild(wait);
    const active = document.querySelector(".tab.active").id;
    const tabs = mode === "all" ? Object.keys(RENDERERS) : [active];
    await until(() => !!window.Chart, 8000); // knihovna grafů z CDN
    if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 3000))]);
    const f = M.forecast(state.ins, state.opt);
    const link = location.origin + location.pathname + scenarioToHash();
    const now = new Date().toLocaleString("cs-CZ", { dateStyle: "long", timeStyle: "short" });
    document.getElementById("printHead").innerHTML = `
      <h1>Simulátor dopadů úhradové vyhlášky ${Y0}${mode === "all" ? "" : " · " + tabTitle(active)}</h1>
      <div class="meta">Pojišťovna: <b>${insName(state.ins)}</b> · Scénář: <b>${scenarioSummary()}</b> · Saldo ${Y0}: <b>${bn(f.saldo, 2)}</b> (rozpětí ${rng(f.band)})<br>
      Vytvořeno ${now} · odkaz na scénář: ${link.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</div>`;
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("data-print-title", tabTitle(t.id)));
    // bez animace, jinak by se do PDF dostaly napůl nakreslené grafy
    const anim = window.Chart ? Chart.defaults.animation : null;
    if (window.Chart) Chart.defaults.animation = false;
    // grafy se vykreslí v šířce stránky A4 (Chart.js bere velikost z kontejneru), pak teprve tisk
    document.body.classList.add("printing");
    if (mode === "all") document.body.classList.add("print-all");
    // každou záložku vykreslíme viditelnou, aby grafy měly správnou velikost
    tabs.forEach((id) => { document.getElementById(id).classList.add("active"); RENDERERS[id](); });
    Object.values(charts).forEach((c) => c && c.resize && c.resize());
    const done = () => {
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("print-all", "printing");
      clearSnapshots();
      if (window.Chart) Chart.defaults.animation = anim;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === active));
      render();
    };
    window.addEventListener("afterprint", done);
    // počkat, až jsou všechny grafy na tištěných záložkách nakreslené (nejvýš 5 s)
    const canvases = () => tabs.flatMap((id) => [...document.querySelectorAll(`#${id} .chart canvas`)]);
    const allDrawn = await until(() => canvases().every(drawn), 5000);
    if (!allDrawn) wait.textContent = "Některé grafy se nenačetly, otevírám tisk bez nich…";
    // Grafy do tisku jako obrázky: Chart.js při přepnutí do tisku mění velikost plátna a stihne ho
    // vymazat dřív, než se překreslí. Obrázky se dekódují asynchronně – tisk až po jejich načtení.
    await snapshotCharts();
    // sbalené části (slovníček) otevřít už teď, aby keepTogether měřil skutečnou výšku; zavře je afterprint
    document.querySelectorAll("details:not([open])").forEach((d) => { d.open = true; d.dataset.printOpened = "1"; });
    keepTogether();
    wait.remove();
    exporting = false;
    window.print();
  }
  pdfBtn.onclick = (e) => {
    e.stopPropagation();
    pdfMenu.hidden = !pdfMenu.hidden;
    pdfBtn.setAttribute("aria-expanded", String(!pdfMenu.hidden));
  };
  pdfMenu.addEventListener("click", (e) => { const b = e.target.closest("[data-pdf]"); if (b) exportPdf(b.dataset.pdf); });
  document.addEventListener("click", (e) => { if (!pdfMenu.hidden && !e.target.closest(".export")) { pdfMenu.hidden = true; pdfBtn.setAttribute("aria-expanded", "false"); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pdfMenu.hidden) { pdfMenu.hidden = true; pdfBtn.focus(); } });
  // grafy přizpůsobit šířce stránky i při tisku přes Ctrl+P
  // tisk přes Ctrl+P (bez tlačítka): grafy přepočítat na šířku stránky a po tisku vrátit
  // Vrací Promise, která se splní, až jsou všechny obrázky načtené. Plátno se v tisku skryje jen
  // u grafu, jehož obrázek je opravdu načtený (třída ready), jinak se vytiskne samo plátno.
  function snapshotCharts() {
    clearSnapshots();
    const waits = [];
    document.querySelectorAll("main .chart canvas").forEach((cv) => {
      if (!cv.width || !cv.height) return;
      try {
        const img = new Image();
        img.className = "print-img";
        img.alt = "";
        img.src = cv.toDataURL("image/png");
        cv.after(img);
        const ready = () => img.naturalWidth && img.classList.add("ready");
        waits.push((img.decode ? img.decode() : new Promise((r) => (img.onload = r))).then(ready, ready));
      } catch (e) { /* plátno nejde přečíst – v tisku zůstane samo plátno */ }
    });
    document.body.classList.add("has-snapshots");
    // pojistka: nečekat déle než 1,5 s
    return Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 1500))]);
  }
  // Karta s tabulkou, která se vejde na jednu stránku A4, se v tisku nerozdělí (class keep).
  // Delší tabulky se zalomit musí. Výška stránky A4 bez okrajů je asi 1015 px, necháme rezervu.
  // Celé na jedné stránce zůstanou jen krátké tabulky (do třetiny stránky A4, ~340 px), aby po nich
  // nezůstávala velká prázdná místa. Delší tabulky se normálně zalomí po řádcích.
  function keepTogether() {
    const SHORT = 340;
    document.querySelectorAll("main .card").forEach((c) => {
      if (!c.querySelector("table") || !c.offsetHeight) return;
      if (c.offsetHeight < SHORT) { c.classList.add("keep"); return; }
      c.querySelectorAll(".tablewrap").forEach((w) => w.offsetHeight > 0 && w.offsetHeight < SHORT && w.classList.add("keep"));
    });
  }
  function clearSnapshots() {
    document.querySelectorAll("main .keep").forEach((c) => c.classList.remove("keep"));
    document.querySelectorAll("img.print-img").forEach((i) => i.remove());
    document.body.classList.remove("has-snapshots");
  }
  // tisk přes Ctrl+P (bez tlačítka): grafy se vytisknou jako obrázky v aktuální podobě
  window.addEventListener("beforeprint", () => {
    if (document.body.classList.contains("printing")) return; // řeší exportPdf
    document.body.classList.add("printing-ctrlp");
    snapshotCharts();
  });
  window.addEventListener("afterprint", () => {
    if (!document.body.classList.contains("printing-ctrlp")) return;
    document.body.classList.remove("printing-ctrlp");
    clearSnapshots();
  });

  // v PDF (tisku) musí být vidět i sbalené části, např. slovníček pojmů; po tisku je zase sbalíme
  window.addEventListener("beforeprint", () => {
    document.querySelectorAll("details:not([open])").forEach((d) => { d.open = true; d.dataset.printOpened = "1"; });
  });
  window.addEventListener("afterprint", () => {
    document.querySelectorAll("details[data-print-opened]").forEach((d) => { d.open = false; delete d.dataset.printOpened; });
  });

  // ------------------------------------------------------------ import vlastních souborů
  // Uživatel nahraje soubor a podle něj se upraví parametry výpočtu (jen v tomto prohlížeči, nic se neukládá):
  //  - scénář (.json): pojišťovna a posuvníky (stejný tvar, jaký dává „Stáhnout aktuální scénář“)
  //  - parametry vyhlášky MZ (.json ve tvaru data/mz/uv<rok>.json): indexy segmentů, příjmy, fondy
  //  - indexy segmentů (.csv): segment + index / růst v % / základ a odhad
  // dvě tlačítka: „Přidat vyhlášku“ (parametry MZ, indexy) a „Přidat data“ (sešity pojišťoven, scénář)
  const IMP = ["Uv", "Data"].map((k) => ({ btn: document.getElementById(`imp${k}Btn`), menu: document.getElementById(`imp${k}Menu`) }));
  const impUvFile = document.getElementById("impUvFile"), impScenFile = document.getElementById("impScenFile"), impStatus = document.getElementById("impStatus");
  const MZ_ORIG = JSON.parse(JSON.stringify(D.mz)); // všechny roky, import může změnit kterýkoli
  let imported = null; // popis importu pro hlavičku PDF
  const segKey = (v) => {
    const t = String(v || "").trim().toLowerCase();
    const s = SEGS.find((x) => x.key.toLowerCase() === t || x.name.toLowerCase() === t);
    return s && s.key;
  };
  const numCz = (v) => { const n = parseFloat(String(v ?? "").replace(/\s| /g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
  function setMenuOpen(m, open) { m.menu.hidden = !open; m.btn.setAttribute("aria-expanded", String(open)); }
  const closeMenus = (except) => IMP.forEach((m) => m !== except && setMenuOpen(m, false));
  // povinný rok: u vyhlášky rok ÚV (jen roky, pro které simulátor parametry má), u dat rok, ke kterému patří
  const IMP_YEAR = { uv: document.getElementById("impUvYear"), data: document.getElementById("impDataYear") };
  function yearError(kind, text) {
    const el = IMP_YEAR[kind], msg = document.getElementById(kind === "uv" ? "impUvYearMsg" : "impDataYearMsg");
    el.classList.toggle("bad", !!text); msg.hidden = !text; msg.textContent = text || "";
    if (text) { const m = IMP[kind === "uv" ? 0 : 1]; closeMenus(m); setMenuOpen(m, true); el.focus(); }
  }
  function needYear(kind) {
    const y = String(IMP_YEAR[kind].value || "").trim();
    let err = "";
    if (!/^\d{4}$/.test(y)) err = "Nejdřív napište rok, ke kterému soubor patří.";
    else if (kind === "uv" && !D.mz[y]) err = `Simulátor má parametry vyhlášek pro roky ${Object.keys(D.mz).join(", ")}. Pro jiný rok nahrajte sešity s vlastním config.json přes „Přidat data“.`;
    yearError(kind, err);
    return err ? null : y;
  }
  Object.entries(IMP_YEAR).forEach(([kind, el]) => {
    el.addEventListener("input", () => { if (el.classList.contains("bad")) needYear(kind); });
    el.addEventListener("click", (e) => e.stopPropagation());
  });
  function impMsg(html, ok = true) {
    impStatus.className = "banner " + (ok ? "ok" : "warn");
    impStatus.innerHTML = html;
    impStatus.hidden = false;
  }
  const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // nové indexy segmentů pro cílový rok: index = odhad / základ, základ (OS) zůstává
  function applyIndexes(idx, year) {
    const mzT = D.mz[year];
    Object.entries(idx).forEach(([k, i]) => { if (mzT.seg[k]) mzT.seg[k][1] = mzT.seg[k][0] * i; });
    mzT.total[1] = Object.values(mzT.seg).reduce((a, v) => a + v[1], 0);
    return Object.keys(idx).length;
  }
  function importCsv(text, name, year = String(Y0)) {
    const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error("Soubor CSV je prázdný.");
    const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
    const head = lines[0].split(sep).map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
    const cSeg = col("segment", "klic", "klíč", "key", "druh"), cIdx = col("index"), cPct = col("rust", "růst", "rust_pct", "růst_%"), cBase = col("zaklad", "základ", "base"), cFc = col("odhad", "forecast");
    if (cSeg < 0 || (cIdx < 0 && cPct < 0 && (cBase < 0 || cFc < 0))) throw new Error("CSV musí mít sloupec „segment“ a k němu „index“, „rust_pct“, nebo „zaklad“ a „odhad“. Stáhněte si vzor.");
    const idx = {}, bad = [];
    lines.slice(1).forEach((l, n) => {
      const c = l.split(sep);
      const k = segKey(c[cSeg]);
      if (!k) { bad.push(`řádek ${n + 2}: neznámý segment „${c[cSeg]}“`); return; }
      let i = null;
      if (cIdx >= 0 && numCz(c[cIdx]) != null) i = numCz(c[cIdx]);
      else if (cPct >= 0 && numCz(c[cPct]) != null) i = 1 + numCz(c[cPct]) / 100;
      else if (cBase >= 0 && cFc >= 0 && numCz(c[cBase])) i = numCz(c[cFc]) / numCz(c[cBase]);
      if (i == null || !(i > 0) || i > 3) { bad.push(`řádek ${n + 2}: chybí nebo nesmyslná hodnota`); return; }
      idx[k] = i;
    });
    if (!Object.keys(idx).length) throw new Error("V CSV není žádný použitelný řádek. " + bad.slice(0, 3).join("; "));
    const n = applyIndexes(idx, year);
    return { what: `indexy ${n} segmentů pro ÚV ${year}`, warn: bad };
  }
  function importJson(text, name, kind, year = String(Y0)) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error("Soubor není platný JSON: " + e.message); }
    const isUv = !!(o && o.seg && typeof o.seg === "object");
    if (kind === "uv" && !isUv) throw new Error("Nejsou to parametry vyhlášky (chybí položka „seg“). Scénář nahrajte přes „Přidat data“.");
    if (kind === "scen" && isUv) throw new Error("Jsou to parametry vyhlášky MZ. Nahrajte je přes „Přidat vyhlášku“.");
    if (isUv) { // parametry MZ
      // base_label obsahuje rok základu (T−1), source rok vyhlášky; spolehlivý je jen „year“ nebo rok v source
      const fy = o.year || (String(o.source || "").match(/20\d\d/) || [])[0];
      if (fy && String(fy) !== year) throw new Error(`Soubor je pro ÚV ${fy}, ale zadali jste rok ${year}. Opravte rok, nebo nahrajte správný soubor.`);
      const mzT = D.mz[year], bad = [];
      let n = 0;
      Object.entries(o.seg).forEach(([k0, v]) => {
        const k = segKey(k0);
        if (!k || !Array.isArray(v) || v.length < 2 || !(+v[0] > 0) || !(+v[1] >= 0)) { if (!k0.startsWith("_")) bad.push(`segment „${k0}“`); return; }
        mzT.seg[k][0] = +v[0]; mzT.seg[k][1] = +v[1];
        if (v.length > 2 && +v[2] > 0) mzT.seg[k][2] = +v[2];
        n++;
      });
      if (!n) throw new Error("V souboru nejsou žádné segmenty ve tvaru [základ, odhad].");
      mzT.total = [Object.values(mzT.seg).reduce((a, v) => a + v[0], 0), Object.values(mzT.seg).reduce((a, v) => a + v[1], 0)];
      if (+o.income > 0) mzT.income = +o.income;
      if (Array.isArray(o.other_funds) && o.other_funds.length === 2) mzT.other_funds = o.other_funds.map(Number);
      return { what: `parametry MZ pro ÚV ${year} (${n} segmentů${+o.income > 0 ? ", příjmy" : ""})`, warn: bad.length ? [`přeskočeno: ${bad.join(", ")}`] : [] };
    }
    // scénář: buď tvar ze „Stáhnout aktuální scénář“, nebo krátký tvar z odkazu (#scenar=)
    const sc = o.scenario || o;
    if (year !== String(Y0)) throw new Error(`Scénář se počítá pro ÚV ${Y0}, zadali jste rok ${year}. Simulátor teď počítá jen ÚV ${Y0}.`);
    if (o.year && String(o.year) !== year) throw new Error(`Scénář je uložený pro ÚV ${o.year}, zadali jste rok ${year}.`);
    const known = ["ins", "baseMode", "incomeAdjPct", "groupAdjPct", "groupAdj", "sensitivity", "outlookCostPct", "outlookIncomeAdjPct", "i", "g", "s", "ia", "oi", "oc", "b"];
    if (!sc || typeof sc !== "object" || !Object.keys(sc).some((k) => known.includes(k))) throw new Error("Neznámý obsah JSON. Očekávám scénář nebo parametry MZ (s položkou „seg“).");
    const groups = sc.groupAdjPct || sc.g || {};
    const sens = Array.isArray(sc.sensitivity) ? sc.sensitivity : Array.isArray(sc.s) ? sc.s : Object.keys(sc.sensitivity || {}).filter((k) => sc.sensitivity[k]);
    const ins = sc.ins || sc.i;
    const warn = [];
    if (ins && !(ins === "ALL" || ins === "SZP" || D.insurers.includes(ins))) warn.push(`neznámá pojišťovna „${ins}“`);
    Object.keys(groups).filter((g) => !GROUPS.includes(g)).forEach((g) => warn.push(`neznámá skupina „${g}“`));
    sens.filter((id) => !SENS.some((x) => x.id === id)).forEach((id) => warn.push(`neznámé riziko „${id}“`));
    applyScenario({
      ins: ins && (ins === "ALL" || ins === "SZP" || D.insurers.includes(ins)) ? ins : state.ins,
      baseMode: ["zpp", "own"].includes(sc.baseMode || sc.b) ? (sc.baseMode || sc.b) : "os",
      incomeAdjPct: +(sc.incomeAdjPct ?? sc.ia) || 0,
      outlookIncomeAdjPct: +(sc.outlookIncomeAdjPct ?? sc.oi) || 0,
      groupAdj: (sc.groupAdj || Object.entries(groups).map(([group, pp]) => ({ group, pp: +pp }))).filter((g) => GROUPS.includes(g.group)),
      sensitivity: sens.filter((id) => SENS.some((x) => x.id === id)),
    });
    const oc = sc.outlookCostPct ?? sc.oc;
    if (oc != null && Number.isFinite(+oc)) { state.opt.outlookCostPct = +oc; syncControls(); }
    return { what: "scénář", warn };
  }
  // soubor na server (vytěžení PDF, čtení .xlsx); srozumitelná chyba, když server neběží
  async function postFile(url, file, year) {
    const fd = new FormData();
    fd.append("file", file, file.name);
    if (year) fd.append("year", year);
    let r;
    try { r = await fetch(url, { method: "POST", body: fd }); }
    catch (err) { throw new Error("server neběží, stránka je jen statické soubory. Spusťte server podle SIMULATOR.md."); }
    let out = null;
    try { out = await r.json(); } catch (err) { /* ne-JSON odpověď */ }
    if (!r.ok) throw new Error((out && out.detail) || (r.status === 404 || r.status === 405 ? "tento server to neumí, spusťte server podle SIMULATOR.md" : `server vrátil ${r.status}`));
    return out;
  }
  // vyhláška z PDF (důvodová zpráva, AI) nebo z .xlsx (tabulka jako CSV) → stejné zpracování jako JSON / CSV
  async function importUvServer(file, year) {
    const pdf = /\.pdf$/i.test(file.name);
    impMsg(pdf ? `Čtu důvodovou zprávu ${esc2(file.name)} (AI, může trvat i minutu)…` : `Čtu sešit ${esc2(file.name)}…`);
    if (!pdf) {
      const out = await postFile("/api/xlsx-table", file);
      const csv = (out.rows || []).map((r) => r.map((c) => String(c).replace(/;/g, ",")).join(";")).join("\n");
      return importCsv(csv, file.name, year);
    }
    const out = await postFile("/api/extract-upload", file);
    const seg = out.segments || {}, ex = out.extracted || {};
    if (!Object.keys(seg).length) throw new Error("V PDF jsem nenašel tabulku nákladů po segmentech. Je to důvodová zpráva k úhradové vyhlášce?");
    if (ex.year && String(ex.year) !== year) throw new Error(`PDF je důvodová zpráva k ÚV ${ex.year}, ale zadali jste rok ${year}.`);
    const o = { seg, year: ex.year || +year };
    if (ex.income_total_mld > 0) o.income = Math.round(ex.income_total_mld * 1e6);
    const r = importJson(JSON.stringify(o), file.name, "uv", year);
    const miss = SEGS.filter((x) => !seg[x.key]).map((x) => x.name);
    if (miss.length) r.warn.push(`v PDF chybí ${miss.length} segmentů, zůstaly původní: ${miss.join(", ")}`);
    if (out.comparison) r.warn.push(`kontrola proti ručně ověřeným hodnotám: shoda ${out.comparison.matched} z ${out.comparison.total}`);
    r.what = r.what.replace("parametry MZ", "parametry MZ vytěžené z PDF");
    return r;
  }
  async function importFile(file, kind, year) {
    try {
      if (kind === "uv" && /\.(pdf|xlsx)$/i.test(file.name)) { finishImport(file, await importUvServer(file, year)); return; }
      if (file.size > 2 * 1024 * 1024) throw new Error("Soubor je větší než 2 MB.");
      const text = await file.text();
      const csv = /\.csv$/i.test(file.name) || (!/\.json$/i.test(file.name) && !text.trim().startsWith("{"));
      if (csv && kind === "scen") throw new Error("Scénář musí být .json. Indexy segmentů (.csv) nahrajte přes „Přidat vyhlášku“.");
      finishImport(file, csv ? importCsv(text, file.name, year) : importJson(text, file.name, kind, year));
    } catch (e) {
      impMsg(`Soubor ${esc2(file.name)} se nepodařilo načíst: ${esc2(e.message)}`, false);
    }
  }
  function finishImport(file, r) {
    imported = `${r.what} ze souboru ${file.name}`;
    if (/segment|MZ/.test(r.what)) document.getElementById("impUvReset").hidden = false;
    impMsg(`Načteno: <b>${esc2(imported)}</b>. Výpočty na všech záložkách se přepočítaly.` +
      (r.warn.length ? `<br><span class="warn">Upozornění: ${esc2(r.warn.slice(0, 5).join("; "))}${r.warn.length > 5 ? " …" : ""}</span>` : ""), !r.warn.length);
    render();
  }
  IMP.forEach((m) => { m.btn.onclick = (e) => { e.stopPropagation(); closeMenus(m); setMenuOpen(m, m.menu.hidden); }; });
  IMP.forEach((m) => m.menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-imp]");
    if (!b) return;
    const what = b.dataset.imp;
    // nahrání souboru jen s vyplněným rokem
    if (what === "uv-file" && !needYear("uv")) return;
    if (["xlsx", "report", "scen-file"].includes(what) && !needYear("data")) return;
    setMenuOpen(m, false);
    if (what === "uv-file") { impUvFile.value = ""; impUvFile.click(); }
    if (what === "scen-file") { impScenFile.value = ""; impScenFile.click(); }
    if (what === "xlsx") { impXlsx.value = ""; impXlsx.click(); }
    if (what === "report") { impReport.value = ""; impReport.click(); }
    if (what === "tpl-csv") {
      const rows = SEGS.map((x) => [x.key, `"${x.name}"`, nf(6).format(M.mzIndex(Y0, x.key)).replace(/\s/g, ""), nf(2).format((M.mzIndex(Y0, x.key) - 1) * 100).replace(/\s/g, "")].join(";"));
      const ty = /^\d{4}$/.test(IMP_YEAR.uv.value) && D.mz[IMP_YEAR.uv.value] ? IMP_YEAR.uv.value : String(Y0);
      download(`indexy-uv${ty}.csv`, "﻿segment;nazev;index;rust_pct\n" + rows.join("\n") + "\n", "text/csv");
    }
    if (what === "tpl-json") {
      const o = state.opt;
      download(`scenar-uv${Y0}.json`, JSON.stringify({ _comment: `Scénář simulátoru ÚV ${Y0}`, year: +Y0, ins: state.ins, baseMode: o.baseMode, incomeAdjPct: o.incomeAdjPct, groupAdjPct: o.groupAdjPct,
        sensitivity: Object.keys(o.sensitivity).filter((k) => o.sensitivity[k]), outlookCostPct: o.outlookCostPct, outlookIncomeAdjPct: o.outlookIncomeAdjPct }, null, 1), "application/json");
    }
    if (what === "data-reset") {
      // zpět na data simulátoru: zahodit nahraná data a načíst stránku znovu
      try { sessionStorage.removeItem("uvData"); sessionStorage.removeItem("uvDataInfo"); } catch (err) { /* nic */ }
      location.reload();
      return;
    }
    if (what === "uv-reset") {
      Object.keys(MZ_ORIG).forEach((y) => { D.mz[y] = Object.assign(D.mz[y], JSON.parse(JSON.stringify(MZ_ORIG[y]))); });
      imported = null;
      b.hidden = true;
      impMsg("Vráceny původní parametry vyhlášky z dat.");
      render();
    }
  }));
  impUvFile.onchange = () => { const y = needYear("uv"); if (impUvFile.files[0] && y) importFile(impUvFile.files[0], "uv", y); };
  impScenFile.onchange = () => { const y = needYear("data"); if (impScenFile.files[0] && y) importFile(impScenFile.files[0], "scen", y); };

  // ------------------------------------------------------------ vlastní sešity pojišťoven (.xlsx)
  // Sešity zpracuje server stejným kódem jako tools/build_data.py, data se uloží jen do této záložky
  // prohlížeče (sessionStorage) a stránka se načte znovu, aby se z nich postavilo úplně všechno.
  const impXlsx = document.getElementById("impXlsx");
  async function uploadWorkbooks(list, year) {
    const files = [...list];
    impMsg(`Nahrávám ${files.length} ${files.length === 1 ? "soubor" : files.length < 5 ? "soubory" : "souborů"} a počítám data…`);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append("files", f, f.name));
      fd.append("year", year);
      let r;
      try { r = await fetch("/api/build-data", { method: "POST", body: fd }); }
      catch (err) { throw new Error("server neběží, stránka je jen statické soubory. Spusťte server podle SIMULATOR.md."); }
      let out = null;
      try { out = await r.json(); } catch (err) { /* ne-JSON odpověď */ }
      if (!r.ok) throw new Error((out && out.detail) || (r.status === 404 || r.status === 405 ? "tento server nahrávání sešitů neumí, spusťte server podle SIMULATOR.md" : `server vrátil ${r.status}`));
      const info = { files: out.files, warnings: out.warnings, target: out.target, at: new Date().toISOString() };
      try {
        sessionStorage.setItem("uvData", JSON.stringify(out.data));
        sessionStorage.setItem("uvDataInfo", JSON.stringify(info));
      } catch (err) { throw new Error("prohlížeč nedovolil data uložit (soukromé okno nebo zablokované úložiště)."); }
      location.reload();
    } catch (err) {
      impMsg(`Sešity se nepodařilo načíst: ${esc2(err.message)}`, false);
    }
  }
  impXlsx.onchange = () => { const y = needYear("data"); if (impXlsx.files.length && y) uploadWorkbooks(impXlsx.files, y); };

  // výroční zpráva jedné pojišťovny (PDF): server vytěží tabulku nákladů (AI), převede řádky na segmenty
  // stejně jako sešity a zkontroluje součet; nahradí se skutečnost té pojišťovny za rok zprávy (jen v paměti)
  const impReport = document.getElementById("impReport");
  async function importReport(file, year) {
    impMsg(`Čtu výroční zprávu ${esc2(file.name)} (AI, může trvat i minutu)…`);
    try {
      const out = await postFile("/api/insurer-report", file, year);
      if (String(out.year) !== year) throw new Error(`zpráva je za rok ${out.year}, zadali jste ${year}.`);
      const per = D.costs[out.period];
      if (!per) throw new Error(`simulátor nemá období ${out.period}.`);
      const was = per[out.insurer] ? per[out.insurer].total : null;
      per[out.insurer] = out.costs;
      // souhrny (SZP, všechny) znovu sečíst z pojišťoven
      Object.entries(out.aggregates || {}).forEach(([agg, a]) => {
        const members = Object.keys(per).filter((i) => /^\d{3}$/.test(i) && !(a.exclude || []).includes(i));
        const seg = {};
        SEGS.forEach((x) => (seg[x.key] = members.reduce((t, i) => t + (per[i].seg[x.key] || 0), 0)));
        const total = members.reduce((t, i) => t + per[i].total, 0);
        per[agg] = { seg, total, check_diff: Math.round((total - Object.values(seg).reduce((t, v) => t + v, 0)) * 10) / 10 };
      });
      imported = `náklady ${out.insurer} ${out.name} za ${out.year} z výroční zprávy ${file.name}`;
      document.getElementById("impDataReset").hidden = false;
      const diff = was ? ` (dosud ${bn(was, 2)}, rozdíl ${pct(growth(out.costs.total, was))})` : "";
      impMsg(`Načteno: <b>${esc2(imported)}</b>${out.page ? `, tabulka na str. ${out.page}` : ""}. Náklady celkem ${bn(out.costs.total, 2)}${diff}, součet segmentů sedí. ` +
        `Příjmy a fond zůstaly ze sešitů. Výpočty se přepočítaly.` +
        (out.warnings && out.warnings.length ? `<br><span class="warn">Upozornění: ${esc2(out.warnings.slice(0, 3).join("; "))}</span>` : ""), !(out.warnings && out.warnings.length));
      render();
    } catch (e) {
      impMsg(`Výroční zprávu ${esc2(file.name)} se nepodařilo načíst: ${esc2(e.message)}`, false);
    }
  }
  impReport.onchange = () => { const y = needYear("data"); if (impReport.files[0] && y) importReport(impReport.files[0], y); };
  // stránka běží z nahraných sešitů: říct to a nabídnout návrat
  if (window.DATA_UPLOADED) {
    const u = window.DATA_UPLOADED, fl = u.files || [], wn = u.warnings || [];
    imported = `nahrané sešity pojišťoven (${fl.length})`;
    document.getElementById("impDataReset").hidden = false;
    impMsg(`Počítáno z <b><span title="${esc2(fl.join(" · "))}">${fl.length} nahraných sešitů</span></b> (cílový rok ${esc2(u.target || T)}), ne z dat simulátoru. ` +
      `Ověření proti MZ a testy platí jen pro data simulátoru. Zpět: Přidat data → Vrátit původní data.` +
      (wn.length ? `<br><span class="warn">Upozornění: ${esc2(wn.slice(0, 5).join("; "))}${wn.length > 5 ? " …" : ""}</span>` : ""), !wn.length);
  }
  // soubor jde i přetáhnout na tlačítko: na „Přidat vyhlášku“ parametry MZ / indexy, na „Přidat data“ sešity nebo scénář
  IMP.forEach((m, i) => {
    m.btn.addEventListener("dragover", (e) => { e.preventDefault(); m.btn.classList.add("drop"); });
    m.btn.addEventListener("dragleave", () => m.btn.classList.remove("drop"));
    m.btn.addEventListener("drop", (e) => {
      e.preventDefault(); m.btn.classList.remove("drop");
      const fl = e.dataTransfer.files; if (!fl.length) return;
      const y = needYear(i === 0 ? "uv" : "data");
      if (!y) return; // menu se otevře s výzvou k zadání roku
      if (i === 0) importFile(fl[0], "uv", y);
      else if ([...fl].some((f) => /\.(xlsx|csv)$/i.test(f.name))) uploadWorkbooks(fl, y);
      else if (/\.pdf$/i.test(fl[0].name)) importReport(fl[0], y);
      else importFile(fl[0], "scen", y);
    });
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".import")) closeMenus(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = IMP.find((m) => !m.menu.hidden);
    if (open) { setMenuOpen(open, false); open.btn.focus(); }
  });

  // ------------------------------------------------------------ vlastní rozbalovací seznam u select[data-pop]
  // Pole zůstává systémový <select> (hodnota, change, klávesy šipek), jen místo systémového seznamu se otevře
  // karta ve stylu stránky. Delegováno na document, takže funguje i u výběrů vykreslených znovu.
  let selPop = null;
  function closeSelPop(focus) {
    if (!selPop) return;
    const s = selPop.sel;
    selPop.el.remove(); selPop = null;
    s.setAttribute("aria-expanded", "false");
    if (focus) s.focus();
  }
  function openSelPop(sel) {
    closeSelPop();
    const el = document.createElement("div");
    el.className = "sel-pop"; el.setAttribute("role", "listbox");
    el.innerHTML = [...sel.options].map((o, i) => `<button type="button" role="option" data-i="${i}" class="${o.selected ? "on" : ""}" aria-selected="${o.selected}"${o.disabled ? " disabled" : ""}>${esc2(o.text)}</button>`).join("");
    document.body.appendChild(el);
    const r = sel.getBoundingClientRect();
    el.style.minWidth = r.width + "px";
    const h = el.offsetHeight, below = innerHeight - r.bottom - 8;
    el.style.top = (below >= h || below >= r.top ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + "px";
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + "px";
    selPop = { el, sel };
    sel.setAttribute("aria-expanded", "true");
    (el.querySelector("button.on") || el.querySelector("button:not(:disabled)")).focus({ preventScroll: true });
    const cur = el.querySelector("button.on"); if (cur) cur.scrollIntoView({ block: "nearest" });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (!b || b.disabled) return;
      const changed = sel.selectedIndex !== +b.dataset.i;
      sel.selectedIndex = +b.dataset.i;
      closeSelPop(true);
      if (changed) sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    el.addEventListener("keydown", (e) => {
      const bs = [...el.querySelectorAll("button:not(:disabled)")], i = bs.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[Math.max(0, Math.min(bs.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus(); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); bs[e.key === "Home" ? 0 : bs.length - 1].focus(); }
      else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeSelPop(true); }
    });
  }
  document.addEventListener("mousedown", (e) => {
    const sel = e.target.closest && e.target.closest("select[data-pop]");
    if (sel) {
      e.preventDefault(); // systémový seznam neotevírat
      if (selPop && selPop.sel === sel) closeSelPop(true); else { sel.focus(); openSelPop(sel); }
    } else if (selPop && !selPop.el.contains(e.target)) closeSelPop();
  }, true);
  document.addEventListener("keydown", (e) => {
    const sel = e.target.closest && e.target.closest("select[data-pop]");
    if (sel && (e.key === "Enter" || e.key === " " || (e.altKey && e.key === "ArrowDown") || e.key === "F4")) { e.preventDefault(); openSelPop(sel); }
  }, true);
  window.addEventListener("resize", () => closeSelPop());
  document.addEventListener("scroll", (e) => { if (selPop && !selPop.el.contains(e.target)) closeSelPop(); }, true);

  window.APP = { state, render, applyScenario, showTab, sectionText, exportPdf, GROUPS, fmt: { bn, pct, nf, cls, mil } };
  // otevřený odkaz na scénář: nastavit ho a rovnou ukázat záložku Scénáře
  const startHash = location.hash.slice(1);
  if (scenarioFromHash()) { syncControls(); activateTab("scenare"); }
  else if (TAB_IDS.includes(startHash) && startHash !== "prehled") {
    activateTab(startHash);
    // prohlížeč by jinak skočil na kotvu #záložka a nadpis s výběrem by byl mimo obrazovku
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    // skok na kotvu přijde až po načtení stránky: první takový posun vrátíme nahoru
    const t0 = Date.now();
    const undo = () => { window.removeEventListener("scroll", undo); if (Date.now() - t0 < 3000) window.scrollTo(0, 0); };
    window.addEventListener("scroll", undo);
    setTimeout(() => window.removeEventListener("scroll", undo), 3000);
  }
  else render();
  // grafy měří popisky písmem; po načtení webového písma je překreslíme, aby se neusekly
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => {
    if (window.Chart) Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    render();
  });
})();
