/* Shared by the landing page, pattern pages and cheat sheet: theme switch, progress, roadmap tree, search. */
(function () {
  const ROOT = document.documentElement.dataset.root || "";
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    keys() { try { return Object.keys(localStorage); } catch (e) { return []; } },
  };
  const jget = (k) => { try { return JSON.parse(store.get(k, "[]")) || []; } catch (e) { return []; } };

  // ---------- theme ----------
  $$("[data-theme-toggle]").forEach((b) => (b.onclick = () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t; store.set("lab-theme", t);
  }));

  // ---------- progress (kept in this browser, plus the tutor's progress file) ----------
  const P = { solved: new Set(jget("lab-solved")), started: new Set(jget("lab-seen")), last: +store.get("lab-last", "0") || 0 };
  store.keys().forEach((k) => { const m = k.match(/^lab-showme-(\d+)$/); if (m) P.started.add(+m[1]); });
  const lab = (id) => ROOT + "lab/#/p/" + id;
  const pat = (slug) => ROOT + "pattern/" + slug + "/";

  let DATA = null;
  const ready = Promise.all([
    fetch(ROOT + "data/site.json").then((r) => r.json()),
    fetch(ROOT + "data/progress.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]).then(([d, prog]) => {
    (prog.solved || []).forEach((id) => P.solved.add(id));
    P.solved.forEach((id) => P.started.add(id));
    DATA = d;
    d.bySlug = {}; d.patterns.forEach((p, i) => { p.i = i; d.bySlug[p.slug] = p; p.done = p.ids.filter((id) => P.solved.has(id)).length; p.begun = p.ids.some((id) => P.started.has(id)); });
    d.byId = {}; d.problems.forEach((p) => (d.byId[p.id] = p));
    // "next up": the pattern of the first unsolved problem, in roadmap order
    const nextProb = d.problems.find((p) => !P.solved.has(p.id));
    d.nextProb = nextProb || null;
    d.nextPattern = nextProb ? d.bySlug[nextProb.pattern] : null;
    d.resume = (P.last && d.byId[P.last] && !P.solved.has(P.last)) ? d.byId[P.last] : nextProb;
    return d;
  });

  // ---------- landing: hero button + stats ----------
  function landing(d) {
    const solved = d.problems.filter((p) => P.solved.has(p.id)).length;
    const cta = $("#ctaMain");
    if (cta && !d.resume) {   // all 150 solved
      cta.href = ROOT + "patterns/";
      cta.innerHTML = `<span class="cta-t">All 150 solved: <b>revise with the cheat sheet</b></span><span aria-hidden="true">→</span>`;
    }
    if (cta && d.resume) {
      const fresh = solved === 0 && P.started.size === 0;
      cta.href = lab(d.resume.id);
      cta.innerHTML = `<span class="cta-t">${fresh ? "Start with" : "Continue:"} <b>#${d.resume.id} ${esc(d.resume.name)}</b></span><span aria-hidden="true">→</span>`;
    }
    const s = $("#stats");
    if (s) {
      const np = d.nextPattern;
      const donePatterns = d.patterns.filter((p) => p.done === p.ids.length).length;
      s.innerHTML = `
        <div class="stat"><span class="k">Solved</span><span class="v">${solved} <small>of ${d.problems.length}</small></span><div class="bar"><i data-w="${(solved / d.problems.length) * 100}"></i></div></div>
        <a class="stat" href="${np ? pat(np.slug) : "#roadmap"}"><span class="k">Current pattern</span><span class="v">${np ? esc(np.name) : "All done"}</span><div class="bar"><i data-w="${np ? (np.done / np.ids.length) * 100 : 100}"></i></div></a>
        <div class="stat"><span class="k">Patterns finished</span><span class="v">${donePatterns} <small>of ${d.patterns.length}</small></span><div class="bar"><i data-w="${(donePatterns / d.patterns.length) * 100}"></i></div></div>`;
      requestAnimationFrame(() => requestAnimationFrame(() => $$(".bar i", s).forEach((i) => (i.style.width = i.dataset.w + "%"))));
    }
  }

  // ---------- roadmap tree ----------
  const W = 1600, NH = 86;   // drawing width, node height in drawing units
  function tree(d) {
    const el = $("#tree"); if (!el) return;
    const kids = {}; d.patterns.forEach((p) => p.needs.forEach((n) => (kids[n] = kids[n] || []).push(p.slug)));
    const anc = (slug, acc) => { acc = acc || new Set(); d.bySlug[slug].needs.forEach((n) => { if (!acc.has(n)) { acc.add(n); anc(n, acc); } }); return acc; };
    let svg = `<svg viewBox="0 0 ${W} 1610" aria-hidden="true" focusable="false">`, k = 0;
    d.patterns.forEach((p) => p.needs.forEach((n) => {
      const a = d.bySlug[n], x1 = a.x, y1 = a.y + NH / 2, x2 = p.x, y2 = p.y - NH / 2, m = Math.max(40, (y2 - y1) * 0.55);
      const done = a.done === a.ids.length;
      svg += `<path class="edge${done ? " done" : ""}" data-a="${n}" data-b="${p.slug}" style="--i:${k++}" d="M${x1} ${y1} C${x1} ${y1 + m} ${x2} ${y2 - m} ${x2} ${y2}"/>`;
    }));
    svg += "</svg>";
    const nodes = d.patterns.map((p, i) => {
      const done = p.done === p.ids.length, next = d.nextPattern && d.nextPattern.slug === p.slug;
      const state = done ? "finished" : next ? "next up" : p.begun ? "in progress" : "not started";
      return `<a class="tnode${done ? " done" : ""}${next ? " next" : ""}" href="${pat(p.slug)}" data-slug="${p.slug}" style="--x:${p.x};--y:${p.y};--i:${i};--o:${p.order}"
        aria-label="${esc(p.name)}: ${p.done} of ${p.ids.length} solved, ${state}. ${esc(p.why)}">
        ${next ? `<span class="t-flag">${p.begun || d.patterns.some((q) => q.done) ? "You are here" : "Start here"}</span>` : ""}
        <span class="t-name">${esc(p.short)}</span>
        <span class="t-meta"><span class="t-bar"><i data-w="${(p.done / p.ids.length) * 100}"></i></span><span class="t-count">${p.done}/${p.ids.length}</span></span></a>`;
    }).join("");
    el.innerHTML = svg + nodes;
    $$(".edge", el).forEach((e) => e.style.setProperty("--len", Math.ceil(e.getTotalLength())));
    const go = () => { el.classList.add("go"); $$(".t-bar i", el).forEach((i) => (i.style.width = i.dataset.w + "%")); };
    if (reduced || !("IntersectionObserver" in window)) go();
    else {
      el.classList.add("draw");
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); go(); } }, { threshold: 0.08 });
      io.observe(el);
    }
    const pop = document.createElement("div"); pop.className = "tree-pop"; pop.setAttribute("aria-hidden", "true"); el.appendChild(pop);
    const stateOf = (p) => (p.done === p.ids.length ? "finished" : d.nextPattern && d.nextPattern.slug === p.slug ? "next up" : p.begun ? "in progress" : "not started");
    const light = (slug) => {
      const up = anc(slug); up.add(slug);
      el.classList.add("hovering");
      $$(".tnode", el).forEach((n) => n.classList.toggle("lit", up.has(n.dataset.slug)));
      $$(".edge", el).forEach((e) => e.classList.toggle("lit", up.has(e.dataset.a) && up.has(e.dataset.b)));
      const p = d.bySlug[slug];
      // the same text in a card right under the node (above it for the bottom row), kept inside the tree's edges
      pop.innerHTML = `<b>${esc(p.name)}</b><span class="st">${p.done}/${p.ids.length} solved · <i>${stateOf(p)}</i></span><p>${esc(p.why)}</p>`;
      const above = p.y > 1250;
      pop.classList.toggle("up", above);
      pop.style.left = Math.min(86, Math.max(14, (p.x / W) * 100)) + "%";
      pop.style.top = (((above ? p.y - NH / 2 - 14 : p.y + NH / 2 + 14) / 1610) * 100) + "%";
      pop.classList.add("on");
    };
    const dim = () => { el.classList.remove("hovering"); $$(".lit", el).forEach((n) => n.classList.remove("lit")); pop.classList.remove("on"); };
    $$(".tnode", el).forEach((n) => {
      n.addEventListener("mouseenter", () => light(n.dataset.slug)); n.addEventListener("focus", () => light(n.dataset.slug));
      n.addEventListener("mouseleave", dim); n.addEventListener("blur", dim);
    });
  }

  // ---------- pattern page: mark rows, ring ----------
  function patternPage(d) {
    const rows = $$(".prow[data-id]"); if (!rows.length) return;
    let done = 0;
    rows.forEach((r) => {
      const id = +r.dataset.id;
      if (P.solved.has(id)) { r.classList.add("solved"); done++; $(".dot", r).textContent = "✓"; $(".dot", r).title = "Solved"; }
      else if (P.started.has(id)) { r.classList.add("started"); $(".dot", r).title = "Started"; }
    });
    const ring = $("#ring");
    if (ring) { ring.style.setProperty("--p", (done / rows.length) * 100); $("b", ring).textContent = done + "/" + rows.length; }
    $$(".scard[data-slug]").forEach((c) => { const p = d.bySlug[c.dataset.slug]; $("h2 span", c).textContent = p.done + "/" + p.ids.length; });
  }
  function sheet(d) {
    $$(".scard[data-slug]").forEach((c) => { const p = d.bySlug[c.dataset.slug]; const s = $("h2 span", c); if (s) s.textContent = p.done + "/" + p.ids.length + " solved"; });
  }

  // ---------- search palette (press / or Ctrl/Cmd+K) ----------
  let pal = null, sel = 0, hits = [];
  function palette() {
    if (pal) return pal;
    pal = document.createElement("div");
    pal.className = "pal"; pal.setAttribute("role", "dialog"); pal.setAttribute("aria-modal", "true"); pal.setAttribute("aria-label", "Search problems and patterns");
    pal.innerHTML = `<div class="pal-box"><input type="text" placeholder="Search 150 problems and 18 patterns…" aria-label="Search problems and patterns" autocomplete="off" spellcheck="false"
        role="combobox" aria-expanded="true" aria-controls="palList" aria-autocomplete="list">
      <div class="pal-list" id="palList" role="listbox" aria-label="Results"></div>
      <div class="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div></div>`;
    document.body.appendChild(pal);
    const inp = $("input", pal), list = $(".pal-list", pal);
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const ok = (t) => words.every((w) => t.includes(w));
      const ps = DATA.patterns.filter((p) => !q || ok(p.name.toLowerCase())).map((p) => ({ href: pat(p.slug), num: "", name: p.name, sub: p.ids.length + " problems · " + p.done + " solved" }));
      const pr = DATA.problems.filter((p) => !q || ok(("#" + p.id + " " + p.id + " " + p.name + " " + DATA.bySlug[p.pattern].name + " " + p.difficulty).toLowerCase()))
        .map((p) => ({ href: lab(p.id), num: "#" + p.id, name: p.name, sub: DATA.bySlug[p.pattern].short + " · " + p.difficulty + (P.solved.has(p.id) ? " · ✓" : "") }));
      hits = ps.concat(pr).slice(0, 60);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      list.innerHTML = hits.length ? hits.map((h, i) => `<a class="pal-item${i === sel ? " sel" : ""}" id="pal-${i}" role="option" aria-selected="${i === sel}" href="${h.href}" tabindex="-1">${h.num ? `<span class="num">${h.num}</span>` : `<span class="num pat" aria-label="Pattern"><svg width="18" height="18" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 9v6M16 15c0 4-7 3-7 8M16 15c0 4 7 3 7 8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="16" cy="8" r="3.2" fill="currentColor"/><circle cx="9" cy="24" r="3.2" fill="currentColor"/><circle cx="23" cy="24" r="3.2" fill="currentColor"/></svg></span>`}<span>${esc(h.name)}</span><span class="sub">${esc(h.sub)}</span></a>`).join("")
        : `<div class="pal-empty">Nothing matches "${esc(inp.value)}".</div>`;
      const s = $(".sel", list); if (s) s.scrollIntoView({ block: "nearest" });
      if (s) inp.setAttribute("aria-activedescendant", s.id); else inp.removeAttribute("aria-activedescendant");
    };
    inp.oninput = () => { sel = 0; draw(); };
    inp.onkeydown = (e) => {
      if (e.key === "ArrowDown") { sel = Math.min(hits.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === "Enter" && hits[sel]) { location.href = hits[sel].href; }
      else if (e.key === "Tab") e.preventDefault();   // focus stays in the dialog: arrows move, Esc closes
    };
    pal.onclick = (e) => { if (e.target === pal) closePal(); };
    pal.draw = draw; pal.inp = inp;
    return pal;
  }
  let lastFocus = null;
  function openPal() { ready.then(() => { lastFocus = document.activeElement; const p = palette(); p.classList.add("open"); p.inp.value = ""; sel = 0; p.draw(); p.inp.focus(); }); }
  function closePal() { if (pal) { pal.classList.remove("open"); if (lastFocus && lastFocus.focus) lastFocus.focus(); } }
  $$("[data-search]").forEach((b) => (b.onclick = openPal));
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ""));
    if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); openPal(); }
    else if (e.key === "Escape") { if (pal && pal.classList.contains("open")) closePal(); else if (document.documentElement.dataset.up) location.href = document.documentElement.dataset.up; }
  });

  // ---------- the small demo on the landing page (finds the largest number: not one of the 150) ----------
  function demo() {
    const el = $("#demo"); if (!el) return;
    const nums = [3, 8, 2, 9, 4];
    const cells = $("#demoCells"), lines = $$("#demoCode span"), say = $("#demoSay"), best = $("#demoBest");
    cells.innerHTML = nums.map((n) => `<div class="dcell">${n}</div>`).join("");
    const C = $$(".dcell", cells);
    const frames = [{ line: 0, cur: -1, best: 0, say: "Start: the first number is the best so far." }];
    let b = 0;
    nums.forEach((x, i) => {
      frames.push({ line: 1, cur: i, best: b, say: `Look at ${x}.` });
      frames.push({ line: 2, cur: i, best: b, say: `Is ${x} > ${nums[b]}? ${x > nums[b] ? "Yes." : "No, keep going."}` });
      if (x > nums[b]) { b = i; frames.push({ line: 3, cur: i, best: b, say: `${x} is the new best.` }); }
    });
    frames.push({ line: 4, cur: -1, best: b, say: `Done: the largest is ${nums[b]}, after one walk.` });
    const show = (f) => {
      lines.forEach((l, i) => l.classList.toggle("on", i === f.line));
      C.forEach((c, i) => { c.classList.toggle("cur", i === f.cur); c.classList.toggle("best", i === f.best); c.classList.toggle("seen", f.cur === -1 ? f.line === 4 && i !== f.best : i < f.cur && i !== f.best); });
      say.textContent = f.say; best.textContent = nums[f.best];
    };
    if (reduced) { show(frames[frames.length - 1]); return; }
    let i = 0, timer = null;
    const tick = () => { show(frames[i]); const end = i === frames.length - 1; i = (i + 1) % frames.length; timer = setTimeout(tick, end ? 2600 : 1150); };
    const io = new IntersectionObserver((es) => { es.forEach((e) => { clearTimeout(timer); if (e.isIntersecting) tick(); }); });
    io.observe(el);
  }

  // ---------- playbook: wide tables scroll inside themselves ----------
  $$(".prose table").forEach((t) => { const w = document.createElement("div"); w.className = "tw"; t.parentNode.insertBefore(w, t); w.appendChild(t); });

  demo();
  ready.then((d) => { landing(d); tree(d); patternPage(d); sheet(d); });
})();
