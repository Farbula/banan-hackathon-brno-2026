// Prémiová vrstva: hledání (Ctrl+K) a plynulé odhalování karet.
// Jen ovládá to, co už na stránce je (záložky, čipy pojišťoven a nemocnic), nic nepočítá.
(function () {
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  // ---------------------------------------------------------------- položky hledání
  function items() {
    const out = [];
    document.querySelectorAll("#tabs button[data-tab]").forEach((b) => {
      const lbl = (b.querySelector(".lbl") || b).textContent.trim();
      out.push({ grp: "Záložky", label: lbl, key: "", run: () => b.click() });
    });
    document.querySelectorAll("#insChips [data-ins]").forEach((b) => {
      out.push({ grp: "Pojišťovny", label: b.querySelector("b").textContent.trim(), key: b.querySelector(".ins-code").textContent.trim(),
        run: () => { const t = document.querySelector('#tabs [data-tab="pojistovny"], #tabs [data-tab="prehled"]'); if (t) t.click(); b.click(); } });
    });
    document.querySelectorAll("#hospChips [data-hosp]").forEach((b) => {
      out.push({ grp: "Nemocnice", label: b.title || b.textContent.trim(), key: b.querySelector("b").textContent.trim(),
        run: () => { const t = document.querySelector('#tabs [data-tab="nemocnice"]'); if (t) t.click(); b.click(); } });
    });
    return out;
  }

  // ---------------------------------------------------------------- paleta
  let scrim = null, sel = 0, shown = [], lastFocus = null;
  function close() {
    if (!scrim) return;
    scrim.remove(); scrim = null;
    if (lastFocus) lastFocus.focus();
  }
  function paint(list, q) {
    const all = items();
    const nq = norm(q.trim());
    shown = nq ? all.filter((x) => norm(x.label + " " + x.key + " " + x.grp).includes(nq)) : all;
    sel = Math.min(sel, Math.max(shown.length - 1, 0));
    if (!shown.length) { list.innerHTML = `<li class="empty">Nic nenalezeno. Zkuste „VoZP“, „scénáře“ nebo „FN Brno“.</li>`; return; }
    let grp = "", html = "";
    shown.forEach((x, i) => {
      if (x.grp !== grp) { grp = x.grp; html += `<li class="grp" role="presentation">${esc(grp)}</li>`; }
      html += `<li class="it${i === sel ? " on" : ""}" role="option" aria-selected="${i === sel}" data-i="${i}"><span>${esc(x.label)}</span>${x.key ? `<span class="k">${esc(x.key)}</span>` : ""}</li>`;
    });
    list.innerHTML = html;
    const on = list.querySelector(".it.on");
    if (on) on.scrollIntoView({ block: "nearest" });
  }
  function open() {
    if (scrim) return;
    lastFocus = document.activeElement;
    sel = 0;
    scrim = document.createElement("div");
    scrim.className = "cmdk-scrim";
    scrim.innerHTML = `<div class="cmdk" role="dialog" aria-modal="true" aria-label="Hledat">
      <input type="text" placeholder="Kam chcete jít? Záložka, pojišťovna, nemocnice…" aria-label="Hledat" autocomplete="off" spellcheck="false">
      <ul role="listbox"></ul>
      <div class="cmdk-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> výběr</span><span><kbd>Enter</kbd> otevřít</span><span><kbd>Esc</kbd> zavřít</span></div>
    </div>`;
    document.body.appendChild(scrim);
    const input = scrim.querySelector("input"), list = scrim.querySelector("ul");
    paint(list, "");
    input.focus();
    input.addEventListener("input", () => { sel = 0; paint(list, input.value); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (shown.length) sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
        paint(list, input.value);
      } else if (e.key === "Enter" && shown[sel]) {
        const x = shown[sel]; close(); x.run();
      } else if (e.key === "Escape") close();
    });
    list.addEventListener("mousemove", (e) => {
      const li = e.target.closest(".it");
      if (li && +li.dataset.i !== sel) { sel = +li.dataset.i; paint(list, input.value); }
    });
    list.addEventListener("click", (e) => {
      const li = e.target.closest(".it");
      if (li) { const x = shown[+li.dataset.i]; close(); x.run(); }
    });
    scrim.addEventListener("mousedown", (e) => { if (e.target === scrim) close(); });
  }

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); scrim ? close() : open(); }
  });
  const btn = document.getElementById("cmdOpen");
  if (btn) {
    btn.addEventListener("click", open);
    // na Macu ukázat ⌘K místo Ctrl K
    if (/Mac|iPhone|iPad/.test(navigator.platform || "")) { const k = btn.querySelector("kbd"); if (k) k.textContent = "⌘ K"; }
  }

  // ---------------------------------------------------------------- plynulé odhalení karet
  if (!reduceMotion && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }), { rootMargin: "0px 0px -6% 0px" });
    const vh = window.innerHeight;
    document.querySelectorAll("main .card, main .grid2 > .card").forEach((el) => {
      // co je vidět hned po načtení, neschovávat (žádné probliknutí);
      // karty v neaktivních záložkách taky ne: observer po přepnutí záložky spolehlivě nevystřelí
      // a karta by zůstala neviditelná (např. graf Vývoj segmentu ve Strukturách péče)
      if (!el.offsetParent || el.getBoundingClientRect().top < vh) return;
      el.classList.add("reveal");
      io.observe(el);
    });
    // před tiskem (Export PDF) ukázat všechno
    window.addEventListener("beforeprint", () => document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in")));
  }
})();
