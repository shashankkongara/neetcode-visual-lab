/* The player: one step index drives the code highlight, picture, variables,
   condition, counters and words, so they can never get out of sync. */
(function () {
  const $ = (s) => document.querySelector(s);
  const { esc, val } = window.Viz;
  const S = { list: [], prob: null, num: null, scen: null, custom: "", trace: null,
              mode: localStorage.getItem("lab-mode") || "teach", pos: 0, playing: null, speed: 1,
              predict: localStorage.getItem("lab-predict") === "1", answered: {} };

  const api = window.labApi || ((u) => fetch(u).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; }));

  // ---------- tiny markdown (bold, code, lists, tables, paragraphs) ----------
  function inline(s) {
    // `code` is set aside first, so * and _ inside code stay as they are and **bold with `code` in it** works
    const codes = [];
    let html = String(s == null ? "" : s).replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return "\u0002" + (codes.length - 1) + "\u0003"; });
    html = esc(html).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])\*(\S[^*]*?\S|\S)\*(?=[\s).,:;!?]|$)/g, "$1<i>$2</i>")
      .replace(/(^|[\s(])_(\S[^_]*?\S|\S)_(?=[\s).,:;!?]|$)/g, "$1<i>$2</i>")
      .replace(/\u0002(\d+)\u0003/g, (m, k) => `<code>${esc(codes[+k])}</code>`);
    return html.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  // Markdown from the notes: paragraphs, bullet / numbered lists (one level of nesting),
  // tables (first row = header), ``` code blocks (highlighted when python), #### headings.
  function md(src, opts) {
    opts = opts || {};
    const out = []; let list = null, table = null, code = null;
    const flush = () => {
      if (list) { out.push(`<${list.tag}>` + list.items.join("") + `</${list.tag}>`); list = null; }
      if (table) { out.push('<div class="tablewrap"><table class="mdtable">' + table.map((r, i) => "<tr>" + r.map((c) => (i === 0 ? "<th>" : "<td>") + inline(c) + (i === 0 ? "</th>" : "</td>")).join("") + "</tr>").join("") + "</table></div>"); table = null; }
    };
    (src || "").replace(/<\/?details>/g, "").split("\n").forEach((line) => {
      const t = line.trim();
      if (code) {
        if (/^```/.test(t)) { out.push(`<pre class="mdcode${code.py ? " py" : ""}"><code>${code.lines.map((l) => (code.py ? hl(l) : esc(l))).join("\n")}</code></pre>`); code = null; }
        else code.lines.push(line);
        return;
      }
      const f = t.match(/^```(\w*)/);
      if (f) { flush(); code = { py: f[1] === "python" || f[1] === "py", lines: [] }; return; }
      if (/^\|.*\|$/.test(t)) { if (/^\|[-\s|:]+\|$/.test(t)) return; if (list) flush(); table = table || []; table.push(splitRow(t)); return; }
      const b = line.match(/^(\s*)([-*]|\d+[.)]) (.*)$/);
      if (b) {
        if (table) flush();
        const tag = /\d/.test(b[2]) ? "ol" : "ul", sub = b[1].length >= 2;
        if (!list) list = { tag, items: [] };
        list.items.push(`<li${sub ? ' class="sub"' : ""}>` + inline(b[3]) + "</li>");
        return;
      }
      if (list && t && /^\s{2,}/.test(line)) { list.items[list.items.length - 1] = list.items[list.items.length - 1].replace(/<\/li>$/, " " + inline(t) + "</li>"); return; }
      flush();
      const h = t.match(/^#{2,6}\s+(.*)$/);
      if (h) { out.push(`<h4 class="mdh">${inline(h[1])}</h4>`); return; }
      if (t) out.push("<p>" + inline(t) + "</p>");
    });
    if (code) out.push(`<pre class="mdcode"><code>${code.lines.map(esc).join("\n")}</code></pre>`);
    flush();
    return out.join("");
  }
  function splitRow(t) {
    const cells = []; let cur = "", inCode = false;
    for (const ch of t.slice(1, -1)) {
      if (ch === "`") inCode = !inCode;
      if (ch === "|" && !inCode) { cells.push(cur.trim()); cur = ""; } else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  // ---------- python highlighting ----------
  // A small tokenizer: strings (with r/b/f prefixes, triple quotes, escapes), comments, words and
  // numbers are found first and escaped once, so no markup can ever leak into the text.
  const KWS = new Set("def class for in if elif else while return import from not and or is None True False break continue lambda with as pass yield try except finally raise global nonlocal assert del async await".split(" "));
  const FNS = new Set("len range set sorted any all Counter bytearray min max enumerate zip abs sum list dict tuple deque defaultdict bisect_left bisect_right isinstance reversed print int str ord chr float map filter iter next divmod pow round hash id type bool frozenset OrderedDict heapify heappush heappop heappushpop heapreplace nlargest nsmallest insort".split(" "));
  const STR_START = /^([rRbBuUfF]{0,2})("""|'''|"|')/;
  function hl(line) {
    let out = "", i = 0;
    const n = line.length;
    while (i < n) {
      const ch = line[i];
      if (ch === "#") { out += `<span class="cmt">${esc(line.slice(i))}</span>`; break; }
      const m = /[A-Za-z_"']/.test(ch) ? STR_START.exec(line.slice(i, i + 5)) : null;
      if (m) {
        const q = m[2];
        let j = i + m[0].length;
        while (j < n) {
          if (line[j] === "\\") { j += 2; continue; }
          if (line.startsWith(q, j)) { j += q.length; break; }
          j++;
        }
        j = Math.min(j, n);
        out += `<span class="str">${esc(line.slice(i, j))}</span>`;
        i = j; continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let w = /^[A-Za-z_]\w*/.exec(line.slice(i))[0];
        if (w === "heapq" || w === "bisect" || w === "math") {   // heapq.heappush( -> one function name
          const mm = /^\.(\w+)(?=\s*\()/.exec(line.slice(i + w.length));
          if (mm) w += mm[0];
        }
        const call = /^\s*\(/.test(line.slice(i + w.length));
        out += KWS.has(w) ? `<span class="kw">${w}</span>`
          : (call && (FNS.has(w) || /^(heapq|bisect|math)\./.test(w))) ? `<span class="fn">${esc(w)}</span>` : esc(w);
        i += w.length; continue;
      }
      if (/\d/.test(ch)) {
        const num = /^\d[\d_]*(?:\.\d*)?(?:[eE][+-]?\d+)?/.exec(line.slice(i))[0];
        out += `<span class="num">${num}</span>`;
        i += num.length; continue;
      }
      out += esc(ch); i++;
    }
    return out;
  }
  window.LabDev = { hl };   // for the tests (dev/hl_test.py)

  // ---------- compact traces ----------
  // The server sends step 0 in full and every later step as a patch on the step before (only what
  // changed; engine/api.py pack). Rebuild the full steps; parts that didn't change are shared.
  function patch(a, p) {
    if (p && typeof p === "object" && !Array.isArray(p)) {
      if ("~=" in p && Object.keys(p).length === 1) return p["~="];
      if ("~" in p) {
        const ch = p["~"];
        if (Array.isArray(a)) {
          const out = a.slice(0, "n" in p ? p.n : a.length);
          for (const k in ch) { const i = +k; while (out.length <= i) out.push(null); out[i] = patch(out[i], ch[k]); }
          return out;
        }
        let out = Object.assign({}, a);
        (p["-"] || []).forEach((k) => delete out[k]);
        for (const k in ch) out[k] = patch(out[k], ch[k]);
        if (p.o) { const o = {}; p.o.forEach((k) => (o[k] = out[k])); out = o; }   // keep the server's key order
        return out;
      }
    }
    return p;
  }
  function unpackSteps(T) {
    if (!T || !T.packed) return T;
    const steps = [];
    T.steps.forEach((p, k) => steps.push(k ? patch(steps[k - 1], p) : p));
    T.steps = steps; delete T.packed;
    return T;
  }

  // ---------- loading ----------
  async function boot() {
    S.list = await api("/api/problems");
    sideBuild();
    $("#themeBtn").onclick = () => {
      const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = t; localStorage.setItem("lab-theme", t); themeLabel();
    };
    themeLabel();
    window.addEventListener("hashchange", route);
    document.addEventListener("keydown", keys);
    legend();
    route();
  }
  // ---------- problem list (left side) ----------
  function sideBuild() {
    const groups = [];
    S.list.forEach((p) => { let g = groups[groups.length - 1]; if (!g || g.name !== p.pattern) groups.push(g = { name: p.pattern, items: [] }); g.items.push(p); });
    $("#sideList").innerHTML = groups.map((g) => `<details class="sgroup" open><summary><span>${esc(g.name)}</span><span class="muted small">${g.items.filter((p) => p.ready).length}/${g.items.length}</span></summary>
      ${g.items.map((p) => `<a class="sitem${p.ready ? "" : " soon"}" href="#/p/${p.id}" data-id="${p.id}" data-q="${esc((p.id + " " + p.name).toLowerCase())}" title="${p.ready ? "Step-through ready" : "Notes only for now: step-through coming soon"}"><span class="sn">${p.id}</span><span class="st">${esc(p.name)}</span><span class="dd ${p.difficulty.toLowerCase()}" title="${p.difficulty}"></span></a>`).join("")}</details>`).join("");
    const ready = S.list.filter((p) => p.ready).length;
    $("#sideCount").textContent = `${ready} with a step-through · all ${S.list.length} with notes`;
    sideProgress();
    $("#sideSearch").oninput = (e) => {
      const q = e.target.value.trim().toLowerCase();
      $("#sideList").querySelectorAll(".sgroup").forEach((g) => {
        let any = false;
        g.querySelectorAll(".sitem").forEach((it) => { const hit = !q || it.dataset.q.includes(q); it.hidden = !hit; any = any || hit; });
        g.hidden = !any; if (q && any) g.open = true;
      });
    };
    $("#sideList").addEventListener("click", (e) => { if (e.target.closest("a.sitem") && matchMedia("(max-width: 900px)").matches) sideSet(false); });
    $("#sideToggle").onclick = () => sideSet(document.body.classList.contains("side-closed"));
    $("#sideOpen").onclick = () => sideSet(true);
    $("#sideScrim").onclick = () => sideSet(false);
    const phone = matchMedia("(max-width: 900px)").matches;
    sideSet(phone ? false : localStorage.getItem("lab-side") !== "0", true);
  }
  function sideSet(open, first) {
    const phone = matchMedia("(max-width: 900px)").matches;
    document.body.classList.toggle("side-closed", !open);
    $("#sideToggle").setAttribute("aria-expanded", String(open));
    $("#sideToggle").textContent = open ? "«" : "»";
    $("#sideToggle").title = (open ? "Hide" : "Show") + " problem list ( [ )";
    $("#sideToggle").setAttribute("aria-label", (open ? "Hide" : "Show") + " problem list");
    $("#sideScrim").hidden = !(open && phone);
    if (!phone && !first) localStorage.setItem("lab-side", open ? "1" : "0");
    if (!first) window.dispatchEvent(new Event("resize")); // panels re-measure for the new width
  }
  // website: the group counts and ticks show what you solved (every problem there has a step-through)
  function sideProgress() {
    const site = window.labSite; if (!site) return;
    let all = 0;
    $("#sideList").querySelectorAll(".sgroup").forEach((g) => {
      let n = 0;
      const items = g.querySelectorAll("a.sitem");
      items.forEach((a) => { const on = site.isSolved(+a.dataset.id); a.classList.toggle("solved", on); a.title = on ? "Solved" : ""; n += on; });
      const c = g.querySelector("summary > span:last-child");
      c.textContent = `${n}/${items.length}`; c.title = `${n} of ${items.length} solved`;
      all += n;
    });
    $("#sideCount").textContent = `${all} of ${S.list.length} solved`;
  }
  function sideMark(pid) {
    $("#sideList").querySelectorAll("a.sitem").forEach((a) => a.setAttribute("aria-current", String(+a.dataset.id === pid)));
  }
  function themeLabel() { $("#themeName").textContent = document.documentElement.dataset.theme === "dark" ? "Light mode" : "Dark mode"; }

  async function route() {
    const m = location.hash.match(/#\/p\/(\d+)(?:\/a\/(\d+))?(?:\/s\/([\w-]+))?/);
    const ready = S.list.filter((p) => p.ready);
    const pid = m ? +m[1] : (ready[0] || S.list[0]).id;
    sideMark(pid);
    if (!S.prob || S.prob.id !== pid) {
      S.prob = await api("/api/problem/" + pid);
      S.custom = ""; S.num = null; S.scen = null; S.openCode = {};
      setFocus(false);
      renderPage();
      window.scrollTo(0, 0);
    }
    if (window.labSite) window.labSite.seen(pid);
    if (!S.prob.ready) return;
    S.num = m && m[2] ? +m[2] : (S.num && S.prob.approaches.some((a) => a.num === S.num) ? S.num : S.prob.approaches[0].num);
    S.scen = m && m[3] ? m[3] : (S.scen || S.prob.scenarios[0].id);
    if (S.scen !== "mine" && !S.prob.scenarios.some((x) => x.id === S.scen)) S.scen = S.prob.scenarios[0].id;
    renderStepper(); renderPattern(); markLadder();
  }

  // Everything above the stepper, the stepper's frame and the sections after it.
  function renderPage() {
    const p = S.prob;
    renderProblem(); renderPath(); renderUnderstand(); renderTry(); renderLadder(); renderMistakes();
    $("#stepBody").hidden = !p.ready;
    $("#soon").hidden = p.ready;
    if (!p.ready) $("#stepperSub").hidden = true;
    if (!p.ready) { renderSoon(); $("#pattern").hidden = true; window.labState = S; }
    spy();
  }

  // Section 4. While the problem is locked it shows one small card and nothing else: approach names, costs,
  // pictures and even the scenario names give the solutions away, so they are not loaded either.
  function renderStepper() {
    const open = unlocked();
    $("#stepBody").classList.toggle("locked", !open);
    $("#stepperSub").hidden = !open;
    renderLock();
    window.labState = S;   // read by the dev tests (dev/stability.py)
    if (!open) { stop(); S.trace = null; setFocus(false); return; }
    renderTabs(); renderInputs(); load();
  }
  function unlockNow() {
    localStorage.setItem("lab-showme-" + S.prob.id, "1");
    if (S.prob.ready) { renderStepper(); renderPattern(); }
    renderPath(); renderUnderstand(); renderTry(); renderLadder(); renderMistakes(); markLadder(); spy();
  }

  // On the website "Mark as solved" is a tick you give yourself: it never opens the solutions. Only SHOW ME
  // (or the tutor's own record of a solve, in data/progress.json) does.
  function unlocked() {
    if (!S.prob) return false;
    const solved = window.labSite ? window.labSite.byTutor(S.prob.id) : S.prob.solved;
    return !!(solved || localStorage.getItem("lab-showme-" + S.prob.id) === "1");
  }

  async function load() {
    stop();
    const input = S.scen === "mine" ? S.custom : S.prob.scenarios.find((s) => s.id === S.scen).text;
    $("#inputs .err") && ($("#inputs .err").textContent = "");
    try {
      S.trace = unpackSteps(await api(`/api/trace?pid=${S.prob.id}&a=${S.num}&input=${encodeURIComponent(input)}`));
    } catch (e) {
      const er = $("#inputs .err"); if (er) er.textContent = e.message;
      S.trace = null;
      $("#stepcard").innerHTML = `<div class="refused"><b>Can't run that input.</b><br>${esc(e.message)}</div>`;
      ["#viz", "#cond", "#vars", "#counters", "#history", "#code"].forEach((q) => ($(q).innerHTML = ""));
      $("#controls").hidden = true; return;
    }
    $("#controls").hidden = false;
    $("#history").hidden = S.trace.history === false;   // the scene (or the picture type) says it doesn't help here
    window.labState = S; // read by the dev tests (dev/stability.py)
    S.lockSizes = lockSizes;
    S.answered = {};
    const idx = visible();
    S.pos = idx.length ? idx[0] : 0;
    renderCode(); lockSizes(); draw(); renderRace(); barSizes();
  }

  // ---------- problem header ----------
  const linkBtns = (L, cls) => `${L.NeetCode ? `<a class="${cls}" href="${esc(L.NeetCode)}" target="_blank" rel="noopener">NeetCode ↗</a>` : ""}${L.LeetCode ? `<a class="${cls}" href="${esc(L.LeetCode)}" target="_blank" rel="noopener">LeetCode ↗</a>` : ""}`;
  function renderProblem() {
    const p = S.prob;
    const site = window.labSite, row = site && S.list.find((x) => x.id === p.id);
    const crumbs = site ? `<nav class="crumbs" aria-label="Breadcrumb"><a href="${site.root}#roadmap">Roadmap</a><span aria-hidden="true">›</span>${row && row.pslug ? `<a href="${site.root}pattern/${row.pslug}/">${esc(p.pattern || "")}</a><span aria-hidden="true">›</span>` : ""}<span>#${p.id}</span></nav>` : "";
    const solvedBtn = site ? `<button class="solvebtn${p.solved ? " on" : ""}" id="solvedBtn" aria-pressed="${p.solved ? "true" : "false"}" title="${p.solved ? "Click to undo" : "Tick this when you have solved it yourself"}">${p.solved ? "✓ Solved" : "Mark as solved"}</button>` : "";
    $("#problem").innerHTML = `${crumbs}
      <div class="phead-row"><h1>${esc(p.title.replace(/^\d+\.\s*/, ""))}</h1><span class="plinks">${solvedBtn}${linkBtns(p.links, "linkbtn")}</span></div>
      <div class="pmeta"><span class="pill ${(p.difficulty || "").toLowerCase()}">${esc(p.difficulty || "")}</span>
        <span class="pill">#${p.id} of NeetCode 150</span>${p.lc ? `<span class="pill">LeetCode ${p.lc}</span>` : ""}<span class="pill">${esc(p.pattern || "")}</span>
        ${p.ready ? `<span class="pill ok">step-through ready</span>` : `<span class="pill soonpill">step-through coming soon</span>`}</div>`;
    const sb = $("#solvedBtn");
    if (sb) sb.onclick = () => { p.solved = site.setSolved(p.id, !p.solved); sideProgress(); renderPage(); if (p.ready) { renderStepper(); renderPattern(); markLadder(); } $("#solvedBtn").focus(); };
  }

  // ---------- learning path: 1 Understand → 2 Try → 3 SHOW ME → 4 Step through → 5 Mistakes ----------
  function renderPath() {
    const p = S.prob, open = unlocked();
    const steps = [
      ["understand", "1", "Understand", ""],
      ["try", "2", "Try it yourself", p.solved ? "✓" : ""],
      ["ladder", "3", "SHOW ME", open ? "✓" : "🔒"],
      ["stepper", "4", "Step through", p.ready ? (open ? "" : "🔒") : "soon"],
      ["mistakes", "5", "Mistakes & interview", open ? "" : "🔒"],
    ];
    $("#path").innerHTML = `<ol>${steps.map(([id, n, t, mark], k) => `${k ? '<li class="sep" aria-hidden="true">›</li>' : ""}<li><a href="#${id}" data-go="${id}"><span class="pn">${n}</span><span class="pt">${t}</span>${mark ? `<span class="pm${mark === "soon" ? " soon" : ""}">${mark}</span>` : ""}</a></li>`).join("")}</ol>`;
    $("#path").querySelectorAll("[data-go]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); goTo(a.dataset.go); }));
    barSizes();
  }
  // the real heights of the sticky bars, so the controls sit right under the path band (desktop)
  // and the step-through keeps room for the bottom controls (phone)
  function barSizes() {
    const r = document.documentElement.style;
    const p = $("#path").getBoundingClientRect().height, c = $("#controls").getBoundingClientRect().height;
    if (p) r.setProperty("--path-h", Math.round(p) + "px");
    if (c) r.setProperty("--ctl-h", Math.round(c) + "px");
  }
  window.addEventListener("resize", () => requestAnimationFrame(barSizes));
  const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  function goTo(id) { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: smooth(), block: "start" }); }
  // highlight the section you're reading
  function spy() {
    const secs = [...document.querySelectorAll(".lsec")].filter((x) => !x.hidden);
    const line = ($("#path").getBoundingClientRect().bottom || 0) + 40;
    let cur = secs[0];
    secs.forEach((x) => { if (x.getBoundingClientRect().top <= line) cur = x; });
    if (window.innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = secs[secs.length - 1] && secs[secs.length - 1].getBoundingClientRect().top < window.innerHeight ? secs[secs.length - 1] : cur;
    $("#path").querySelectorAll("[data-go]").forEach((a) => a.setAttribute("aria-current", String(!!cur && a.dataset.go === cur.id)));
  }
  let spyT = 0;
  window.addEventListener("scroll", () => { if (!spyT) spyT = requestAnimationFrame(() => { spyT = 0; spy(); }); }, { passive: true });

  const secHead = (n, title, extra) => `<div class="sec-head"><span class="sec-num" aria-hidden="true">${n}</span><h2>${title}</h2>${extra || ""}</div>`;

  // ---------- 1. Understand (no spoilers) ----------
  function renderUnderstand() {
    const p = S.prob, U = p.learn.understand, open = unlocked();
    const plain = p.ready ? `<p>${inline(p.plain)}</p>` : md(U.intro_md);
    const extras = U.extras.map((x) => `<div class="callout"><b>${inline(x.title)}</b> ${md(x.md).replace(/^<p>/, "").replace(/<\/p>$/, "")}</div>`).join("");
    const cons = U.constraints.length ? `<h3>Constraints, and what they mean for you</h3>${U.constraints_note ? `<p class="muted small">${inline(U.constraints_note)}</p>` : ""}
      <ul class="cons">${U.constraints.map((c) => `<li><div class="ct">${inline(c.text)}</div>${!c.means ? ""
        // a meaning that names a technique gives part of the answer away: fold it until SHOW ME
        : c.hint && !open ? `<details class="chint"><summary>What it hints at <span class="muted small">(a small hint about the solution)</span></summary><div class="cm"><span class="carr" aria-hidden="true">→</span><span>${inline(c.means)}</span></div></details>`
        : `<div class="cm"><span class="carr" aria-hidden="true">→</span><span>${inline(c.means)}</span></div>`}</li>`).join("")}</ul>` : "";
    const ex = p.learn.example_pic;
    // a design problem: show each call's result right after the call, not as a separate list
    const opsRes = ex && ex.args.length === 1 && ex.args[0].kind === "ops" && ex.out.ok && Array.isArray(ex.out.value) &&
      ex.out.value.length === ex.args[0].value[0].length ? ex.out.rets : null;
    const pic = ex ? `<div class="expic">
        <div class="exside"><div class="exlab">input${opsRes ? " → what each call returns" : ""}</div>${ex.args.map((a) => `<div class="exarg">${opsRes ? "" : `<span class="exname">${esc(a.name)}</span>`}${exDraw(a.kind, a.kind === "ops" ? a : a.value, opsRes)}</div>`).join("")}</div>
        <div class="exarrow" aria-hidden="true">→</div>
        ${opsRes ? "" : `<div class="exside"><div class="exlab">output</div><div class="exarg">${ex.out.ok ? exDraw(outKind(ex.out), ex.out.value) : `<span>${inline(ex.out.text)}</span>`}</div></div>`}
      </div>${ex.why ? `<p class="exwhy"><b>Why:</b> ${inline(ex.why)}</p>` : ""}` : "";
    const exNote = U.example_md ? (ex && ex.source === "scene" ? `<details class="exnote"><summary>The example in your notes</summary>${md(U.example_md)}</details>` : `<div class="exnote open">${md(U.example_md)}</div>`) : "";
    $("#understand").innerHTML = secHead(1, "Understand the problem", `<span class="tag ok">no spoilers</span>`) + `
      <div class="ugrid">
        <div class="ucol"><h3 class="first">What it's asking</h3><div class="plain">${plain}</div>${extras}${cons}</div>
        <div class="ucol"><h3 class="first">Example</h3>${pic}${exNote}${edgeChips(open)}</div>
      </div>
      ${U.clarify.length ? `<details class="clar"><summary>Clarifying questions to ask the interviewer <span class="count">${U.clarify.length}</span></summary>
        <ol class="qa">${U.clarify.map((q) => `<li><div class="q">${inline(q.q)}</div>${q.a ? `<div class="a">${inline(q.a)}</div>` : ""}</li>`).join("")}</ol></details>` : ""}`;
    wireEdges($("#understand"));
  }
  function outKind(o) { if (o.kind) return o.kind; return guessKind(o.value); }
  function guessKind(v) {
    if (typeof v === "boolean") return "bool";
    if (typeof v === "number") return "int";
    if (typeof v === "string") return "str";
    if (Array.isArray(v)) {
      if (v.length && v.every((r) => Array.isArray(r))) return "matrix";
      if (v.length && v.every((x) => typeof x === "string")) return "str_list";
      return "int_list";
    }
    return "text";
  }
  function edgeChips(open) {
    const E = S.prob.learn.edges.rows;
    if (!E.length) return "";
    const act = (r) => open && S.prob.ready && (r.scenario || r.try);
    return `<h3>Edge cases to test <span class="muted small">(from your notes)</span></h3>
      <div class="echips">${E.map((r, k) => {
        const label = `<span class="ein">${inline(r.input)}</span>${r.expected ? `<span class="earr" aria-hidden="true">→</span><span class="eout">${inline(r.expected)}</span>` : ""}`;
        const tip = esc(stripMd(r.input) + (r.expected ? " → " + stripMd(r.expected) : ""));
        // a case written in words wraps instead of being cut off (there is no hover on a phone)
        const wrap = tip.length > 34 ? " wrap" : "";
        return act(r) ? `<button class="echip go${wrap}" data-edge="${k}" title="${r.scenario ? "Watch this case in the step-through" : "Run this case as your own input"}: ${tip}"><span class="eico" aria-hidden="true">${r.scenario ? "▶" : "↪"}</span>${label}</button>`
          : `<span class="echip${wrap}" title="${tip}">${label}</span>`;
      }).join("")}</div>
      <p class="muted small ehint">${!S.prob.ready ? "Work these out by hand: they are the cases interviewers ask about." : open ? "▶ watch it in the step-through · ↪ run it as your own input" : "After SHOW ME, click a case to watch it in the step-through."}</p>`;
  }
  const stripMd = (t) => String(t || "").replace(/`|\*\*/g, "");
  function wireEdges(root) {
    root.querySelectorAll("[data-edge]").forEach((b) => (b.onclick = () => {
      const r = S.prob.learn.edges.rows[+b.dataset.edge];
      if (r.scenario) location.hash = `#/p/${S.prob.id}/a/${S.num}/s/${r.scenario}`;
      else if (r.try) { S.custom = r.try; S.scen = "mine"; renderInputs(); load(); }
      goTo("stepper");
    }));
  }

  // ---------- example pictures (the right kind of picture for each input) ----------
  const fmtv = (v) => val(v);
  function exDraw(kind, v, res) {
    try {
      switch (kind) {
        case "int_list": case "list": return Array.isArray(v) ? exCells(v) : exBox(v);
        case "str": return exChars(v);
        case "str_list": return `<div class="exwords">${v.map((w) => `<span class="exword">${esc(JSON.stringify(w))}</span>`).join("") || '<span class="muted small">[] (empty)</span>'}</div>`;
        case "int": case "number": case "node_ref": return exBox(v);
        case "bool": return `<span class="verdict ${v ? "true" : "false"}">${v ? "True" : "False"}</span>`;
        case "tree": return exTree(v);
        case "linked_list": return exLinked(v);
        case "random_list": return exRandom(v);
        case "linked_lists": return `<div class="exstack">${v.map((r) => exLinked(r)).join("")}</div>`;
        case "grid": case "matrix": return exGrid(v);
        case "intervals": return exIntervals(v);
        case "pairs": case "edges": return `<div class="exwords">${v.map((e) => `<span class="exword">${esc("[" + e.map(fmtv).join(", ") + "]")}</span>`).join("") || '<span class="muted small">[] (none)</span>'}</div>`;
        case "graph": return exGraph(v);
        case "ops": return `<div class="exwords">${(v.calls || []).map((t, i) => `<span class="exword op">${esc(t)}${res && i && res[i] !== "None" ? ` <b class="opres">→ ${esc(res[i])}</b>` : ""}</span>`).join("")}</div>`;
        default: return `<code>${esc(JSON.stringify(v))}</code>`;
      }
    } catch (e) { return `<code>${esc(JSON.stringify(v))}</code>`; }
  }
  const exBox = (v) => `<span class="exbox">${esc(fmtv(v))}</span>`;
  function exCells(v) {
    if (!v.length) return '<span class="muted small">[] (empty list)</span>';
    if (v.length > 16) return `<code class="exin">${esc(JSON.stringify(v))}</code>`;
    return `<div class="excells">${v.map((x, i) => `<span class="excell"><i>${i}</i>${esc(fmtv(x))}</span>`).join("")}</div>`;
  }
  function exChars(s) {
    if (!s.length) return '<span class="muted small">"" (empty string)</span>';
    if (s.length > 24) return `<code class="exin">${esc(JSON.stringify(s))}</code>`;
    return `<div class="excells chars">${[...s].map((c, i) => `<span class="excell"><i>${i}</i>${c === " " ? "␣" : esc(c)}</span>`).join("")}</div>`;
  }
  function exLinked(v) {
    if (!v.length) return '<span class="exnone">None</span> <span class="muted small">(empty list)</span>';
    return `<div class="exlinked">${v.map((x) => `<span class="exnode">${esc(fmtv(x))}</span><span class="exnext" aria-hidden="true">→</span>`).join("")}<span class="exnone">None</span></div>`;
  }
  // LeetCode's [[val, random_index], ...]: the nodes in a row, a second line says where each random points
  function exRandom(v) {
    if (!v.length) return '<span class="exnone">None</span> <span class="muted small">(empty list)</span>';
    return `<div class="exlinked">${v.map((p, i) => `<span class="exnode" title="node ${i}">${esc(fmtv(p[0]))}<sub class="exrnd">${p[1] == null ? "∅" : "→" + p[1]}</sub></span><span class="exnext" aria-hidden="true">→</span>`).join("")}<span class="exnone">None</span></div>` +
      `<div class="muted small">Small mark under each value = its <code>random</code> pointer: the position (0, 1, 2…) of the node it points at, or ∅ for None.</div>`;
  }
  function exGrid(v) {
    const bits = v.every((r) => r.every((x) => x === "0" || x === "1" || x === "#" || x === "."));   // a map: mark its land / walls
    if (!v.length) return '<span class="muted small">[] (empty)</span>';
    if (v.length > 12 || v[0].length > 14) return `<code class="exin">${esc(JSON.stringify(v))}</code>`;
    return `<table class="exgrid">${v.map((r) => `<tr>${r.map((x) => `<td class="${bits && (x === "1" || x === "#") ? "on" : ""}">${esc(typeof x === "string" ? x : fmtv(x))}</td>`).join("")}</tr>`).join("")}</table>`;
  }
  function exIntervals(v) {
    if (!v.length) return '<span class="muted small">[] (none)</span>';
    const lo = Math.min(...v.map((x) => x[0])), hi = Math.max(...v.map((x) => x[1]), lo + 1), W = 300, P = 12;
    const X = (t) => P + ((t - lo) / (hi - lo)) * (W - 2 * P);
    const rows = v.map((x, i) => `<rect class="iv" x="${X(x[0])}" y="${8 + i * 22}" width="${Math.max(4, X(x[1]) - X(x[0]))}" height="12" rx="4"/><text class="ivt" x="${X(x[1]) + 6}" y="${18 + i * 22}">[${x[0]}, ${x[1]}]</text>`).join("");
    return `<svg class="ivsvg" viewBox="0 0 ${W + 70} ${v.length * 22 + 12}" width="${W + 70}" style="max-width:100%;height:auto">${rows}</svg>`;
  }
  function exGraph(adj) {
    if (!adj.length) return '<span class="exnone">None</span> <span class="muted small">(empty graph)</span>';
    const n = adj.length, R = n === 1 ? 0 : 70, C = 95, pos = (i) => [C + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), C + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)];
    let g = "";
    adj.forEach((nb, i) => (nb || []).forEach((j) => { if (j - 1 > i) { const a = pos(i), b = pos(j - 1); g += `<line class="tedge" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`; } }));
    adj.forEach((_, i) => { const [x, y] = pos(i); g += `<g class="tnode"><circle cx="${x}" cy="${y}" r="17"/><text x="${x}" y="${y + 5}">${i + 1}</text></g>`; });
    return `<svg class="tsvg" viewBox="0 0 190 190" width="190" height="190">${g}</svg>`;
  }
  function exTree(level) {
    if (!level.length || level[0] === null) return '<span class="exnone">None</span> <span class="muted small">(empty tree)</span>';
    return window.Viz.treeSvg(window.Viz.levelTree(level), { ghosts: false, small: true });
  }

  // ---------- 2. Try it yourself + the hint ladder ----------
  // Four hints per problem, opened one at a time and only in order: a guiding question, the pattern and why it
  // fits, the approach in plain English, then pseudocode. How many are open is remembered in this browser.
  const HINT_NAMES = ["A question to think about", "The pattern, and why it fits", "The approach in plain English", "Pseudocode"];
  const hintsOpen = () => Math.max(0, Math.min(4, +localStorage.getItem("lab-hints-" + S.prob.id) || 0));
  // pseudocode: a line that wraps on a phone continues under its own start, not at the left edge
  const hang = (html) => html.replace(/(<pre[^>]*><code[^>]*>)([\s\S]*?)<\/code><\/pre>/g, (m, open, t) => `${open}${t.replace(/\n$/, "").split("\n").map((l) => {
    const n = l.length - l.trimStart().length; return `<span class="pl" style="padding-left:${n + 2}ch">${l.trimStart() || " "}</span>`; }).join("")}</code></pre>`);
  function renderHints() {
    const H = S.prob.hints || [], k = Math.min(hintsOpen(), H.length);
    if (!H.length) return "";
    return `<div class="hints"><div class="hhead"><h3 class="first">Stuck? One hint at a time</h3>${k ? `<button class="btn tiny" id="hintReset">Hide the hints again</button>` : ""}</div>
      ${k ? "" : `<p class="hask">First say out loud what you have tried so far, even if it is slow or half finished. Then open hint 1.</p>`}
      <ol class="hlist">${H.map((h, i) => i < k
        ? `<li class="hint open"><span class="hn">${i + 1}</span><div><div class="hname">${HINT_NAMES[i]}</div><div class="htext">${hang(md(h))}</div></div></li>`
        : `<li class="hint${i === k ? " next" : ""}"><span class="hn">${i + 1}</span><div class="hname">${HINT_NAMES[i]}</div>${i === k ? `<button class="btn" id="hintNext">Show hint ${i + 1}</button>` : `<span class="muted small">after hint ${i}</span>`}</li>`).join("")}</ol>
      ${k >= 3 ? `<p class="hagain"><b>You needed hint ${k}, and that is fine.</b> Solve this one again tomorrow without any help, so it sticks.</p>` : ""}</div>`;
  }
  function renderTry() {
    const p = S.prob, n = p.learn.ladder.length, has = (p.hints || []).length > 0;
    $("#try").innerHTML = secHead(2, "Try it yourself") + `
      <div class="trygrid">
        <div class="trybtns">${linkBtns(p.links, "bigbtn")}
          <span class="status ${p.solved ? "done" : "todo"}">${p.solved ? "✓ Solved" : "○ Not solved yet"}</span></div>
        <ul class="trytips">
          <li>Say the slowest correct idea out loud first, then look for the repeated work it does.</li>
          ${has ? "" : `<li>Stuck? Type <kbd>hint</kbd> in your tutor chat: you get the next hint only, never the answer.</li>`}
          <li>Solved it, or still stuck after the hints? Press <b>SHOW ME</b> below to open the ${n} approach${n === 1 ? "" : "es"} in your notes.</li>
        </ul>
      </div>${renderHints()}`;
    const set = (v) => { try { v ? localStorage.setItem("lab-hints-" + p.id, String(v)) : localStorage.removeItem("lab-hints-" + p.id); } catch (e) { /* private mode */ } renderTry(); };
    if ($("#hintNext")) $("#hintNext").onclick = () => { set(hintsOpen() + 1); ($("#hintNext") || $("#hintReset")).focus({ preventScroll: true }); };
    if ($("#hintReset")) $("#hintReset").onclick = () => set(0);
  }

  // ---------- 3. SHOW ME gate + approach ladder ----------
  function renderLadder() {
    const p = S.prob, L = p.learn.ladder, open = unlocked();
    if (!open) {
      $("#ladder").innerHTML = secHead(3, "SHOW ME: see the approaches") + `
        <div class="gate"><div class="gate-ico" aria-hidden="true">🔒</div>
          <div><p><b>Your notes have ${L.length} approach${L.length === 1 ? "" : "es"} for this problem, from brute force to optimal.</b> They stay hidden while you practice.</p>
          <p class="muted small">SHOW ME opens the approach ladder, the step-through, the pattern card, common mistakes and interview follow-ups for this problem, and remembers it. Problems you mark "done" open by themselves.</p></div>
          <button class="btn primary" id="showme2">SHOW ME</button></div>`;
      $("#showme2").onclick = unlockNow;
      return;
    }
    const G = p.learn.glance, U = p.learn.understand;
    const badge = (r) => (r.cx_split ? `<span class="badge t">time ${esc(r.time)}</span><span class="badge s">space ${esc(r.space)}</span>`
      : r.cols.length ? r.cols.map(([h, v]) => `<span class="badge">${esc(stripMd(h))} ${inline(v)}</span>`).join("") : `<span class="badge">${esc(r.complexity)}</span>`);
    const conn = (r, prev) => {
      if (!r.delta.length && !r.waste) return `<li class="rconn plain" aria-hidden="true"><span class="rline"></span></li>`;
      return `<li class="rconn"><span class="rline" aria-hidden="true"></span><div class="rwhy">
        ${r.delta.length ? `<div class="rdelta">${r.delta.map(([k, a, b]) => `<span class="dchip"><span class="dk">${k}</span> <s>${esc(a)}</s> → <b>${esc(b)}</b></span>`).join("")}</div>` : ""}
        ${r.waste ? `<div class="rwaste"><span class="rk">What rung ${prev.num} wastes</span> ${inline(r.waste)}</div>` : ""}
        ${r.fix ? `<div class="rfix"><span class="rk">How rung ${r.num} fixes it</span> ${inline(r.fix)}</div>` : ""}</div></li>`;
    };
    $("#ladder").innerHTML = secHead(3, "Approach ladder: brute force → optimal", `<p class="muted small">${p.ready ? "Click a rung to step through it below." : "Click a rung to read its code from your notes."} ⭐ = the interview pick.</p>`) +
      `<ol class="ladder">${L.map((r, i) => `${i ? conn(r, L[i - 1]) : ""}<li class="rung${r.star ? " star" : ""}" data-n="${r.num}">
          <div class="rnum" aria-hidden="true">${r.num}</div>
          <div class="rbody">
            <div class="rtop"><span class="rname">${esc(r.title)}</span>${r.star ? `<span class="pick">⭐ interview pick</span>` : ""}${badge(r)}</div>
            <div class="ridea">${inline(r.idea)}</div>
            ${r.verdict ? `<div class="rverdict"><span class="rk">Verdict</span> ${inline(r.verdict)}</div>` : ""}
            ${!p.ready && S.openCode[r.num] ? `<pre class="mdcode py rcode"><code>${(r.code || "").replace(/\n$/, "").split("\n").map(hl).join("\n")}</code></pre>` : ""}
          </div>
          <button class="btn rgo" data-n="${r.num}">${p.ready ? "Step through ▶" : S.openCode[r.num] ? "Hide code" : "Show code"}</button>
        </li>`).join("")}</ol>
      ${G.ranking_md ? `<div class="ranking">${md(G.ranking_md)}</div>` : ""}
      ${U.glossary.length ? `<details class="gloss"><summary>Words used in the solutions <span class="count">${U.glossary.length}</span></summary><dl>${U.glossary.map((g) => `<div><dt>${inline(g.term)}</dt><dd>${inline(g.means)}</dd></div>`).join("")}</dl></details>` : ""}`;
    $("#ladder").querySelectorAll(".rgo").forEach((b) => (b.onclick = () => {
      const n = +b.dataset.n;
      if (p.ready) { location.hash = `#/p/${p.id}/a/${n}/s/${S.scen || p.scenarios[0].id}`; goTo("stepper"); }
      else { S.openCode[n] = !S.openCode[n]; renderLadder(); }
    }));
    markLadder();
  }
  function markLadder() {
    $("#ladder").querySelectorAll(".rung").forEach((r) => r.classList.toggle("on", S.prob.ready && +r.dataset.n === S.num));
  }

  // ---------- 4. no scene yet ----------
  function renderSoon() {
    const p = S.prob;
    $("#soon").innerHTML = `<div class="soonbox"><div class="gate-ico" aria-hidden="true">🛠️</div><div>
      <p><b>The step-through for this problem is coming soon.</b> Everything else on this page already comes from your notes.</p>
      <p class="muted small">Meanwhile: work through sections 1 and 2, then ${unlocked() ? "open the rungs of the approach ladder above to read each approach's tested code" : "press SHOW ME to read every approach's tested code in the ladder"}. Problems with a step-through are the ones not greyed out in the list on the left.</p></div></div>`;
  }

  // ---------- 5. Mistakes & interview ----------
  function renderMistakes() {
    const p = S.prob, open = unlocked();
    if (!open) {
      $("#mistakes").innerHTML = secHead(5, "Mistakes & interview") + `<p class="muted locked-note">🔒 Opens with SHOW ME: common mistakes, why each edge case is tricky, interviewer follow-ups and related problems. (They give hints away.)</p>`;
      return;
    }
    const M = p.learn.mistakes, E = p.learn.edges, F = p.learn.followups, R = p.learn.related;
    const go = (r, k) => (p.ready && (r.scenario || r.try) ? `<button class="btn tiny" data-edge="${k}" title="${r.scenario ? "Watch it in the step-through" : "Run it as your own input"}">${r.scenario ? "▶ watch" : "↪ run"}</button>` : "");
    const rel = R.items.map((it) => {
      const lc = it.links.find((l) => l.lc_slug) || it.links[0];
      const more = it.links.filter((l) => l !== lc);
      const tags = it.links.filter((l) => l.nc_id).map((l) => `<a class="btn tiny lab" href="#/p/${l.nc_id}" title="${esc(l.name)} in this lab">#${l.nc_id} in the lab</a>${l.neetcode ? `<a class="btn tiny" href="${esc(l.neetcode)}" target="_blank" rel="noopener">NeetCode ↗</a>` : ""}`).join("");
      return `<li><div class="relname">${lc ? `<a href="${esc(lc.url)}" target="_blank" rel="noopener">${inline(lc.label)}</a>` : inline(it.md)}${more.map((l) => ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">${inline(l.label)}</a>`).join("")}</div>
        ${it.note ? `<div class="relnote">${inline(it.note)}</div>` : ""}
        <div class="rellinks">${tags}${lc && lc.leetcode ? `<a class="btn tiny" href="${esc(lc.leetcode)}" target="_blank" rel="noopener">LeetCode ↗</a>` : ""}${!it.links.some((l) => l.nc_id) ? `<span class="muted small">not in the NeetCode 150</span>` : ""}</div></li>`;
    }).join("");
    $("#mistakes").innerHTML = secHead(5, "Mistakes & interview") + `
      <div class="mgrid">
        <div><h3 class="first">Common mistakes <span class="count">${M.items.length}</span></h3>${M.intro_md ? md(M.intro_md) : ""}
          <ul class="mlist">${M.items.map((x) => `<li><span class="mx" aria-hidden="true">✗</span><div>${md(x)}</div></li>`).join("")}</ul></div>
        <div><h3 class="first">Edge cases, and why they're tricky</h3>
          <div class="tablewrap"><table class="etable"><tr><th>Input</th><th>Expected</th><th>Why it's tricky</th>${p.ready ? "<th></th>" : ""}</tr>
          ${E.rows.map((r, k) => `<tr><td>${inline(r.input)}</td><td>${inline(r.expected)}</td><td>${inline(r.why)}</td>${p.ready ? `<td>${go(r, k)}</td>` : ""}</tr>`).join("")}</table></div>
          ${E.after_md ? `<div class="eafter">${md(E.after_md)}</div>` : ""}</div>
      </div>
      <h3>Interviewer follow-ups <span class="count">${F.length}</span> <span class="muted small">question first: think, then click to see the answer</span></h3>
      <div class="fus">${F.map((f) => `<details class="fu"><summary><span class="qk">Q</span><span>${inline(f.q)}</span></summary><div class="ans">${md(f.a_md)}</div></details>`).join("")}</div>
      <h3>Related problems <span class="count">${R.items.length}</span></h3>
      <ul class="rel">${rel}</ul>
      ${R.sources.length ? `<details class="srcs"><summary>Sources your notes used <span class="count">${R.sources.length}</span></summary><ul>${R.sources.map((x) => `<li>${inline(x)}</li>`).join("")}</ul></details>` : ""}`;
    wireEdges($("#mistakes"));
  }

  // a cost the notes give in words ("set O(1), get O(n)"), with the space from the at-a-glance table when it is missing
  function cxText(a) {
    const r = S.prob.learn.ladder.find((x) => x.num === a.num), sp = r && r.cols.find(([h]) => /space/i.test(h));
    return a.complexity + (sp && !/space|memory/i.test(a.complexity) && sp[1].length < 40 ? (a.complexity ? " · " : "") + stripMd(sp[1]) + " space" : "");
  }
  function renderTabs() {
    $("#tabs").innerHTML = S.prob.approaches.map((a) =>
      `<button class="tab" role="tab" aria-selected="${a.num === S.num}" data-n="${a.num}">
        <span class="t">${a.num}. ${a.star ? "⭐ " : ""}${esc(a.title)}</span><span class="c">${a.cx_split === false ? esc(cxText(a)) : `${esc(a.time)} time · ${esc(a.space)} space`}</span></button>`).join("");
    const selTab = $("#tabs").querySelector('[aria-selected="true"]');
    if (selTab && $("#tabs").scrollWidth > $("#tabs").clientWidth) $("#tabs").scrollLeft = selTab.offsetLeft - $("#tabs").offsetLeft - 8;
    $("#tabs").querySelectorAll(".tab").forEach((b) => (b.onclick = () => { location.hash = `#/p/${S.prob.id}/a/${b.dataset.n}/s/${S.scen}`; }));
    const a = S.prob.approaches.find((x) => x.num === S.num);
    $("#approachMeta").innerHTML = `<span><b>Picture:</b> ${inline(a.visual)}</span><span><b>What we count:</b> ${a.counters.map((c) => inline(c.label)).join(", ")}</span>`;
    renderFocusBar();
  }

  // ---------- focus mode: only the step-through, on the whole screen ----------
  function setFocus(on) {
    if (on === document.body.classList.contains("focus")) return;
    document.body.classList.toggle("focus", on);
    $("#focusBar").hidden = !on;
    drawControls();
    if (S.trace && !S.trace.refused) lockSizes();   // panels re-measure for the new width
    if (on) window.scrollTo(0, 0); else $("#stepper").scrollIntoView({ block: "start" });
  }
  function renderFocusBar() {
    const p = S.prob, opt = (v, t, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(t)}</option>`;
    $("#focusBar").innerHTML = `<b>${p.id}. ${esc(p.title.replace(/^\d+\.\s*/, ""))}</b>
      <label>Approach <select id="fApp">${p.approaches.map((a) => opt(a.num, `${a.num}. ${a.star ? "⭐ " : ""}${a.title}`, a.num === S.num)).join("")}</select></label>
      <label>Input <select id="fScen">${p.scenarios.map((x) => opt(x.id, x.label, x.id === S.scen)).join("")}${S.scen === "mine" ? opt("mine", "My input", true) : ""}</select></label>
      <button class="btn" id="fExit" title="Back to the whole page (Esc or F)">✕ Exit focus</button>`;
    $("#fApp").onchange = (e) => { location.hash = `#/p/${p.id}/a/${e.target.value}/s/${S.scen}`; e.target.blur(); };
    $("#fScen").onchange = (e) => { location.hash = `#/p/${p.id}/a/${S.num}/s/${e.target.value}`; e.target.blur(); };
    $("#fExit").onclick = () => setFocus(false);
  }

  function renderInputs() {
    const sc = S.prob.scenarios;
    const cur = sc.find((s) => s.id === S.scen);
    $("#inputs").innerHTML = sc.map((s) => `<button class="chip" aria-pressed="${s.id === S.scen}" data-s="${s.id}" title="${esc(s.desc)}">${esc(s.label)}</button>`).join("") +
      `<span class="mine"><label for="mineIn" class="small muted">Or try your own:</label><input type="text" id="mineIn" placeholder="e.g. ${esc(S.prob.input.placeholder)}" value="${esc(S.custom)}">
       <button class="btn" id="mineGo">Run mine</button></span>
       <div class="scenario-desc">${cur ? `<b>${esc(cur.label)}:</b> <code>${esc(cur.text)}</code>. ${esc(cur.desc)}${cur.counts_only ? ' <i>Counts only: too big to draw, so you see the work numbers, not pictures.</i>' : ''}` : S.scen === "mine" ? `<b>My input:</b> <code>${esc(S.custom)}</code>` : ""}</div><div class="err" role="alert"></div>`;
    $("#inputs").querySelectorAll(".chip").forEach((b) => (b.onclick = () => { location.hash = `#/p/${S.prob.id}/a/${S.num}/s/${b.dataset.s}`; }));
    const go = () => { S.custom = $("#mineIn").value.trim(); S.scen = "mine"; renderInputs(); load(); };
    $("#mineGo").onclick = go;
    $("#mineIn").onkeydown = (e) => { if (e.key === "Enter") go(); };
  }

  function renderLock() {
    const L = $("#lock"), open = unlocked();
    L.hidden = open;
    if (open) { L.innerHTML = ""; return; }
    L.innerHTML = `<div class="gate-ico" aria-hidden="true">🔒</div>
      <div><p><b>The step-through opens with SHOW ME.</b> Try the problem yourself first, on ${S.prob.links.NeetCode ? `<a href="${esc(S.prob.links.NeetCode)}" target="_blank" rel="noopener">NeetCode</a> or ` : ""}<a href="${esc(S.prob.links.LeetCode)}" target="_blank" rel="noopener">LeetCode</a>. Stuck? Open a <a href="#try" id="lockHint">hint</a>.</p>
      <p class="muted small">Then you can watch every approach run line by line, with pictures, on ready-made inputs or your own.</p></div>`;
    $("#lockHint").onclick = (e) => { e.preventDefault(); goTo("try"); };
  }

  // ---------- stepping ----------
  function visible() {
    const st = (S.trace && S.trace.steps) || [];
    const out = [];
    st.forEach((s, i) => { if (S.mode === "teach" ? s.beat : (s.real || s.call)) out.push(i); });
    return out;
  }
  function go(delta) {
    const v = visible(); if (!v.length) return;
    let k = v.indexOf(S.pos); if (k < 0) k = 0;
    const nk = Math.max(0, Math.min(v.length - 1, k + delta));
    S.pos = v[nk]; draw();
    if (nk === v.length - 1) stop();
  }
  function jump(k) { const v = visible(); S.pos = v[Math.max(0, Math.min(v.length - 1, k))]; draw(); }
  function play() {
    if (S.playing) return stop();
    const v = visible(); if (v.indexOf(S.pos) === v.length - 1) jump(0);
    S.playing = setInterval(() => { if (pendingPredict()) return stop(); go(1); }, 1500 / S.speed);
    drawControls();
  }
  function stop() { if (S.playing) clearInterval(S.playing); S.playing = null; drawControls(); }
  function setMode(m) {
    const cur = S.trace && S.trace.steps[S.pos];
    S.mode = m; localStorage.setItem("lab-mode", m);
    const v = visible();
    // stay at the same moment: nearest visible step at or before the current one
    let best = v[0];
    v.forEach((i) => { if (i <= S.pos) best = i; });
    if (cur && !cur.real && m === "line") best = v.find((i) => i >= S.pos) ?? best;
    S.pos = best; draw();
  }
  function pendingPredict() {
    const st = S.trace && S.trace.steps[S.pos];
    return S.predict && st && st.cond && st.cond.result !== null && !S.answered[S.pos];
  }
  function keys(e) {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "Escape" && document.body.classList.contains("focus")) { setFocus(false); return; }
    if (e.key === "[") { sideSet(document.body.classList.contains("side-closed")); return; }
    if (e.key === " " && /BUTTON|A|SUMMARY/.test(e.target.tagName)) return; // let Space press the focused button
    if (!S.trace || !unlocked()) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === " ") { e.preventDefault(); play(); }
    else if (e.key.toLowerCase() === "l") setMode(S.mode === "teach" ? "line" : "teach");
    else if (e.key.toLowerCase() === "r") { stop(); jump(0); }
    else if (e.key === "End") { e.preventDefault(); stop(); jump(1e9); }
    else if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey) setFocus(!document.body.classList.contains("focus"));
  }

  // ---------- drawing ----------
  // Where the comment of a Python line starts (a # outside quotes), or -1.
  function commentAt(t) {
    let q = "";
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) { if (ch === "\\") i++; else if (ch === q) q = ""; }
      else if (ch === "'" || ch === '"') q = ch;
      else if (ch === "#") return i;
    }
    return -1;
  }
  // Code first, readable at any width. The notes line comments up far to the right and line long calls up
  // under their bracket, which wraps badly in a narrow panel. So each line is laid out for the real number
  // of characters that fit:
  //   it fits as written        -> as written
  //   code and comment fit      -> the comment moves closer (two spaces)
  //   the comment is too much   -> the comment goes on its own line under the code
  //   a deep continuation line  -> its indent shrinks to four more than the line it continues
  // Only spaces change, never the code; line numbers stay the ones Python reports.
  function renderCode() {
    const box = $("#code"), lines = S.trace.code.replace(/\n$/, "").split("\n");
    const cols = S.codeCols = codeCols();
    let base = 0, cut = null;      // the indent of the last line that started a statement; the shift in force
    let open = 0;                  // brackets still open from the lines before
    $("#code").innerHTML = lines.map((l, i) => {
      const rest = l.trim(), k = commentAt(rest), src = k < 0 ? rest : rest.slice(0, k).trimEnd(), cmt = k < 0 ? "" : rest.slice(k);
      let ind = l.length - l.trimStart().length;
      if (open > 0) {              // a continuation line
        if (ind + src.length > cols && ind > base + 4) cut = Math.max(cut || 0, ind - base - 4);
        if (cut) ind = Math.max(base + 4, ind - cut);
      } else { base = ind; cut = null; }
      const bare = src.replace(/(["'])(?:\\.|(?!\1).)*\1/g, "");
      open = Math.max(0, open + (bare.match(/[([{]/g) || []).length - (bare.match(/[)\]}]/g) || []).length);
      const whole = l.trimEnd().length <= cols && !cut ? rest : null;
      let tx, under = "";
      if (!src) tx = hl(rest) || " ";
      else if (whole !== null || !cmt) tx = hl(rest);
      else if (ind + src.length + 2 + cmt.length <= cols) tx = hl(src + "  " + cmt);
      else { tx = hl(src); under = `<span class="under">${hl(cmt)}</span>`; }
      return `<div class="ln${!src && rest ? " cmtline" : ""}" data-l="${i + 1}"><span class="no">${i + 1}</span><span class="arrow"></span><span class="lc"><span class="ind">${" ".repeat(ind)}</span><span class="tx">${keepTogether(tx)}${under}</span></span></div>`;
    }).join("") +
      `<div class="code-legend"><span><i>▶</i> just ran</span><span class="lnx"><i>▷</i> runs next</span><span class="lin"><i>⋯</i> still running inside</span></div>`;
    box.scrollLeft = 0;
  }
  // `-> int:`, a parameter with its type and a cell like dp[i - 1][j] never split over two lines
  const keepTogether = (h) => h.replace(/-&gt; ?[\w[\]., |]*:?|\b[A-Za-z_]\w*(?:\[(?:[^\[\]<>]|<span class="num">\d+<\/span>){0,24}\])+[,:)]*/g, (m) => `<span class="nb">${m}</span>`)
    .replace(/([(\s])(\w+: [A-Za-z]\w*[,)]?)(?=[\s:,)]|$)/g, (m, a, b) => (/class="kw">def</.test(h) ? `${a}<span class="nb">${b}</span>` : m));
  function codeCols() {
    const probe = document.createElement("div");
    probe.className = "ln"; probe.innerHTML = '<span class="no">1</span><span class="arrow"></span><span class="lc"><span class="tx"><span></span></span></span>';
    $("#code").appendChild(probe);
    const t = probe.querySelector(".tx > span"); t.textContent = "0".repeat(40);
    const ch = t.getBoundingClientRect().width / 40 || 8, w = probe.querySelector(".lc").getBoundingClientRect().width;
    probe.remove();
    return Math.max(24, Math.floor(w / ch) - 1);
  }

  // The step card, condition, variables and counters as HTML, so lockSizes can measure every
  // step's version of them without drawing the page step by step.
  const kickerHTML = (st, k, n) => `<div class="kicker"><span>${S.mode === "teach" ? "Big step" : "Python line"} ${k + 1} of ${n}</span>${st.virtual ? `<span class="virtual-tag">${esc(st.virtual)}</span>` : ""}</div>`;
  // on a phone the code is below the fold, so the card also shows the line that just ran (one line, never taller)
  const nowLine = (st) => `<div class="nowline" aria-hidden="true">${st.real || st.line ? `<b>${st.real ? "▶" : "⋯"} ${st.line}</b> ${hl(String((S.trace.code.split("\n")[st.line - 1] || st.code || "").trim()))}` : "&nbsp;"}</div>`;
  function cardParts(st, k, n, hide) {
    const T = S.trace;
    const title = st.title || st.ltitle || (st.real ? `Line ${st.line} ran` : "");
    const ans = S.answered[st.i] ? `<span class="muted small"> ${esc(S.answered[st.i])}</span>` : "";
    const used = new Set();          // glossary words already underlined on this card
    const last = k === n - 1;
    const P = {
      kicker: kickerHTML(st, k, n), line: nowLine(st),
      title: `<div class="title sslot" data-slot="title">${esc(title)}</div>`,
    };
    if (hide) {
      P.what = `<div class="row sslot" data-slot="what"><span class="lab what">your guess</span><span>Python is checking <code>${esc(st.cond.expr)}</code>, which is <code>${esc(st.cond.filled)}</code>. Will it be True or False?</span></div>`;
      P.why = `<div class="row sslot" data-slot="why"><span class="lab why">pick one</span><span class="predict"><button class="btn" data-g="1">True</button><button class="btn" data-g="0">False</button></span></div>`;
      P.next = `<div class="row sslot" data-slot="next"><span class="lab next"></span><span></span></div>`;
      return P;
    }
    P.what = `<div class="row sslot" data-slot="what"><span class="lab what">what happens</span><span>${gloss(inline(st.what || ""), used)}</span></div>`;
    P.why = `<div class="row sslot" data-slot="why"><span class="lab why">why</span><span>${st.why ? gloss(inline(st.why), used) : '<span class="muted">—</span>'}</span></div>`;
    const nx = nextText(st, title);
    P.next = last && T.draw ? `<div class="row sslot" data-slot="next"><span class="lab next done">done</span><span class="wrapup">${wrapUp(T)}${ans}</span></div>`
      : `<div class="row sslot" data-slot="next"><span class="lab next">next</span><span>${nx ? gloss(inline(nx), used) : '<span class="muted">—</span>'}${ans}</span></div>`;
    return P;
  }
  const SLOTS = ["title", "what", "why", "next"];
  function cardHTML(st, k, n, hide) {
    const P = cardParts(st, k, n, hide);
    return P.kicker + P.title + P.line + P.what + P.why + P.next;
  }
  function condHTML(st, hide) {
    if (st.cond && !hide && st.cond.result === null) {     // inside all(... for ...): the if is not decided yet
      return `<span class="lbl">The ${esc(st.code.split(" ")[0])} is still being checked</span>
      <span>${esc(st.cond.expr)}</span><span class="muted small" style="font-family:var(--font)">Python goes through the items one at a time. The answer comes when it is done.</span>`;
    }
    return st.cond && !hide ? `<span class="lbl">Why the ${esc(st.code.split(" ")[0])} went this way</span>
      <span>${esc(st.cond.expr)}</span><span>→ ${esc(st.cond.filled)}</span>
      <span>→ <span class="verdict ${st.cond.result ? "true" : "false"}">${st.cond.result ? "✓ True" : "✗ False"}</span>
      <span class="muted small" style="font-family:var(--font)">${st.cond.result ? "so the indented lines run" : "so the indented lines are skipped"}</span></span>`
      : `<span class="lbl">Condition check</span><span class="muted small" style="font-family:var(--font)">${hide ? "Make your guess first." : "No if / while on this step."}</span>`;
  }
  function varsHTML(st, pos) {
    const T = S.trace;
    const prev = prevVars(pos);
    const names = Object.keys(st.vars);
    const inner = st.frame && st.frame !== "containsDuplicate" && st.frame.startsWith("<");
    const where = T.kit ? (st.op ? "(the object's fields between calls)" : st.call ? "(the new call's inputs)" : st.frame && st.frame.startsWith("<") ? "(inside a generator)" : st.frame ? `(inside ${st.frame}${st.depth > 1 ? ", call depth " + st.depth : ""})` : "")
      : st.real ? (inner ? "(inside the generator in any(...))" : "") : "(the line is still running)";
    return `<h4>Variables right now <span class="where">${esc(where)}</span></h4>` + (names.length ? names.map((n) => {
      const changed = st.real && (st.changed || []).includes(n);
      // the old value (struck through) only when both fit on the line; a long list would show only the old one
      const old = changed && prev && n in prev && (val(prev[n]) + val(st.vars[n])).length <= 40 ? `<span class="old">${esc(val(prev[n]))}</span>` : "";
      return `<div class="var ${changed ? "changed" : ""}"><span class="vn">${esc(n)}</span><span>${old}${esc(val(st.vars[n]))}${changed ? '<span class="changed-badge">changed</span>' : ""}</span></div>`;
    }).join("") : `<p class="muted small">No variables yet.</p>`);
  }
  const vizOpts = () => ({ avail: S.vizAvail || 0 });

  function draw() {
    const T = S.trace;
    if (!T) return;
    if (T.refused) {
      $("#stepcard").innerHTML = `<div class="refused"><b>This approach can't run on this input.</b><br>${esc(T.refused)}</div>`;
      $("#viz").innerHTML = ""; $("#cond").innerHTML = ""; $("#vars").innerHTML = ""; $("#counters").innerHTML = ""; $("#history").innerHTML = "";
      document.querySelectorAll("#code .ln").forEach((d) => (d.className = "ln"));
      $("#controls").hidden = true; return;
    }
    const st = T.steps[S.pos];
    const hide = pendingPredict();
    // code
    document.querySelectorAll("#code .ln").forEach((d) => {
      const l = +d.dataset.l;
      d.className = "ln" + (st.real && l === st.line ? " ran" : "") + (!st.real && l === st.line ? " inside" : "") + (st.real && l === st.next_line && l !== st.line ? " nxt" : "");
    });
    // words
    const v = visible(), k = v.indexOf(S.pos);
    $("#stepcard").innerHTML = cardHTML(st, k, v.length, hide);
    // every row keeps the height of its tallest version, so labels never move
    $("#stepcard").querySelectorAll(".sslot").forEach((el) => { const h = (S.slotH || {})[el.dataset.slot]; if (h) el.style.minHeight = h + "px"; });
    $("#stepcard").querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => {
      const g = b.dataset.g === "1";
      S.answered[S.pos] = g === st.cond.result ? "✓ You predicted it." : "✗ Not quite. Read the why.";
      draw();
    }));
    showLine();
    // picture
    if (T.draw) Window_render(st.viz, k > 0 ? T.steps[v[k - 1]].viz : null);
    else $("#viz").innerHTML = `<p class="muted">${T.kit ? `This input is too big to draw (size ${T.n}), so the lab shows the counts only. Try size ${S.prob.input.draw_max} or less to see the picture.` : `This input has ${T.n} items: too many to draw, so the lab shows the counts only. Try ${S.prob.input.draw_max} items or fewer to see the picture.`}</p>`;
    $("#cond").innerHTML = condHTML(st, hide);
    $("#vars").innerHTML = varsHTML(st, S.pos);
    $("#counters").innerHTML = countersHTML(st);
    drawHistory();
    drawControls();
  }
  // long code scrolls inside its box: bring the line that ran back into view (never the page)
  function showLine() {
    const box = $("#code"), l = box.querySelector(".ln.ran") || box.querySelector(".ln.nxt");
    if (!l || box.scrollHeight <= box.clientHeight + 4) return;
    const top = l.offsetTop, end = top + l.offsetHeight, foot = 40;
    if (top < box.scrollTop + 24 || end > box.scrollTop + box.clientHeight - foot) box.scrollTop = Math.max(0, top - box.clientHeight * 0.4);
  }
  // The NEXT row: its label already says "next", so drop a leading "Next:", and never repeat the title.
  const normT = (t) => String(t || "").toLowerCase().replace(/[`*.:!\s]+/g, " ").trim();
  function nextText(st, title) {
    const t0 = String(st.next || "").replace(/^\s*next(?:\s+(?:line|step))?\s*:\s*/i, "");
    let t = t0.replace(/^\s*next\s+(?=[\w ]{1,20}:)/i, "");
    // "Next number: x = 6" became "number: x = 6", which the code test below leaves small (review P7)
    if (t !== t0) t = t.charAt(0).toUpperCase() + t.slice(1);
    // start with a capital, unless the text starts with a variable or code (res[4], i, max_len)
    const w = (t.match(/^[A-Za-z_]\w*/) || [""])[0];
    // (a leading identifier followed by an operator, bracket, dot, comma or colon is code: `i = 0`, `lo += 1`, `res[4]`)
    if (w && /^[a-z]/.test(w) && !(st.vars && w in st.vars) && !/[_\d]/.test(w) && !new RegExp("\\b" + w + "\\(").test(S.trace.code) && !/^\s*([-+*\/%&|^<>=!]|:=|[[.(,:)])/.test(t.slice(w.length)))
      t = t.charAt(0).toUpperCase() + t.slice(1);
    if (normT(t) === normT(title) || normT(t) === normT(st.what)) t = "";
    return t;
  }
  // After the last step: what just happened (the answer, the work, one sentence).
  // The sentence about the cost is neutral (it never says *how* the code works); a scene can write
  // its own with DONE = {num: {"why": "..."}} ("" hides it), and hide the ✓ with {"check": False}.
  const BIGO = [[/^O\(1\)$/, "the work stays the same for any input size"], [/^O\(log ?n\)$/, "doubling the input adds only about one more step"],
    [/^O\(n\)$/, "the work grows in step with the input: double the input, double the work"], [/^O\(n log ?n\)$/, "double the input and the work a little more than doubles"],
    [/^O\(n(²|\^2|\*n|·n)\)$/, "double the input and the work goes up about 4×"], [/^O\(2\^n|^Θ\(φ|^O\(φ/, "every extra item roughly doubles the work"]];
  // a plain JSON value written the way Python prints it: [24, 12, 8, 6], 'abc', None, True
  function py(v) {
    if (v === null || v === undefined) return "None";
    if (v === true) return "True";
    if (v === false) return "False";
    if (Array.isArray(v)) return "[" + v.map(py).join(", ") + "]";
    if (typeof v === "string") {
      // control characters as Python shows them ('\x00\x00\x00\x04neet'), so none are invisible
      const body = v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r")
        .replace(/[\x00-\x1f\x7f]/g, (ch) => "\\x" + ch.charCodeAt(0).toString(16).padStart(2, "0"));
      return v.includes("'") && !v.includes('"') ? `"${body}"` : `'${body.replace(/'/g, "\\'")}'`;
    }
    if (typeof v === "object") return "{" + Object.entries(v).map(([k, x]) => py(k) + ": " + py(x)).join(", ") + "}";
    return String(v);
  }
  const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  function wrapUp(T) {
    const D = T.done || {}, R = T.roundtrip;
    const ok = T.correct === true || T.correct === false ? T.correct : JSON.stringify(T.result) === JSON.stringify(T.expected);
    const mark = D.check === false ? "" : R ? (ok ? ' <span class="okmark">✓ the same as the input</span>' : ' <span class="badmark">✗ not the same as the input</span>')
      : ok ? ' <span class="okmark">✓ correct</span>' : ' <span class="badmark">✗ not the right answer</span>';
    return R ? `<code>${esc(R.then)}</code> gave back <code>${esc(short(py(T.result), 56))}</code>${mark}.`
      : `The answer: <code>${esc(short(T.result_text || py(T.result), 56))}</code>${mark}.`;
  }
  // One sentence on how the work grows, the same on every step of a run.
  function costHTML(T) {
    const a = S.prob.approaches.find((x) => x.num === T.num) || {}, D = T.done || {};
    const t = (a.time || "").replace(/\s+(average|amortized|expected).*/, "");
    const why = "why" in D ? D.why : (BIGO.find(([re]) => re.test(t)) || [null, ""])[1];
    const cost = a.cx_split === false ? esc(cxText(a)) : `${esc(a.time)} time, ${esc(a.space)} space`;
    return `<p class="cost"><b>${cost}</b>${why ? `: ${inline(why)}.` : ""}</p>`.replace(/\.\.<\/p>/, ".</p>");
  }
  // Underline the first mention of a glossary word in the step text; hover/tap shows its meaning.
  function gloss(html, used) {
    const G = (S.trace && S.trace.glossary) || {};
    used = used || new Set();
    Object.keys(G).sort((a, b) => b.length - a.length).forEach((term) => {
      if (used.has(term.toLowerCase())) return;   // only the first use on the card is underlined
      if (/^`.+`$/.test(term)) {                    // "`need`": the variable, never the English word
        const c = `<code>${esc(term.slice(1, -1))}</code>`;
        if (html.includes(c)) { used.add(term.toLowerCase()); html = html.replace(c, `<abbr class="g" tabindex="0" data-tip="${esc(G[term])}">${c}</abbr>`); }
        return;
      }
      // review P10: an all-capitals term (AND, OR, XOR) matches only in capitals, so the English "and" / "or" is not underlined
      const re = new RegExp("(^|[^\\w>`])(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?![\\w<])", /^([A-Z]{2,5}|Counter|Timsort|OrderedDict)$/.test(term) ? "" : "i");
      if (/<code>/.test(html) && html.split(/<\/?code>/).filter((_, i) => i % 2 === 0).every((part) => !re.test(part))) return;
      let done = false;
      html = html.split(/(<code>.*?<\/code>|<[^>]+>)/).map((part) => {
        if (done || part.startsWith("<")) return part;
        return part.replace(re, (m, pre, word) => { done = true; used.add(term.toLowerCase()); return `${pre}<abbr class="g" tabindex="0" data-tip="${esc(G[term])}">${word}</abbr>`; });
      }).join("");
    });
    return html;
  }
  // Keep every panel the same size on every step, so clicking Next never moves anything.
  // Every distinct version of each panel (step card, each picture part, condition, variables,
  // counters) is built once in a hidden copy of that panel with the same width, all of them at
  // once, so the browser lays them out in one go (a 1,500-step run takes well under a second).
  // Each panel then reserves the height of its tallest version.
  const LOCKED = ["#stepcard", "#viz", "#cond", "#vars", "#counters"];
  function lockSizes() {
    const T = S.trace;
    if (!T || !T.steps || !T.steps.length) return;
    document.body.classList.add("measuring");
    LOCKED.forEach((q) => ($(q).style.minHeight = ""));
    S.slotH = {}; S.compH = null;
    $("#viz").innerHTML = "";
    if (S.codeCols !== codeCols()) renderCode();
    const W = {}, vz = $("#viz"), cs = getComputedStyle(vz);
    LOCKED.forEach((q) => (W[q] = $(q).getBoundingClientRect().width));
    // (the exact width: clientWidth rounds 617.5 up, and then two parts that "just fit" broke onto two lines)
    const edge = (k) => parseFloat(cs[k]) || 0;
    S.vizAvail = Math.floor(vz.getBoundingClientRect().width - edge("paddingLeft") - edge("paddingRight") - edge("borderLeftWidth") - edge("borderRightWidth"));
    // the hidden measuring area (inside the stage, so it inherits the same fonts)
    const host = document.createElement("div");
    host.className = "measure-host";
    host.setAttribute("aria-hidden", "true");
    $("#stage").appendChild(host);
    const box = (cls, q, html) => { const d = document.createElement("div"); d.className = cls; d.style.width = W[q] + "px"; if (html != null) d.innerHTML = html; host.appendChild(d); return d; };
    const uniq = (list) => [...new Set(list)];
    // 1. every version of each text panel (a step with an if/while also in its "guess first" form)
    const modes = { teach: [], line: [] };
    T.steps.forEach((s, i) => { if (s.beat) modes.teach.push(i); if (s.real || s.call) modes.line.push(i); });
    // the step card: each row (title, what, why, next) is measured on its own, and the card once per
    // kind of top line ("Big step 88 of 88"), since every row will be at its tallest anyway
    // (the rows only depend on the mode through "is this the last step", so the last step of each
    // mode is measured both ways)
    const keepMode = S.mode, slots = { title: [], what: [], why: [], next: [] }, kickers = new Set(), conds = [], vars = [], ctrs = [];
    const lasts = new Set([modes.teach[modes.teach.length - 1], modes.line[modes.line.length - 1]]);
    T.steps.forEach((st, i) => {
      const guess = S.predict && st.cond && st.cond.result !== null && !S.answered[i];
      const variants = [[0, 2, false]];
      if (lasts.has(i)) variants.push([1, 2, false]);
      if (guess) variants.push([0, 2, true]);
      variants.forEach(([k, n, h]) => { const P = cardParts(st, k, n, h); SLOTS.forEach((x) => slots[x].push(P[x])); });
      if (st.virtual || !i) ["teach", "line"].forEach((m) => { S.mode = m; kickers.add(kickerHTML(st, modes[m].length - 1, modes[m].length)); });
    });
    S.mode = keepMode;
    T.steps.forEach((st, i) => {
      conds.push(condHTML(st, false));
      if (S.predict && st.cond) conds.push(condHTML(st, true));
      vars.push(varsHTML(st, i));
      ctrs.push(countersHTML(st));
    });
    const slotBox = box("stepcard", "#stepcard", SLOTS.map((x) => uniq(slots[x]).join("")).join(""));
    const panelEls = [["#cond", "cond", conds], ["#vars", "vars", vars], ["#counters", "counters", ctrs]]
      .map(([q, cls, list]) => [q, uniq(list).map((h) => box(cls, q, h))]);
    // 2. every version of each picture part, each drawn once into one hidden picture panel
    const compEls = {}, besides = {}, sets = new Set();
    if (T.draw) {
      // (a tree says what changed since the step before, so it is drawn after each step that can
      // come before it: the previous step in either mode)
      const vbox = box("viz", "#viz"), seen = new Set();
      const one = (st, prevViz) => {
        const keys = [];
        (st.viz || []).forEach((c, j) => {
          const key = c.type + ":" + (c.id || j);
          const before = prevViz && c.type === "tree" ? prevViz.find((p, jj) => p.type === c.type && (p.id || jj) === (c.id || j)) || null : null;
          const sig = key + "\u0001" + JSON.stringify(c) + (before ? "\u0001" + JSON.stringify(before.nodes) : "");
          keys.push(key);
          if (seen.has(sig)) return;
          seen.add(sig);
          const holder = document.createElement("div");
          window.Viz.render([c], holder, before ? [before] : null, vizOpts());
          const el = holder.firstElementChild;
          if (!el) return;
          el.removeAttribute("data-key");
          if (c.beside) { el.style.flex = "0 0 auto"; el.style.width = "max-content"; (besides[key] = besides[key] || []).push(el); }
          vbox.appendChild(el);
          (compEls[key] = compEls[key] || []).push(el);
        });
        sets.add(keys.join("\u0002"));
      };
      T.steps.forEach((st) => one(st, null));
      [modes.teach, modes.line].forEach((v) => v.forEach((i, k) => { if (k) one(T.steps[i], T.steps[v[k - 1]].viz); }));
    }
    // parts that may share a line. Two neighbours do when both fit in half of it, or when their widths together fit;
    // else each has the whole line. S.bw = the width each one gets (px).
    const half = Math.floor((S.vizAvail - 40) / 2), nat = {};
    Object.entries(besides).forEach(([key, els]) => {
      nat[key] = Math.ceil(Math.max(...els.map((el) => {
        const small = el.querySelectorAll(".comp-label, .tchange, .arr-note, .ctleg, .ctnote");      // words wrap: they do not decide
        small.forEach((t) => (t.style.display = "none"));
        const w = el.getBoundingClientRect().width;
        small.forEach((t) => (t.style.display = ""));
        return w;
      })));
    });
    S.bw = {};
    const order = []; T.steps.forEach((st) => (st.viz || []).forEach((c, j) => { const key = c.type + ":" + (c.id || j); if (!order.includes(key)) order.push(key); }));
    for (let k = 0; k < order.length; k++) {
      const p = order[k], q = order[k + 1];
      if (nat[p] == null) continue;
      // (two drawings may shrink by up to 4 %, rather than miss one line by a few pixels)
      const give = [p, q].every((x) => x && /^(tree|graph|heap):/.test(x)) ? 0.04 * (nat[p] + nat[q]) : 0;
      if (q != null && nat[q] != null && half >= 160 && nat[p] + nat[q] + 40 <= S.vizAvail + give) {
        const both = nat[p] <= half && nat[q] <= half, free = S.vizAvail - 40 - nat[p] - nat[q];
        S.bw[p] = both ? half : Math.floor(nat[p] + free * nat[p] / (nat[p] + nat[q])); S.bw[q] = S.vizAvail - 40 - S.bw[p]; k++;
      } else S.bw[p] = nat[p] <= half && half >= 215 ? half : S.vizAvail;
    }
    Object.entries(besides).forEach(([key, els]) => els.forEach((el) => (el.style.width = S.bw[key] + "px")));
    // one layout for all of it: read every size
    const H = (el) => Math.ceil(el.getBoundingClientRect().height);
    const slotMax = {};
    slotBox.querySelectorAll(".sslot").forEach((x) => { slotMax[x.dataset.slot] = Math.max(slotMax[x.dataset.slot] || 0, H(x)); });
    const compMax = {}, compCls = {};
    Object.entries(compEls).forEach(([key, els]) => {
      compCls[key] = els[0].className;
      els.forEach((el) => {
        const r = el.getBoundingClientRect(), m = compMax[key] || [0, 0];
        compMax[key] = [Math.max(m[0], r.width), Math.max(m[1], Math.ceil(r.height))];   // (the exact width: a picture that scales would grow with a rounded one)
      });
    });
    const max = {};
    panelEls.forEach(([q, els]) => (max[q] = Math.max(0, ...els.map(H))));
    // 3. with the rows and picture parts at their biggest: the step card and picture panel heights
    const blank = (x) => `<div class="${x === "title" ? "title" : "row"} sslot" data-slot="${x}" style="min-height:${slotMax[x] || 0}px"></div>`;
    const cardEls = [...kickers].map((kick) => box("stepcard", "#stepcard", kick + blank("title") + '<div class="nowline">&nbsp;</div>' + blank("what") + blank("why") + blank("next")));
    const setEls = [...sets].map((ks) => {
      const d = box("viz", "#viz");
      ks.split("\u0002").filter(Boolean).forEach((key) => {
        const m = compMax[key];
        if (!m) return;
        const p = document.createElement("div");
        p.className = compCls[key];
        if (!p.classList.contains("beside")) p.style.minWidth = m[0] + "px"; else p.style.flex = `0 0 ${S.bw[key]}px`;
        p.style.minHeight = m[1] + "px"; p.style.padding = "0";
        d.appendChild(p);
      });
      return d;
    });
    max["#stepcard"] = Math.max(0, ...cardEls.map(H));
    max["#viz"] = T.draw ? Math.max(0, ...setEls.map(H)) : 0;
    host.remove();
    S.slotH = slotMax;
    S.compH = compMax;
    LOCKED.forEach((q) => ($(q).style.minHeight = max[q] ? max[q] + "px" : ""));
    $("#viz").innerHTML = ""; // fresh picture: no slide from the last measured step
    draw();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("measuring")));
  }
  let resizeT;
  window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (S.trace && !S.trace.refused) lockSizes(); }, 200); });

  function Window_render(list, prev) {
    window.Viz.render(list, $("#viz"), prev, vizOpts());
    $("#viz").querySelectorAll(":scope > [data-key]").forEach((el) => {
      const m = S.compH && S.compH[el.dataset.key];
      el.style.minWidth = m && !el.classList.contains("beside") ? m[0] + "px" : "";   // a beside part shares the line: its width is the line's job
      el.style.minHeight = m ? m[1] + "px" : "";
      if (el.classList.contains("beside")) el.style.flex = S.bw && S.bw[el.dataset.key] ? `0 0 ${S.bw[el.dataset.key]}px` : "";
    });
  }

  function prevVars(pos) {
    const st = S.trace.steps;
    for (let i = pos - 1; i >= 0; i--) if (st[i].real) return st[i].vars;
    return null;
  }

  function countersHTML(st) {
    const T = S.trace, defs = T.counters, c = st.counters;
    const work = defs.filter((d) => d.work).reduce((a, d) => a + (c[d.key] || 0), 0);
    const r = T.refs;
    const marks = Array.isArray(r) ? r : [["n", r.n], ["n log n", r.nlogn], ["n(n−1)/2", r.pairs], ["n²", r.n2]];
    const top = Math.max(...marks.map((m) => m[1]), work, 1);
    const pct = (x) => Math.min(100, (x / top) * 100);
    return `<h4>Work so far</h4>` +
      defs.map((d) => `<div class="ctr"><span>${inline(d.one && (c[d.key] || 0) === 1 ? d.one : d.label)}</span><b>${c[d.key] || 0}</b></div>`).join("") +
      `<div class="ctr" style="margin-top:4px"><span><b>total work</b></span><b>${work}</b></div>
       <div class="meter" aria-label="work compared with ${esc(marks.map((m) => m[0]).join(", "))}"><div class="fill" style="width:${pct(work)}%"></div>
       ${marks.filter((x, i, a) => x[1] > 0 && a.findIndex((y) => y[1] === x[1]) === i)
        .sort((p, q) => p[1] - q[1])   // left to right, so the two label rows alternate between neighbours
        .map(([l, x]) => `<div class="ref" style="left:${pct(x)}%"><span style="${pct(x) > 82 ? "transform:translateX(-100%)" : pct(x) < 8 ? "transform:none" : ""}">${esc(l)}=${x}</span></div>`).join("")}</div>` + costHTML(T);
  }

  function drawHistory() {
    if (S.trace.history === false) { $("#history").innerHTML = ""; return; }
    const st = S.trace.steps.filter((s) => s.real);
    const names = {};
    st.forEach((s) => Object.entries(s.vars).forEach(([k, v]) => { if (typeof v === "number") (names[k] = names[k] || new Set()).add(v); }));
    let keys = Object.keys(names).filter((k) => names[k].size > 1);
    const want = (S.trace.history_vars || []).filter((k) => keys.includes(k));
    if (want.length) keys = want;
    keys = keys.slice(0, 3);
    if (!keys.length || st.length < 2) { $("#history").innerHTML = ""; return; }
    const W = 600, H = 60;
    const all = st.flatMap((s) => keys.map((k) => s.vars[k]).filter((x) => typeof x === "number"));
    const lo = Math.min(...all), hi = Math.max(...all) || 1;
    const colors = ["var(--ptr)", "var(--loop)", "var(--mem)"];
    const curReal = st.indexOf(S.trace.steps[S.pos]);
    const xAt = (i) => (i / (st.length - 1)) * (W - 10) + 5, yAt = (v) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 14);
    const lines = keys.map((k, n) => {
      const pts = st.map((s, i) => (typeof s.vars[k] === "number" ? `${xAt(i)},${yAt(s.vars[k])}` : null)).filter(Boolean).join(" ");
      return `<polyline points="${pts}" fill="none" stroke="${colors[n]}" stroke-width="2" ${n ? 'stroke-dasharray="5 3"' : ""}/>`;
    }).join("");
    const curX = curReal >= 0 ? xAt(curReal) : null;
    $("#history").innerHTML = `<div class="hl"><b>History</b> (every Python line, left to right) ${keys.map((k, n) => `<span style="color:${colors[n]}">━ ${esc(k)}</span>`).join("")}</div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="How ${keys.join(", ")} changed over time">${lines}
      ${curX !== null ? `<line x1="${curX}" x2="${curX}" y1="0" y2="${H}" stroke="var(--no)" stroke-width="2"/>` : ""}</svg>`;
  }

  function drawControls() {
    const C = $("#controls");
    if (!C.dataset.built) {
      C.innerHTML = `<div class="ctitle" id="cTitle" aria-hidden="true"></div><div class="ctl-row">
        <button class="btn" id="cRestart" title="Restart (R)" aria-label="Restart">⏮</button>
        <button class="btn" id="cBack" title="Back (←)">◀ Back</button>
        <button class="btn next" id="cNext" title="Next (→)">Next ▶</button>
        <button class="btn" id="cPlay" title="Play / pause (Space)">▶ Play</button>
        <button class="btn" id="cEnd" title="Jump to the end (End)" aria-label="Jump to the end">⏭</button>
        <div class="timeline"><input type="range" id="cTime" min="0" value="0" aria-label="Timeline"></div>
        <span class="stepno" id="cNo"></span>
        <span class="seg" role="group" aria-label="Step size" title="Big steps: one step per idea, with explanations. Every line: one step per Python line, like a debugger. (L)"><button data-m="teach">Big steps</button><button data-m="line">Every line</button></span>
        <label class="small opt" title="How fast Play goes"><span class="sr">Play speed</span><select id="cSpeed">${[0.5, 1, 2, 4].map((x) => `<option ${x === 1 ? "selected" : ""} value="${x}">${x}×</option>`).join("")}</select></label>
        <label class="small opt" title="Before each step, guess what happens next"><input type="checkbox" id="cPredict"> Predict</label>
        <button class="btn opt" id="cFocus" title="Only the step-through, on the whole screen (F)"></button>
        <span class="keys" title="Keyboard: ← → step · Space play · L big steps / every line · R restart · F focus"><kbd>←</kbd><kbd>→</kbd> <kbd>Space</kbd> <kbd>L</kbd> <kbd>F</kbd></span>
      </div>`;
      C.dataset.built = "1";
      $("#cRestart").onclick = () => { stop(); jump(0); };
      $("#cBack").onclick = () => { stop(); go(-1); };
      $("#cNext").onclick = () => { stop(); go(1); };
      $("#cPlay").onclick = play;
      $("#cEnd").onclick = () => { stop(); jump(1e9); };
      $("#cFocus").onclick = () => setFocus(!document.body.classList.contains("focus"));
      $("#cTime").oninput = (e) => { const k = +e.target.value; stop(); jump(k); };   // read it first: stop() redraws the slider
      $("#cSpeed").onchange = (e) => { S.speed = +e.target.value; if (S.playing) { stop(); play(); } };
      $("#cPredict").onchange = (e) => { S.predict = e.target.checked; localStorage.setItem("lab-predict", S.predict ? "1" : "0"); draw(); };
      C.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
    }
    const v = visible(), k = v.indexOf(S.pos);
    const nxt = S.trace && v[k + 1] !== undefined ? S.trace.steps[v[k + 1]] : null;
    const atEnd = k >= v.length - 1;
    $("#cBack").disabled = k <= 0;
    $("#cNext").disabled = $("#cEnd").disabled = atEnd;
    $("#cFocus").innerHTML = document.body.classList.contains("focus") ? "✕ Exit focus" : '⛶<span class="ft"> Focus</span>';
    $("#cNext").textContent = atEnd ? "Done ✓" : "Next ▶";
    $("#cNext").title = atEnd ? "End of run" : "Next (→)" + (S.mode === "teach" && nxt && nxt.title ? ": " + nxt.title : "");
    $("#cPlay").textContent = S.playing ? "⏸ Pause" : "▶ Play";
    $("#cTime").max = Math.max(0, v.length - 1); $("#cTime").value = Math.max(0, k);
    const cur = S.trace && S.trace.steps && S.trace.steps[S.pos];      // phone: this step's title stays in sight while you look at the picture
    $("#cTitle").textContent = cur ? cur.title || cur.ltitle || (cur.real ? `Line ${cur.line} ran` : "") : "";
    $("#cNo").textContent = (k + 1) + " / " + v.length;
    $("#cNo").style.width = 2 * String(v.length).length + 3.5 + "ch";   // room for the longest one, so the slider keeps its size
    $("#cPredict").checked = S.predict;
    C.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === S.mode)));
  }

  // ---------- race + pattern + legend ----------
  async function renderRace() {
    const el = $("#race");
    el.hidden = true; return; // removed at Shashank's request (2026-12-08); kept for a possible replacement
    if (!unlocked()) { el.innerHTML = `<h2>Race: every approach, same inputs</h2><p class="muted">🔒 Opens with SHOW ME.</p>`; return; }
    el.innerHTML = `<h2>Race: every approach, same inputs</h2><p class="muted small">Total work each approach did (the same counter you see while stepping). Green = least work in that column. Click a cell to step through it.</p><p class="muted">Loading…</p>`;
    const custom = S.scen === "mine" && S.custom ? "?input=" + encodeURIComponent(S.custom) : "";
    let R;
    const key = S.prob.id + custom;
    S.raceCache = S.raceCache || {};
    try { R = S.raceCache[key] = S.raceCache[key] || await api(`/api/race/${S.prob.id}${custom}`); } catch (e) { el.querySelector("p:last-child").textContent = e.message; return; }
    const best = R.cols.map((_, c) => Math.min(...R.rows.map((r) => (r.cells[c].refused ? Infinity : r.cells[c].work))));
    const max = R.cols.map((_, c) => Math.max(1, ...R.rows.map((r) => (r.cells[c].refused ? 0 : r.cells[c].work))));
    el.innerHTML = `<h2>Race: every approach, same inputs</h2>
      <p class="muted small">Total work each approach did (the same counter you see while stepping). Green = least work in that column. Click a cell to step through it.</p>
      <div style="overflow-x:auto"><table class="race"><tr><th>Approach</th>${R.cols.map((c) => `<th>${esc(c.label)}<br><span class="muted small">n = ${c.n}</span></th>`).join("")}</tr>
      ${R.rows.map((r) => `<tr><td>${r.num}. ${r.star ? "⭐ " : ""}${esc(r.title)}</td>${r.cells.map((c, i) => c.refused ? `<td class="muted small">can't run<br>(range too big)</td>` :
        `<td class="cellw ${c.work === best[i] ? "best" : ""}" data-a="${r.num}" data-s="${R.cols[i].id}" title="${esc(Object.entries(c.detail).map(([k, v]) => k + " " + v).join(", "))}">
          <b class="mono">${c.work}</b> <span class="tf ${c.result ? "t" : "f"}">${c.result ? "True" : "False"}</span>${c.work === best[i] ? ' <span class="least">★ least</span>' : ""}<div class="wb" style="width:${(c.work / max[i]) * 100}%"></div></td>`).join("")}</tr>`).join("")}</table></div>`;
    el.querySelectorAll("td.cellw").forEach((td) => (td.onclick = () => { location.hash = `#/p/${S.prob.id}/a/${td.dataset.a}/s/${td.dataset.s}`; $("#stepper").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }));
  }

  function renderPattern() {
    const c = S.prob.pattern_card, open = unlocked();
    $("#pattern").hidden = !open;      // it gives the trick away (the gate above says so)
    $("#pattern").innerHTML = !open ? "" : `<h2>Pattern card</h2>
      <div class="pcard">${[["Pattern", c.pattern], ["How to recognise it", c.recognize], ["Key trick", c.trick], ["Complexity", c.complexity]].map(([k, v]) => `<div class="ptile"><div class="pk">${k}</div><div>${inline(v)}</div></div>`).join("")}</div>`;
  }

  function legend() {
    const dot = (c, t) => `<span><i class="role-dot" style="background:var(--${c})"></i>${t}</span>`;
    $("#legend").innerHTML = `<b>Colours mean the same everywhere:</b>${dot("input", "the input")}${dot("ptr", "where we are now (▲ pointers)")}${dot("mem", "working memory")}${dot("loop", "loops, and cells being read")}${dot("yes", "good: a match, or an answer")}${dot("no", "a problem, or rejected")}<span><i class="sw sw-stripe" style="--c:var(--skip)"></i>skipped or thrown away</span>`;
  }

  // ---------- word meanings (dotted underline): hover, keyboard focus or tap ----------
  (function () {
    const tip = document.createElement("div");
    tip.id = "tip"; tip.className = "tip"; tip.hidden = true; tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
    let on = null;
    const show = (el) => {
      on = el; tip.textContent = el.dataset.tip; tip.hidden = false;
      const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), W = document.documentElement.clientWidth;
      tip.style.left = Math.max(8, Math.min(W - t.width - 8, r.left)) + "px";
      tip.style.top = (r.bottom + 6 + t.height > innerHeight ? r.top - t.height - 6 : r.bottom + 6) + "px";
    };
    const hide = () => { on = null; tip.hidden = true; };
    const of = (e) => e.target.closest && e.target.closest("[data-tip]");
    document.addEventListener("pointerover", (e) => { const a = of(e); if (a && e.pointerType !== "touch") show(a); });
    document.addEventListener("pointerout", (e) => { if (of(e) && e.pointerType !== "touch") hide(); });
    document.addEventListener("focusin", (e) => { const a = of(e); if (a) show(a); });
    document.addEventListener("focusout", hide);
    document.addEventListener("click", (e) => { const a = of(e); if (a) show(a); else if (on) hide(); });
    document.addEventListener("keydown", hide);
    window.addEventListener("scroll", hide, { passive: true });
  })();

  boot().catch((e) => { document.body.insertAdjacentHTML("afterbegin", `<p class="refused">The lab couldn't start: ${esc(e.message)}</p>`); });
})();
