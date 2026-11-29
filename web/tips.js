// Šedé vysvětlivky (podnadpis stránky, nápovědy karet, poznámky u polí, popisy předvoleb, zdroje v tabulkách)
// nejsou vidět v textu: ukážou se jako bublina, když najedete na to, co vysvětlují (na dotyku po klepnutí).
// Poznámky zůstávají v DOM (jen skryté), takže app.js je dál přepisuje; bublina vždy čte jejich aktuální obsah.
(function () {
  "use strict";
  const NOTE = ".sub, .hint, .field-note, .gnote, .p-desc, .ins-hint, .ref, .chat-foot";
  const tipOf = new WeakMap();

  function anchorOf(n) {
    if (n.matches(".sub")) return n.parentElement.querySelector("h1") || n.previousElementSibling;
    if (n.matches(".p-desc, .ref, .field-note, .gnote")) return n.closest("button, td, th, label, .field, .row") || n.parentElement;
    if (n.matches(".ins-hint")) return n.parentElement;
    // nápověda karty: nejbližší předchozí nadpis mezi sourozenci, jinak předchozí prvek
    let p = n.previousElementSibling;
    while (p && p.matches(NOTE)) p = p.previousElementSibling;
    let q = p;
    while (q && !/^H[1-4]$/.test(q.tagName)) q = q.previousElementSibling;
    if (q) p = q;
    return p || n.parentElement;
  }

  let queued = false;
  function tag() {
    queued = false;
    document.querySelectorAll(NOTE).forEach((n) => {
      if (n.closest("#tipPop, #kontakt, .import-menu, .ins-menu, .side-menu, .cmdk")) return; // Kontakty: text týmu nechat vidět
      n.classList.add("tip-src");
      const a = anchorOf(n);
      if (!a || a === document.body) return;
      const list = tipOf.get(a) || [];
      if (!list.includes(n)) list.push(n);
      tipOf.set(a, list);
      a.classList.add("has-tip");
      const empty = list.every((x) => !x.textContent.trim());
      a.classList.toggle("tip-empty", empty);
      if (/^H[1-4]$/.test(a.tagName)) a.classList.add("tip-head");
    });
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(tag); } };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true });
  queue();

  const pop = document.createElement("div");
  pop.id = "tipPop"; pop.setAttribute("role", "tooltip"); pop.hidden = true;
  document.body.appendChild(pop);
  let cur = null;

  function show(a) {
    const notes = (tipOf.get(a) || []).filter((n) => n.isConnected && n.textContent.trim());
    if (!notes.length) return hide();
    cur = a;
    pop.innerHTML = notes.map((n) => `<div>${n.innerHTML}</div>`).join("");
    pop.hidden = false;
    const r = a.getBoundingClientRect(), w = Math.min(380, innerWidth - 16);
    pop.style.maxWidth = w + "px";
    const h = pop.offsetHeight;
    // nad prvkem, aby bublina nezakryla posuvník nebo graf pod ním; když není místo, pod něj
    const top = r.top - h - 8 >= 8 ? r.top - h - 8 : Math.min(innerHeight - h - 8, r.bottom + 8);
    pop.style.top = top + "px";
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + "px";
  }
  function hide() { cur = null; pop.hidden = true; }

  const anchorAt = (t) => t && t.closest && t.closest(".has-tip:not(.tip-empty)");
  const canHover = matchMedia("(hover: hover)").matches;
  if (canHover) {
    document.addEventListener("mouseover", (e) => {
      const a = anchorAt(e.target);
      if (a !== cur) a ? show(a) : hide();
    });
    // obsah se při tažení posuvníku mění, bublinu obnovit
    document.addEventListener("input", () => { if (cur) show(cur); }, true);
  } else {
    document.addEventListener("click", (e) => {
      const a = anchorAt(e.target);
      if (a && a !== cur) show(a); else if (!a || a === cur) hide();
    }, true);
  }
  document.addEventListener("focusin", (e) => { const a = anchorAt(e.target); if (a) show(a); });
  document.addEventListener("focusout", () => hide());
  addEventListener("scroll", hide, true);
  addEventListener("resize", hide);
  addEventListener("hashchange", hide);
})();
