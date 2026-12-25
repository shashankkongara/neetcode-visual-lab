/* Picture building blocks. Each takes a component description (made in Python from the
   real recording) and draws it. Elements are reused between steps so pointers glide. */
(function () {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const val = (v) => {
    if (v && typeof v === "object" && "t" in v) {
      if (v.t === "set") return v.v.length ? "{" + v.v.map(val).join(", ") + "}" : "set()";
      if (v.t === "list" && v.n > v.v.length) return "[" + v.v.slice(0, 6).map(val).join(", ") + ", … " + v.n.toLocaleString("en-US") + " items" + (v.sp ? ", mostly " + val(v.d) : "") + "]";
      if (v.t === "list" || v.t === "bytearray") return "[" + v.v.map(val).join(", ") + "]";
      if (v.t === "tuple") return "(" + v.v.map(val).join(", ") + (v.v.length === 1 ? "," : "") + ")";
      if (v.t === "dict" || v.t === "Counter") return (v.t === "Counter" ? "Counter(" : "") + "{" + v.v.map(([k, x]) => val(k) + ": " + val(x)).join(", ") + "}" + (v.t === "Counter" ? ")" : "");
      if (v.t === "range") return "range(" + v.v[0] + ", " + v.v[1] + ")";
      if (v.t === "obj") return v.lbl !== undefined ? "node " + val(v.lbl) : v.cls + " object";
      if (v.t === "deque") return "deque([" + v.v.map(val).join(", ") + "])";
      if (v.t === "float") return v.v === "inf" ? "∞" : v.v === "-inf" ? "-∞" : v.v;
      if (v.t === "defaultdict" || v.t === "OrderedDict") return "{" + v.v.map(([k, x]) => val(k) + ": " + val(x)).join(", ") + "}";
      return String(v.v);
    }
    if (v === true) return "True"; if (v === false) return "False"; if (v === null) return "None";
    if (typeof v === "string") return "'" + v + "'";
    return String(v);
  };
  // ---------- a part's title and its colour key ----------
  // Scenes write the key inside the title: "nums (green = already matched, purple ring = the letter in hand)".
  // splitKey() takes it apart, so the page can show the real colour next to its meaning:
  // {title: "nums", keys: [["green", "already matched"], ["purple ring", "the letter in hand"]], rest: ""}.
  // A title without such a key comes back as it is.
  const KEY_COLOR = { purple: "ptr", violet: "ptr", teal: "mem", green: "yes", blue: "input", red: "no", orange: "loop", amber: "loop",
    pink: "path", yellow: "gold", gold: "gold", grey: "skip", gray: "skip" };
  const KEY_STYLE = "solid|dashed|dotted|dashes|striped|stripes|hatched|shaded|faded|dimmed|dim|outlined|outline|ringed|rings|ring|filled|bold|light|dark|plain";
  const KEY_NOUN = "blocks?|bars?|cells?|box|boxes|numbers?|letters?|dots?|dot|edges?|lines?|band|window|nodes?|circles?|squares?|arrows?|border|tick";
  const KEY_RE = new RegExp("(^|[(,;:·.]\\s*|\\s{2,}|\\band )((?:the |a )?(?:(?:" + Object.keys(KEY_COLOR).join("|") + "|" + KEY_STYLE +
    ")(?:[ -]|(?=\\s*=)))+(?:(?:" + KEY_NOUN + ")\\s*)?(?:• ?)?)\\s*=\\s*", "gi");
  function splitKey(text) {
    text = String(text == null ? "" : text);
    const hits = [...text.matchAll(KEY_RE)];
    if (!hits.length) return { title: text, keys: [], rest: "" };
    const at = (m) => m.index + m[1].length;
    let title = text.slice(0, at(hits[0])).replace(/[\s(,;:·.]+$/, "").trim();
    // a bracket that was cut off with the key is closed again; one that the text itself never closes ("how many ( are open") stays
    const count = (t, ch) => t.split(ch).length - 1, after = text.slice(title.length);
    title += ")".repeat(Math.max(0, Math.min(count(title, "(") - count(title, ")"), count(after, ")") - count(after, "("))));
    const keys = []; let rest = "";
    hits.forEach((m, i) => {
      let part = text.slice(m.index + m[0].length, i + 1 < hits.length ? hits[i + 1].index : text.length), tail = "", depth = 0;
      // the meaning stops at the bracket that closes the key, or at the end of its sentence
      for (let k = 0; k < part.length; k++) {
        const ch = part[k];
        if (ch === "(" || ch === "[") depth++;
        else if (ch === "]") depth--;
        else if (ch === ")" && depth) depth--;
        else if (ch === ")" || (!depth && (ch === "·" || (ch === ";" && part[k + 1] === " ") || (ch === "." && /^\.(\s+\S|$)/.test(part.slice(k)))))) {
          tail = part.slice(k + 1); part = part.slice(0, k); break;
        }
      }
      keys.push([m[2].trim(), part.replace(/[\s,;·.]+$/, "").trim()]);
      tail = tail.replace(/^[\s,;:·.)]+|[\s(,;:·]+$/g, "");
      if (!tail.includes("(")) tail = tail.replace(/\)+$/, "");
      if (tail) rest += (rest ? " " : "") + tail;
    });
    return keys.some((k) => !k[1]) ? { title: text, keys: [], rest: "" } : { title, keys, rest };
  }
  function swatch(name, meaning) {
    const w = name.toLowerCase(), col = (w.match(/[a-z]+/g) || []).map((x) => KEY_COLOR[x]).find(Boolean);
    const c = col === "input" && /water/i.test(meaning) ? "water"
      : col || (/shaded|solid|filled|ring|outlin/.test(w) ? "ptr" : /dash|dotted/.test(w) ? "loop" : "skip");
    const kind = /shaded/.test(w) && !/ring|dash/.test(w) ? "shade" : /strip|hatch/.test(w) ? "stripe" : /dash|dotted/.test(w) ? "dash" : /ring|outlin|border|circle/.test(w) ? "ring" : /fad|dim/.test(w) ? "fade" : /plain/.test(w) ? "plain" : "fill";
    return `<i class="sw sw-${kind}" style="--c:var(--${c});--cb:var(--${c}-bg, color-mix(in srgb, var(--${c}) 22%, var(--surface)))" role="img" aria-label="${esc(name)}"></i>`;
  }
  const code = (t) => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>");
  // `tag` is a small word after the title ("input"): what kind of data this part shows
  const label = (text, role, tag) => {
    const K = splitKey(text);
    return `<div class="comp-label"><div class="ct">${role ? `<span class="role-dot" style="background:var(--${role})"></span>` : ""}<span>${code(K.title)}</span>${tag ? `<span class="ctag">${esc(tag)}</span>` : ""}</div>` +
      (K.rest ? `<div class="crest">${code(K.rest)}</div>` : "") +
      (K.keys.length ? `<div class="ckey">${K.keys.map(([n, m]) => `<span title="${esc(n)}">${swatch(n, m)}<span>${code(m)}</span></span>`).join("")}</div>` : "") + `</div>`;
  };

  // an array's colour tag: "input" (the problem's input, label says so), "mem" (working memory),
  // "out" (the answer being built), or "" (plain)
  const TAG_ROLE = { input: "input", mem: "mem", out: "yes" };
  function array(c, el, prev, opts) {
    const tag = c.tag == null ? "input" : c.tag;
    el.className = "arr" + (c.faded ? " faded" : "") + (tag && tag !== "input" ? " tag-" + tag : "") + (c.noix ? " noix" : "");
    // (old scenes send no tag: their arrays are always the input)
    const isInput = c.text || c.tag != null ? tag === "input" : true, head = () => label(c.label, TAG_ROLE[tag], isInput ? "input" : "");
    if (c.text) {
      // cells never shrink (so ▲ pointers stay exactly under their cell); when the row would be wider
      // than the picture, the cells get narrower instead
      // (a tight row keeps the cells' full height, so the picture doesn't change height when the
      // array grows past what fits; past 16 px a cell the row scrolls sideways, pointers with it)
      const n = c.values.length, avail = opts && opts.avail;
      let w = Math.max(40, Math.min(150, (c.chars || 1) * 9.5 + 16)), gap = 6, tight = false;
      const h = Math.min(w, 44);      // a long value makes a wide cell, not a tall one
      if (avail && n && n * (w + gap) - gap > avail) { gap = 3; w = Math.max(16, Math.ceil((c.chars || 1) * 0.62 * 9 + 4), c.ixs && c.ixs.length ? Math.ceil(String(Math.max(...c.ixs)).length * 6.3 + 4) : 0, Math.floor((avail + gap) / n) - gap); tight = true; }   // review P7: never narrower than its text at the smallest size (#66 "u1:100" showed "u1:10")
      el.style.setProperty("--cell", w + "px"); el.style.setProperty("--pitch", (w + gap) + "px"); el.style.setProperty("--cell-h", h + "px");
      // a narrower cell gets smaller text, so its value still fits inside it
      el.style.setProperty("--cell-fs", tight ? Math.max(9, Math.min(13, Math.floor((w - 4) / ((c.chars || 1) * 0.62)))) + "px" : "");
      el.classList.toggle("tight", tight);
    }
    if (!c.values.length) {
      el.innerHTML = head() + `<div class="cells"><span class="muted small">${esc(c.note || "empty list")}</span></div>`;
      el.dataset.built = ""; el.style.paddingBottom = c.noptr ? "0px" : (c.prow || 2) * 28 + "px"; return;
    }
    if (!el.dataset.built || el.dataset.n !== String(c.values.length) || el.dataset.ix !== String(c.ixs || "")) {
      el.dataset.ix = String(c.ixs || "");
      el.innerHTML = head() +
        `<div class="cells">${c.values.map((v, i) => `<div class="cell${c.gaps && c.gaps.includes(i) ? " gapl" : ""}" data-i="${i}"><span class="ix">${c.ixs ? c.ixs[i] : i}</span><span class="cv"></span></div>`).join("")}</div>` +
        `<div class="ptrs"></div><div class="arr-note"></div>`;
      el.dataset.built = "1"; el.dataset.n = String(c.values.length);
    } else {
      el.querySelector(".comp-label").outerHTML = head();
    }
    el.querySelectorAll(".cell").forEach((cell, i) => {
      cell.querySelector(".cv").textContent = c.text ? c.values[i] : val(c.values[i]);
      cell.className = "cell " + (c.cells[String(i)] || "") + (c.gaps && c.gaps.includes(i) ? " gapl" : "");
      cell.title = c.cells[String(i)] === "skipped" ? "skipped: never needed" : "";
    });
    const layer = el.querySelector(".ptrs");
    const seen = new Set();
    let row = {};
    c.pointers.forEach((p) => {
      seen.add(p.name);
      let d = layer.querySelector(`[data-name="${CSS.escape(p.name)}"]`);
      if (!d) { d = document.createElement("div"); d.dataset.name = p.name; d.textContent = p.name; layer.appendChild(d); }
      const r = row[p.idx] = (row[p.idx] || 0) + 1;
      d.className = "ptr " + (p.role || "p1") + (r > 1 ? " row1" : "");
      d.style.setProperty("--idx", p.idx);
      d.style.top = (r - 1) * 28 + "px";
    });
    layer.querySelectorAll(".ptr").forEach((d) => { if (!seen.has(d.dataset.name)) d.remove(); });
    const rows = c.noptr ? 0 : Math.max(c.prow || 2, ...Object.values(row));   // (an array that never has pointers keeps no room for them)
    // review P7: labels on NEIGHBOUR cells can be wider than a cell ("store" next to "i" on a phone): a label that
    // would touch the one before it in its row moves to a lower row that is free there (rows already reserved)
    if (rows > 1 && c.pointers.length > 1) {
      const cs = getComputedStyle(el), pitch = parseFloat(cs.getPropertyValue("--pitch")) || 0, cellW = parseFloat(cs.getPropertyValue("--cell")) || pitch;
      if (pitch > 0) {
        const charW = 0.62 * (parseFloat(getComputedStyle(layer).fontSize) || 16) * 0.82;
        const right = new Array(rows).fill(-1e9), taken = {};
        c.pointers.map((p, k) => ({ p, k })).sort((a, b) => a.p.idx - b.p.idx || a.k - b.k).forEach(({ p }) => {
          const d = layer.querySelector(`[data-name="${CSS.escape(p.name)}"]`); if (!d) return;
          const half = Math.max(cellW, p.name.length * charW) / 2, mid = p.idx * pitch + cellW / 2;
          let r = 0;
          while (r < rows && ((taken[p.idx] || []).includes(r) || right[r] > mid - half - 3)) r++;
          if (r >= rows) { r = 0; while (r < rows - 1 && (taken[p.idx] || []).includes(r)) r++; }
          (taken[p.idx] = taken[p.idx] || []).push(r);
          right[r] = Math.max(right[r], mid + half);
          d.className = d.className.replace(/\s*row1\b/, "");
          d.style.top = r * 28 + "px";
        });
      }
    }
    // a word wider than its cell must not stick out past the end of a row that fills the whole width (a phone)
    if (opts && opts.avail && c.pointers.length) {
      const cs = getComputedStyle(el), pitch = parseFloat(cs.getPropertyValue("--pitch")) || 0, cellW = parseFloat(cs.getPropertyValue("--cell")) || pitch;
      const charW = 0.62 * (parseFloat(getComputedStyle(layer).fontSize) || 16) * 0.82, end = Math.max(opts.avail, c.values.length * pitch - (pitch - cellW));
      c.pointers.forEach((p) => {
        const d = layer.querySelector(`[data-name="${CSS.escape(p.name)}"]`); if (!d) return;
        const w = p.name.length * charW, mid = p.idx * pitch + cellW / 2, over = Math.ceil(mid + Math.max(w, cellW) / 2 - end);
        d.style.marginLeft = w <= cellW ? "" : (over > 0 ? -over : 0) - (w - cellW) / 2 + "px";      // (text wider than its box starts at the box's left edge: centre it)
      });
    }
    // room for every pointer on one cell, always, so nothing jumps; the note comes under the pointers
    layer.style.height = (rows * 28) + "px";
    el.style.paddingBottom = "0px";
    el.querySelector(".arr-note").textContent = c.note || "";
    // read arrows over the cells (the band above them is always reserved when the part has `reads`)
    el.classList.toggle("wr", !!c.arrowsOn);
    if (el._ro) { el._ro.disconnect(); el._ro = null; }
    const cellsEl = el.querySelector(".cells");
    if (c.arrowsOn && cellsEl) {
      const draw = () => {
        const cs = cellsEl.querySelectorAll(".cell"), pts = [];
        (c.arrows || []).forEach(([a, b]) => {
          const A = cs[a], B = cs[b]; if (!A || !B) return;
          const x1 = A.offsetLeft + A.offsetWidth / 2, x2 = B.offsetLeft + B.offsetWidth / 2, y = -20;
          const bend = Math.min(30, 12 + Math.abs(x2 - x1) * 0.16);
          pts.push([x1, y, x2, y, bend * 2]);
        });
        drawArrows(cellsEl, pts, "arrarr");
      };
      draw();
      if (window.ResizeObserver) { el._ro = new ResizeObserver(draw); el._ro.observe(el); }
    } else if (cellsEl) drawArrows(cellsEl, [], "arrarr");
  }

  function ranges(c, el) {
    el.className = "ranges";
    el.innerHTML = label("Loop ranges", "loop") + c.items.map((r) => {
      const vals = [];
      for (let v = r.lo; v < r.hi; v++) vals.push(v);
      const ticks = vals.length ? vals.map((v) => {
        let cls = "tk";
        if (r.cur === v) cls += " cur"; else if (r.cur !== null && r.cur !== undefined && v < r.cur) cls += " used"; else if (r.ended) cls += " used";
        return `<span class="${cls}">${v}</span>`;
      }).join("") : `<span class="tk empty">empty</span>`;
      return `<div class="rg"><div class="nm"><b>${esc(r.name)}</b> in range(${r.lo}, ${r.hi})</div>
        <div class="ticksrow">${ticks}<span class="tk stop ${r.ended ? "hit" : ""}" title="range stops before this">${r.hi} ✕</span>
        ${r.ended ? `<span class="muted small">ran out</span>` : ""}</div></div>`;
    }).join("");
  }

  function grid(c, el) {
    el.className = "gridwrap";
    const n = c.n, cur = c.current;
    if (!n) { el.innerHTML = label(c.label, "loop") + `<p class="muted small">One item: there are no pairs at all.</p>`; return; }
    let h = label(c.label, "loop") + `<table class="grid" role="grid"><tr><th></th>`;
    for (let j = 0; j < n; j++) h += `<th class="${cur && cur[1] === j ? "cur" : ""}">j=${j}<br><span class="muted">${esc(val(c.values[j]))}</span></th>`;
    h += "</tr>";
    for (let i = 0; i < n; i++) {
      h += `<tr><th class="${cur && cur[0] === i ? "cur" : ""}">i=${i} <span class="muted">${esc(val(c.values[i]))}</span></th>`;
      for (let j = 0; j < n; j++) {
        const s = c.cells[i + "," + j];
        const isCur = cur && cur[0] === i && cur[1] === j;
        const sym = s === "match" ? "=" : s === "nomatch" ? "≠" : s === "skipped" ? "–" : s === "off" ? "·" : "";
        h += `<td class="gcell ${s} ${isCur ? "current" : ""}" title="pair (${i}, ${j}): ${s}">${sym}</td>`;
      }
      h += "</tr>";
    }
    h += `</table><div class="glegend">
      <span><i class="gcell todo"></i>not checked yet</span><span><i class="gcell nomatch"></i>≠ different</span>
      <span><i class="gcell match"></i>= duplicate</span><span><i class="gcell skipped"></i>skipped (never needed)</span>
      <span><i class="gcell off" style="border:1px dashed var(--line)"></i>same item or already-checked pair</span></div>`;
    el.innerHTML = h;
  }

  function buckets(c, el) {
    el.className = "bucketwrap";
    const by = {};
    c.items.forEach((it) => (by[it.b] = by[it.b] || []).push(it));
    let h = label(c.label, "mem") + `<div class="buckets">`;
    for (let b = 0; b < c.count; b++) {
      let cls = "bk";
      if (c.probe) cls += c.probe.b === b ? (c.probe.result ? " probe-yes" : " probe-no") : " dim";
      h += `<div class="${cls}"><span class="bn">bucket ${b}</span>${(by[b] || []).map((it) => `<span class="item ${it.state === "dup" ? "dup" : ""}">${esc(val(it.v))}</span>`).join("")}</div>`;
    }
    h += `</div>`;
    if (!c.probe) {
      h += `<div class="probe muted">No lookup on this step.</div>`;
    } else {
      h += `<div class="probe">look up <b>${esc(val(c.probe.v))}</b> → bucket ${c.probe.b} → ${c.probe.result ? '<span class="verdict true">✓ found</span>' : '<span class="verdict false">✗ not there</span>'}
        <span class="muted small">(only this bucket is checked, not the whole set)</span></div>`;
    }
    h += `<div class="muted small" style="margin-top:4px">${esc(c.hint || "")}</div>`;
    el.innerHTML = h;
  }

  function table(c, el) {
    el.className = "table";
    const max = Math.max(1, ...c.rows.map((r) => r.v));
    el.innerHTML = label(c.label, "mem") + (c.rows.length ? c.rows.map((r) =>
      `<div class="trow ${r.state || ""}"><span>${esc(val(r.k))}</span><div><div class="bar" style="width:${(r.v / max) * 100}%"></div></div><b>${r.v}</b></div>`).join("")
      : `<p class="muted small">empty</p>`);
  }

  function slots(c, el) {
    el.className = "slotwrap";
    if (!c.draw) { el.innerHTML = label(c.label, "mem") + `<p class="muted small">${c.flags.length} flags: too many to draw.</p>`; return; }
    el.innerHTML = label(c.label, "mem") + `<div class="slots">${c.flags.map((f, i) =>
      `<div class="slot ${f ? "on" : ""} ${c.hl === i ? "hl " + (c.hstate || "") : ""}" title="flag ${i} = value ${c.lo + i}"><span class="sv">${c.lo + i}</span><span class="sf">${f}</span></div>`).join("")}</div>
      <div class="muted small" style="margin-top:4px">top = the value it stands for · bottom = flag (1 = seen)</div>`;
  }

  function merge(c, el) {
    el.className = "merge";
    const run = (arr, ptr, tag) => `<div class="runrow"><span class="tag">${tag}</span>${arr.map((v, i) =>
      `<span class="mc ${i < ptr ? "used" : ""} ${i === ptr && c.takeLeft !== null ? "front" : ""} ${i === ptr && ((tag === "left run" && c.takeLeft) || (tag === "right run" && c.takeLeft === false)) ? "win" : ""}">${esc(val(v))}</span>`).join("")}</div>`;
    el.innerHTML = label("One tiny merge: two sorted runs become one", "loop") + run(c.left, c.a, "left run") + run(c.right, c.b, "right run") +
      `<div class="runrow"><span class="tag">output</span>${c.out.map((v) => `<span class="mc out">${esc(val(v))}</span>`).join("") || '<span class="muted small">empty so far</span>'}</div>`;
  }

  function rounds(c, el) {
    el.className = "rounds";
    el.innerHTML = label(c.label, "loop") + c.rows.map((r, k) =>
      `<div class="rrow ${k === c.current ? "cur" : ""} ${k > c.current ? "future" : ""}"><span class="rl">${k === 0 ? "start: single items" : "round " + k + " · " + r.cmps + (r.cmps === 1 ? " comparison" : " comparisons")}</span>
      <div class="runs">${r.runs.map((run) => `<span class="run">${run.map((v) => `<span>${esc(val(v))}</span>`).join("")}</span>`).join("")}</div></div>`).join("");
  }

  function compare(c, el) {
    el.className = "cmpviz";
    el.innerHTML = c.items.map((it) => `<div class="box"><span class="muted small">${esc(it.label)}</span><b>${it.value}</b></div>`).join(`<b>${esc(c.op)}</b>`) +
      `<span class="verdict ${c.result ? "true" : "false"}">${c.result ? "✓ True" : "✗ False"}</span>`;
  }


  // ---------- kit components ----------
  const tx = (s) => esc(s == null ? "" : String(s));

  function vals(c, el) {
    el.className = "valsc";
    el.innerHTML = (c.label ? label(c.label, "mem") : "") + `<div class="vrow">${c.items.map((it) =>
      `<div class="vbox ${it.changed ? "changed" : ""}"><span class="vn">${tx(it.name)}</span><b>${tx(it.text)}</b></div>`).join("")}</div>`;
  }

  function kv(c, el) {
    el.className = "kv";
    let h = label(c.label, "mem");
    if (!c.rows.length) h += `<div class="muted small kvempty">${tx(c.empty || "empty")}</div>`;
    else if (c.kind === "set") h += `<div class="chips">${c.rows.map((r) => `<span class="kchip ${r.state || ""}">${tx(r.k)}</span>`).join("")}</div>`;
    else h += `<table class="kvt${c.wrap === "value" ? " wrapv" : c.wrap ? " wrap" : ""}"><tr><th>${tx((c.head || ["key"])[0])}</th><th>${tx((c.head || ["", "value"])[1])}</th></tr>${c.rows.map((r) =>
      `<tr class="${r.state || ""}"><td>${tx(r.k)}</td><td>${tx(r.v)}</td></tr>`).join("")}</table>`;
    el.innerHTML = h;
  }

  function stack(c, el) {
    el.className = "stackc";
    const items = c.items || [];
    el.innerHTML = label(c.label, "mem") + (c.missing ? `<div class="muted small">${tx(c.missing)}</div>` :
      `<div class="stk">${items.length ? items.slice().reverse().map((x, i) =>
        `<div class="sitem2 ${i === 0 ? "top" : ""} ${i === 0 && c.change === "push" ? "new" : ""}"><span>${tx(x)}</span>${i === 0 ? '<em>← top</em>' : ""}</div>`).join("")
        : '<div class="muted small sempty">empty</div>'}<div class="sbase"></div></div>`) +
      `<div class="gone small">${c.gone != null ? "just popped: <code>" + tx(c.gone) + "</code>" : "&nbsp;"}</div>`;
  }

  function queue(c, el) {
    el.className = "queuec";
    const items = c.items || [];
    el.innerHTML = label(c.label, "mem") + (c.missing ? `<div class="muted small">${tx(c.missing)}</div>` :
      `<div class="qrow"><span class="qend">front</span>${items.length ? items.map((x, i) => `<span class="qitem ${i === items.length - 1 && c.change === "push" ? "new" : ""}">${tx(x)}</span>`).join("") : '<span class="muted small">empty</span>'}<span class="qend">back</span></div>`) +
      `<div class="gone small">${c.gone != null ? "just taken from the " + (c.change === "popback" ? "back" : "front") + ": <code>" + tx(c.gone) + "</code>" : "&nbsp;"}</div>`;
  }

  // `squeeze` (linked lists): a picture that is only a little too wide for its column may shrink to 66% instead
  // of 72%, so it fits without a sideways scroll (min-width = clamp(66% W, column width, 72% W)).
  // With room to spare a picture is drawn up to 1.3 times bigger (avail = the width the picture panel has).
  const grow = (W, avail) => (avail > W ? Math.min(1.3, avail / W) : 1);
  function svgWrap(W, H, inner, cls, squeeze, avail) {
    const k = grow(W, avail);
    // squeeze "fit" (review P8): never wider than the column (a 4-5 level heap ran past a phone's column and lost its right half)
    const mw = squeeze === "fit" ? `min(${Math.round(W * 0.72)}px, 100%)` : squeeze ? `clamp(${Math.round(W * 0.66)}px, 100%, ${Math.round(W * 0.72)}px)` : `${Math.round(W * 0.72)}px`;
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" width="${Math.round(W * k)}" height="${Math.round(H * k)}" style="max-width:100%;min-width:${mw};height:auto" role="img">${inner}</svg>`;
  }
  const arrowDefs = (id) => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ahead"/></marker></defs>`;

  function heap(c, el, prev, opts) {
    el.className = "heapc";
    const items = c.items || [];
    const sw = new Set(c.swap || []);
    const longest = items.reduce((m, x) => Math.max(m, String(x == null ? "" : x).length), 0);
    const wide = longest > 5 && longest <= 11, below = longest > 11;    // a short tuple sits in a wider box; longer text is written under a small circle
    const RY = below ? 66 : 54, PW = longest * 6.6 + 14;
    const n = Math.max(items.length, 1), depth = Math.max(1, Math.ceil(Math.log2(n + 1)));
    const W = Math.max(200, Math.pow(2, depth - 1) * (below ? 84 : wide ? PW + 8 : 56)), H = depth * RY + 10;
    let g = "", t = "";
    items.forEach((x, i) => {
      const d = Math.floor(Math.log2(i + 1)), k = i + 1 - Math.pow(2, d), slots = Math.pow(2, d);
      const cx = (k + 0.5) * W / slots, cy = 26 + d * RY;
      if (i > 0) { const p = Math.floor((i - 1) / 2), pd = Math.floor(Math.log2(p + 1)), pk = p + 1 - Math.pow(2, pd);
        g = `<line class="tedge" x1="${(pk + 0.5) * W / Math.pow(2, pd)}" y1="${26 + pd * RY}" x2="${cx}" y2="${cy}"/>` + g; }
      const s = String(x == null ? "" : x);
      const fs = below || wide ? 11 : s.length > 4 ? 10 : s.length > 2 ? 12 : 14;
      g += `<g class="tnode ${i === 0 ? "cur" : ""}${sw.has(i) ? " swap" : ""}">${wide ? `<rect x="${cx - PW / 2}" y="${cy - 15}" width="${PW}" height="30" rx="15"/>` : `<circle cx="${cx}" cy="${cy}" r="${below ? 14 : 19}"/>`}` +
        `<text x="${cx}" y="${cy + 4}" style="font-size:${below ? 10 : fs}px">${below ? i : tx(s)}</text></g>`;
      if (below) t += `<text class="tsub${sw.has(i) ? " swap" : ""}" x="${cx}" y="${cy + 28}" text-anchor="middle" style="font-size:11px;fill:currentColor">${tx(s)}</text>`;
    });
    el.innerHTML = label(c.label, "mem") + (items.length ? svgWrap(W, H, g + t, "tsvg", "fit", (opts || {}).avail) : `<div class="muted small">${tx(c.missing || "empty heap")}</div>`) +
      `<div class="qrow">${items.map((x, i) => `<span class="qitem${sw.has(i) ? " swap" : ""}" title="index ${i}">${tx(x)}</span>`).join("")}</div>`;
  }

  function scatter(c, el, _prev, opts) {
    el.className = "scatterc";   // review P7: anchors are inline styles, the CSS `.tsvg text { text-anchor: middle }` beats the attribute
    let [x0, x1, y0, y1] = c.range; const L = 34, B = 24, T = 10, Rt = 12;
    const W = Math.max(290, Math.min(520, (opts && opts.avail) || 520)), H = Math.round(B + T + (W - L - Rt) * 266 / 474);   // drawn at the width that is there (words keep their size)
    if (c.equal) {                    // one scale for both ways: widen the shorter range round its middle
      const ux = (x1 - x0) / (W - L - Rt), uy = (y1 - y0) / (H - B - T), u = Math.max(ux, uy) || 1;
      const gx = (u * (W - L - Rt) - (x1 - x0)) / 2, gy = (u * (H - B - T) - (y1 - y0)) / 2;
      x0 -= gx; x1 += gx; y0 -= gy; y1 += gy;
    }
    const sx = (x) => L + (x - x0) / ((x1 - x0) || 1) * (W - L - Rt), sy = (y) => H - B - (y - y0) / ((y1 - y0) || 1) * (H - B - T);
    const nice = (a, b) => { const span = Math.max(b - a, 1e-9), raw = span / 6, p = Math.pow(10, Math.floor(Math.log10(raw)));
      const step = [1, 2, 5, 10].map((m) => m * p).find((t) => t >= raw) || p * 10; const out = [];
      for (let t = Math.ceil(a / step) * step; t <= b + 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6); return out; };
    let g = "";
    nice(x0, x1).forEach((t) => { g += `<line class="sgrid" x1="${sx(t)}" y1="${T}" x2="${sx(t)}" y2="${H - B}"/><text class="stick" x="${sx(t)}" y="${H - B + 14}" text-anchor="middle">${t}</text>`; });
    nice(y0, y1).forEach((t) => { g += `<line class="sgrid" x1="${L}" y1="${sy(t)}" x2="${W - Rt}" y2="${sy(t)}"/><text class="stick" x="${L - 5}" y="${Math.min(sy(t) + 4, H - B - 3)}" style="text-anchor:end">${t}</text>`; });
    if (x0 <= 0 && x1 >= 0) g += `<line class="saxis" x1="${sx(0)}" y1="${T}" x2="${sx(0)}" y2="${H - B}"/>`;
    if (y0 <= 0 && y1 >= 0) g += `<line class="saxis" x1="${L}" y1="${sy(0)}" x2="${W - Rt}" y2="${sy(0)}"/>`;
    if (c.circle != null) {
      const rx = Math.abs(sx(c.circle) - sx(0)), ry = Math.abs(sy(c.circle) - sy(0));
      const clip = `sclip-${W}-${H}`;      // the circle stays inside the map
      g += `<clipPath id="${clip}"><rect x="${L}" y="${T}" width="${W - L - Rt}" height="${H - B - T}"/></clipPath><ellipse class="scircle" clip-path="url(#${clip})" cx="${sx(0)}" cy="${sy(0)}" rx="${rx}" ry="${ry}"/>`;
    }
    (c.segs || []).forEach((s) => { g += `<line class="sseg${s[4] ? " ss-" + s[4] : ""}" x1="${sx(s[0])}" y1="${sy(s[1])}" x2="${sx(s[2])}" y2="${sy(s[3])}"/>`; });
    if (c.origin) g += `<circle class="sorigin" cx="${sx(0)}" cy="${sy(0)}" r="4"/><text class="stick" x="${sx(0) + 7}" y="${sy(0) - 6}" style="text-anchor:start">origin</text>`;
    // a box behind each name, so a line that runs there does not show between its letters ("(3, 10)" read as "(3, -10)")
    (c.pts || []).forEach((p) => { if (p.name) g += `<rect class="sptbg" x="${sx(p.x) + 7}" y="${sy(p.y) - 7}" width="${String(p.name).length * 6.3 + 5}" height="14" rx="3"/>`; });
    (c.pts || []).forEach((p) => {
      g += `<g class="spt ${p.state || ""}"><title>(${p.x}, ${p.y})</title><circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="6"/>` +
        (p.name ? `<text x="${sx(p.x) + 9}" y="${sy(p.y) + 4}" style="text-anchor:start">${esc(p.name)}</text>` : "") + `</g>`;
    });
    el.innerHTML = label(c.label, "mem") + (c.pts.length || !c.missing ? "" : `<div class="muted small">${esc(c.missing)}</div>`) +
      `<svg class="tsvg scatter" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="max-width:100%;height:auto" role="img"><rect class="splane" x="${L}" y="${T}" width="${W - L - Rt}" height="${H - B - T}"/>${g}</svg>`;
  }

  function callstack(c, el) {
    el.className = "callc";
    const fr = c.frames.slice().reverse();
    el.innerHTML = label(c.label, "loop") + `<div class="frames">${fr.length ? fr.map((f, i) =>
      `<div class="frame ${i === 0 ? "top" : ""}"><code>${tx(f.text)}</code><span class="muted small">line ${f.line}</span></div>`).join("") : '<div class="muted small">no calls running</div>'}</div>` +
      `<div class="gone small">${c.ret != null ? "this call returns <code>" + tx(c.ret) + "</code>" : "&nbsp;"}</div>`;
  }

  // Linked lists. c = {rows: [{label, slots: [{id, present, val, next, rnd, hasRnd, extra}]}], ptrs: [{name, at, row}],
  // random: bool}. One row per list (original / copy, or dummy-merged / list1 / list2). `.next` arrows are solid;
  // `.random` arrows (when c.random) are dashed and amber and go over the top of a row (or between rows).
  // ▲ pointer labels sit under their node; labels that would touch each other are stacked on lower lines,
  // and below the deepest back-arrow (a cycle) of their row.
  function linked(c, el, prev, opts) {
    el.className = "linkedc";
    const SP = 76, X0 = c.nonone ? 6 : 70, NW = 48, NH = 34;   // SP 76 (was 84): 5 nodes fit a 390 px phone and 8 a 1440 px desktop without sideways scroll
    const rows = c.rows || [{ slots: c.slots || [] }];
    const rnd = !!c.random, ARC = 66;
    const maxSlots = Math.max(1, c.cols || 0, ...rows.map((r) => r.slots.length));   // `cols` = the widest row of the whole run: one scale
    const W = X0 + maxSlots * SP + 10;
    const xi = {}, ri = {};
    rows.forEach((r, k) => r.slots.forEach((s, i) => { xi[s.id] = X0 + i * SP + NW / 2; ri[s.id] = k; }));
    const NONE_X = 6 + NW / 2;
    // ---- which label goes where (needs the row of each pointer)
    const labs = rows.map(() => []);
    (c.ptrs || []).forEach((p) => {
      const k = p.at == null ? Math.min(p.row || 0, rows.length - 1) : ri[p.at];
      const x = p.at == null ? NONE_X : xi[p.at];
      if (k == null || x == null || (p.at == null && c.nonone)) return;
      const w = 8.4 * (p.name.length + 2) + 6;
      labs[k].push({ x: Math.max(x, w / 2 + 2), w, name: p.name });      // a long name under the first box starts at the left edge
    });
    labs.forEach((L) => {
      L.sort((a, b) => a.x - b.x);
      const end = [];
      L.forEach((l) => {
        let lv = 0;
        while (end[lv] !== undefined && l.x - l.w / 2 < end[lv] + 4) lv++;
        l.lv = lv; end[lv] = l.x + l.w / 2;
      });
    });
    // ---- row geometry
    const Y = [], base = [];
    let y = 0, g = arrowDefs("lah");
    const depth = rows.map((r, k) => {          // how far the back / below arcs of a row reach under its nodes
      let d = 0;
      r.slots.forEach((s, i) => {
        if (!s.present || s.next == null || xi[s.next] == null || ri[s.next] !== k) return;
        const dd = xi[s.next] - xi[s.id];
        if (Math.abs(Math.abs(dd) - SP) < 1) return;
        if (dd < 0 || rnd) d = Math.max(d, Math.min(40, 14 + Math.abs(dd) / 12) * 0.75 + 4);
      });
      return d;
    });
    rows.forEach((r, k) => {
      y += rnd ? (k ? ARC + 4 : ARC + 12) : (k ? 30 : 29);
      Y[k] = y + NH / 2;
      const extra = r.slots.some((s) => s.extra);
      const below = Y[k] + NH / 2 + Math.max(extra ? 34 : 20, depth[k] + 16);
      base[k] = below;
      const nl = Math.max(1, ...labs[k].map((l) => l.lv + 1));
      y = below + 22 * (nl - 1) + (k === rows.length - 1 ? 22 : 12);
    });
    const H = y;
    // ---- arrows first, then nodes, then labels (labels get a halo so arrows behind them stay readable)
    rows.forEach((r, k) => {
      if (!c.nonone) g += `<g class="lnull"><rect x="6" y="${Y[k] - NH / 2}" width="${NW}" height="${NH}" rx="8"/><text x="${NONE_X}" y="${Y[k] + 5}">None</text></g>`;
      if (r.label) g += `<text class="lrow" x="6" y="${Y[k] - NH / 2 - 5}">${tx(r.label)}</text>`;
    });
    rows.forEach((r, k) => r.slots.forEach((s, i) => {
      if (!s.present) return;
      const x = xi[s.id], y0 = Y[k];
      if (s.next != null && xi[s.next] != null) {
        const tX = xi[s.next], tk = ri[s.next], d = tX - x;
        if (tk !== k) {                                      // into another row: a straight slanted arrow
          const down = tk > k, sx = x + (d > 0 ? 8 : -8), ex = tX + (d > 0 ? -8 : d < 0 ? 8 : -8);
          const sy = y0 + (down ? NH / 2 : -NH / 2), ey = Y[tk] + (down ? -NH / 2 : NH / 2);
          g += `<line class="lnext" x1="${d === 0 ? x - 8 : sx}" y1="${sy}" x2="${ex}" y2="${ey}" marker-end="url(#lah)"/>`;
        } else if (Math.abs(Math.abs(d) - SP) < 1) {
          const dir = Math.sign(d), yy = y0 + (dir > 0 ? -6 : 6);
          g += `<line class="lnext ${dir < 0 ? "back" : ""}" x1="${x + dir * NW / 2}" y1="${yy}" x2="${tX - dir * NW / 2}" y2="${yy}" marker-end="url(#lah)"/>`;
        } else {
          const up = d > 0 && !rnd, yb = up ? y0 - NH / 2 : y0 + NH / 2, h = Math.min(40, 14 + Math.abs(d) / 12);
          const sx = rnd ? x + (d > 0 ? 8 : -8) : x, ex = rnd ? tX + (d > 0 ? -8 : 8) : tX;
          g += `<path class="lnext arc ${d > 0 ? "" : "back"}" d="M${sx} ${yb} C ${sx} ${yb + (up ? -h : h)}, ${ex} ${yb + (up ? -h : h)}, ${ex} ${yb}" marker-end="url(#lah)"/>`;
        }
      } else if (s.next == null && i === 0 && !rnd && !c.nonone) {
        g += `<line class="lnext back" x1="${x - NW / 2}" y1="${y0 + 6}" x2="${6 + NW}" y2="${y0 + 6}" marker-end="url(#lah)"/>`;
      } else if (s.next == null) {
        g += `<text class="lground" x="${x + NW / 2 + 4}" y="${y0 - NH / 2 + 2}">∅</text>`;
      }
      if (rnd && s.hasRnd) {                                   // the dashed .random arrow
        const top = y0 - NH / 2;
        if (s.rnd == null) {
          g += `<line class="lrand" x1="${x + 6}" y1="${top}" x2="${x + 6}" y2="${top - 14}"/><text class="lrnone" x="${x + 6}" y="${top - 18}">∅</text>`;
        } else if (xi[s.rnd] == null) {
          // the target is not drawn: nothing to point at
        } else if (s.rnd === s.id) {
          g += `<path class="lrand" d="M${x - 9} ${top} C ${x - 30} ${top - 36}, ${x + 30} ${top - 36}, ${x + 9} ${top}" marker-end="url(#lah)"/>`;
        } else if (ri[s.rnd] === k) {
          const tX = xi[s.rnd], dd = tX - x, h = Math.min(ARC - 6, 18 + 10 * Math.abs(dd) / SP) * 1.1;
          const sx = x + (dd > 0 ? 7 : -7), ex = tX + (dd > 0 ? -7 : 7);
          g += `<path class="lrand" d="M${sx} ${top} C ${sx} ${top - h}, ${ex} ${top - h}, ${ex} ${top}" marker-end="url(#lah)"/>`;
        } else {
          const tk = ri[s.rnd], down = tk > k, tX = xi[s.rnd];
          const sy = y0 + (down ? NH / 2 : -NH / 2), ey = Y[tk] + (down ? -NH / 2 : NH / 2), m = Math.abs(ey - sy) * 0.5;
          const sx = x + 10, ex = tX + (tX >= x ? -10 : 10);
          g += `<path class="lrand" d="M${sx} ${sy} C ${sx} ${sy + (down ? m : -m)}, ${ex} ${ey + (down ? -m : m)}, ${ex} ${ey}" marker-end="url(#lah)"/>`;
        }
      }
    }));
    const hits = new Set((c.ptrs || []).map((p) => p.at));
    rows.forEach((r, k) => r.slots.forEach((s, i) => {
      const x = xi[s.id] - NW / 2;
      if (!s.present) { g += `<rect class="lghost" x="${x}" y="${Y[k] - NH / 2}" width="${NW}" height="${NH}" rx="8"/>`; return; }
      g += `<g class="lnode ${s.state ? "st-" + s.state + " " : ""}${hits.has(s.id) ? "hit" : ""}"><rect x="${x}" y="${Y[k] - NH / 2}" width="${NW}" height="${NH}" rx="8"/><text x="${x + NW / 2}" y="${Y[k] + 5}">${tx(s.val)}</text>${s.extra ? `<text class="lextra" x="${x + NW / 2}" y="${Y[k] + NH / 2 + 13}">${tx(s.extra)}</text>` : ""}</g>`;
    }));
    labs.forEach((L, k) => L.forEach((l) => {
      g += `<text class="lptr" x="${l.x}" y="${base[k] + l.lv * 22}">▲ ${tx(l.name)}</text>`;
    }));
    const legend = rnd ? `Solid arrows are <code>.next</code> links. Dashed arrows are <code>${esc(c.rname || ".random")}</code> links (∅ = None). ▲ = which node a variable points at.`
      : `Arrows are <code>.next</code> links. ▲ = which node a variable points at. ∅${c.nonone ? "" : " (or an arrow to the None box)"} = <code>.next</code> is None.`;
    // without a None box, a variable that is None right now has no place in the picture: say it in words
    const gone = c.nonone ? (c.ptrs || []).filter((p) => p.at == null).map((p) => `<code>${esc(p.name)}</code>`) : [];
    el.innerHTML = label(c.label, "ptr") + svgWrap(W, H, g, "lsvg", true, (opts || {}).avail) + (gone.length ? `<div class="small">Not in the picture: ${gone.join(", ")} ${gone.length > 1 ? "are" : "is"} None.</div>` : "") + `<div class="muted small">${legend}</div>`;
  }

  // Trees. c = {nodes: [{id, val, x, y, state, kids: [hasLeft, hasRight]}], edges, ptrs, W, H, ghosts}.
  // Empty children are drawn as small dashed ghosts; nodes that moved since the step before
  // slide from where they were (and keep a dashed ring for this step), new nodes get a ring too.
  function treeSvg(c, opts) {
    opts = opts || {};
    // wide trees get tighter columns (same-depth nodes are always >= 2 columns apart, so nothing touches);
    // the svg then scales down to the column (never clipped, never scrolls)
    const small = !!opts.small, nW = Math.max(c.W, 1), wide = nW > 11 ? 2 : nW > 7 ? 1 : 0;
    const SX = (small ? [44, 38, 32] : [52, 42, 35])[wide], SY = small ? 54 : 62, R = (small ? [16, 15, 14] : [19, 17, 15])[wide];
    const ghosts = c.ghosts !== false && opts.ghosts !== false, GX = SX * 0.36, GR = small ? 7 : 8;
    const hasLab = c.nodes.some((n) => n.lab != null && n.lab !== "");
    const GY = hasLab ? Math.max(SY * 0.52, R + 16 + GR) : SY * 0.52;      // the dashed circles hang below the words under a node
    const below = Math.max(R + (hasLab ? 14 : 0), ghosts ? GY + GR : 0) + 6 + (c.ptrs && c.ptrs.length ? 18 + (hasLab ? 10 : 0) : 0);
    const W = nW * SX + 20 + (hasLab ? 14 : 0), H = 28 + (Math.max(c.H, 1) - 1) * SY + below;
    const PX = hasLab ? 17 : 10;
    const pos = {}; c.nodes.forEach((n) => (pos[n.id] = [PX + n.x * SX + SX / 2, 28 + n.y * SY]));
    const before = {};
    if (opts.prev) opts.prev.nodes.forEach((n) => (before[n.id] = [PX + n.x * SX + SX / 2, 28 + n.y * SY]));
    let g = "", nodes = "";
    const st_of = {}; c.nodes.forEach((n) => (st_of[n.id] = n.state));
    c.edges.forEach(([a, b]) => { if (pos[a] && pos[b]) g += `<line class="tedge${st_of[a] === "path" && st_of[b] === "path" ? " path" : ""}" x1="${pos[a][0]}" y1="${pos[a][1]}" x2="${pos[b][0]}" y2="${pos[b][1]}"/>`; });
    const moved = [], added = [];
    const up = (t) => { const m = {}; t.edges.forEach(([a, b]) => { m[b] = a; }); return m; }, upNow = up(c), upOld = opts.prev ? up(opts.prev) : {};
    c.nodes.forEach((n) => {
      const [x, y] = pos[n.id];
      if (ghosts && n.kids) n.kids.forEach((has, side) => {
        if (has) return;
        const gx = x + (side ? GX : -GX), gy = y + GY;
        const hot = c.slot && c.slot.at === n.id && c.slot.side === side ? " cur" : "";   // the call is on this empty child
        g += `<line class="tghost-edge${hot}" x1="${x + (side ? 1 : -1) * R * 0.6}" y1="${y + R * 0.8}" x2="${gx}" y2="${gy - GR}"/><circle class="tghost${hot}" cx="${gx}" cy="${gy}" r="${hot ? GR + 2 : GR}"/>`;
      });
      let cls = "", style = "";
      if (opts.prev) {
        const b = before[n.id];
        if (!b) { cls = " new"; added.push(n.val); }
        else if (b[0] !== x || b[1] !== y) {     // "moved" = it hangs somewhere else now; a node that only makes room for others just slides
          const re = upNow[n.id] !== upOld[n.id];
          cls = re ? " moved" : " slid"; style = ` style="--dx:${b[0] - x}px;--dy:${b[1] - y}px"`; if (re) moved.push(n.val);
        }
      }
      nodes += `<g class="tnode ${n.state || ""}${cls}"${style}><circle cx="${x}" cy="${y}" r="${R}"/><text x="${x}" y="${y + 5}"${String(n.val).length > 2 ? ` class="long"` : ""}>${tx(n.val)}</text>${n.lab != null && n.lab !== "" ? `<text class="tlab" x="${x}" y="${y + R + 12}">${tx(n.lab)}</text>` : ""}</g>`;
    });
    g += nodes;
    // extra edges (threads, e.g. Morris traversal): dashed arcs a -> b
    (c.threads || []).forEach(([a, b]) => {
      const A = pos[a], B = pos[b]; if (!A || !B) return;
      const dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy) || 1, bend = Math.min(30, 12 + d * 0.18) * (dx >= 0 ? 1 : -1);
      const mx = (A[0] + B[0]) / 2 - dy / d * bend, my = (A[1] + B[1]) / 2 + dx / d * bend;
      const sx = A[0] + (mx - A[0]) / Math.hypot(mx - A[0], my - A[1]) * R, sy = A[1] + (my - A[1]) / Math.hypot(mx - A[0], my - A[1]) * R;
      const ex = B[0] + (mx - B[0]) / Math.hypot(mx - B[0], my - B[1]) * (R + 3), ey = B[1] + (my - B[1]) / Math.hypot(mx - B[0], my - B[1]) * (R + 3);
      g += `<path class="tthread" d="M${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}" marker-end="url(#tth)"/>`;
    });
    if ((c.threads || []).length) g = arrowDefs("tth") + g;
    // review P6: two variables on the same node (e.g. start and far) are written as one label, not drawn on top of each other
    const byAt = {};
    (c.ptrs || []).forEach((p) => { (byAt[p.at] = byAt[p.at] || []).push(p.name); });
    Object.keys(byAt).forEach((at) => {
      const q = pos[at]; if (!q) return;
      const txt = "▲ " + byAt[at].join(", "), half = txt.length * 4;   // ~8 px a character: keep the label inside the picture
      let [anchor, lx] = q[0] + half > W ? ["end", W - 2] : q[0] - half < 0 ? ["start", 2] : ["middle", q[0]];
      let ly = q[1] + (ghosts ? GY + GR + 14 : R + 15), t = txt;
      // review P6: under the node the label can run into a child below (a chain going down-left or
      // down-right). Then write it beside the node instead ("◀ start" on the right, "start ▶" on the left).
      const x0 = anchor === "start" ? lx : anchor === "end" ? lx - 2 * half : lx - half;
      const hits = (a, b, top, bot) => c.nodes.some((n) => { const p = pos[n.id]; return n.id != at && p && p[0] + R > a && p[0] - R < b && p[1] + R > top && p[1] - R < bot; });
      if (hits(x0, x0 + 2 * half, ly - 11, ly + 3)) {
        const side = "◀ " + byAt[at].join(", "), sx = q[0] + R + 4;
        if (sx + 2 * half <= W && !hits(sx, sx + 2 * half, q[1] - 8, q[1] + 8)) { anchor = "start"; lx = sx; ly = q[1] + 4; t = side; }
        else if (q[0] - R - 4 - 2 * half >= 0 && !hits(q[0] - R - 4 - 2 * half, q[0] - R - 4, q[1] - 8, q[1] + 8)) { anchor = "end"; lx = q[0] - R - 4; ly = q[1] + 4; t = byAt[at].join(", ") + " ▶"; }
      }
      g += `<text class="lptr" style="text-anchor:${anchor}" x="${lx}" y="${ly}">${tx(t)}</text>`;
    });
    const k = grow(W, opts.avail);
    const svg = `<svg class="tsvg${small ? " small" : ""}" viewBox="0 0 ${W} ${H}" width="${Math.round(W * k)}" height="${Math.round(H * k)}" style="max-width:100%;height:auto" role="img">${g}</svg>`;
    return opts.withChange ? { svg, moved, added } : svg;
  }
  // a LeetCode level-order list ([4, 2, 7, null, 3]) -> the same shape the scene kit sends
  function levelTree(level) {
    const nodes = [], edges = [];
    if (!level || !level.length || level[0] === null) return { nodes, edges, W: 1, H: 1, ptrs: [] };
    const all = [{ id: 0, val: level[0], l: null, r: null }], q = [all[0]];
    let i = 1;
    while (q.length && i < level.length) {
      const n = q.shift();
      for (const side of ["l", "r"]) {
        if (i < level.length && level[i] !== null) { const m = { id: all.length, val: level[i], l: null, r: null }; all.push(m); n[side] = m; q.push(m); }
        i++;
      }
    }
    let x = 0, H = 1;
    const walk = (n, d) => {
      if (!n || d > 12) return;
      walk(n.l, d + 1);
      nodes.push({ id: n.id, val: n.val, x: x++, y: d, state: "", kids: [!!n.l, !!n.r] });
      H = Math.max(H, d + 1);
      walk(n.r, d + 1);
      [n.l, n.r].forEach((ch) => ch && edges.push([n.id, ch.id]));
    };
    walk(all[0], 0);
    return { nodes, edges, W: nodes.length, H, ptrs: [] };
  }

  function tree(c, el, prev, opts) {
    el.className = "treec";
    if (!c.nodes.length) { el.innerHTML = label(c.label, "input") + `<div class="muted small">${tx(c.missing || "empty tree (None)")}</div><div class="tchange small">&nbsp;</div>`; return; }
    const r = treeSvg(c, { prev: !c.nochange && prev && prev.type === "tree" && prev.nodes && prev.nodes.length ? prev : null, withChange: true, avail: (opts || {}).avail });
    const say = (xs, verb) => (xs.length ? `${xs.length === 1 ? "node" : "nodes"} ${xs.map(tx).join(", ")} ${verb}` : "");
    const ch = c.nochange ? "" : [say(r.moved, "moved"), say(r.added, "added")].filter(Boolean).join(" · ");
    el.innerHTML = label(c.label, "input") + r.svg +
      `<div class="tchange small">${ch ? `<span class="tchg">↻ changed this step:</span> ${ch}`
        : c.slot ? `<span class="tslot">◌ This call got an empty child (None)${c.ghosts !== false ? ": the highlighted dashed circle" : ""}.</span>`
        : c.nodes.some((n) => n.kids) && c.ghosts !== false ? '<span class="muted">Dashed circles = empty child (None).</span>' : "&nbsp;"}</div>`;
  }


  // curved "read" arrows from the cells a value was computed from to the cell being written.
  // pts: [[x1, y1, x2, y2, bend]] in the host's own pixels (bend > 0 curves to the left of the way there; the arc
  // bulges up for a flat row). The svg has no layout size, so it never moves anything.
  const ARR_NS = "http://www.w3.org/2000/svg";
  function drawArrows(host, pts, cls) {
    let svg = host.querySelector(":scope > svg." + cls);
    if (!pts.length) { if (svg) svg.remove(); return; }
    if (!svg) {
      svg = document.createElementNS(ARR_NS, "svg");
      svg.setAttribute("class", "rarrows " + cls); svg.setAttribute("aria-hidden", "true");
      host.appendChild(svg);
    }
    let d = `<defs><marker id="rah-${cls}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="currentColor"/></marker></defs>`;
    pts.forEach(([x1, y1, x2, y2, bend]) => {
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      // a normal that points up (negative y) for a flat row
      let nx = dy / L, ny = -dx / L; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
      const cx = mx + nx * bend, cy = my + ny * bend;
      d += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" marker-end="url(#rah-${cls})"/>`;
    });
    svg.innerHTML = d;
  }
  // end points pulled back from a cell's centre by r along the arc's tangent (so the arrow head lands on the border)
  function trim(x1, y1, x2, y2, r1, r2, bend) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
    let nx = dy / L, ny = -dx / L; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
    const cx = (x1 + x2) / 2 + nx * bend, cy = (y1 + y2) / 2 + ny * bend;
    const u = (ax, ay, bx, by, r) => { const l = Math.hypot(bx - ax, by - ay) || 1; return [ax + (bx - ax) / l * r, ay + (by - ay) / l * r]; };
    const a = u(x1, y1, cx, cy, r1), b = u(x2, y2, cx, cy, r2);
    return [a[0], a[1], b[0], b[1], bend];
  }

  function cells2d(c, el, prev, opts) {
    el.className = "c2d";
    // a small table gets bigger cells: as wide as the picture allows, 30 to 42 px
    const nc = (c.rows[0] || []).length + (c.rlabels ? 1.6 : 0), nr = c.rows.length, avail = (opts || {}).avail || 0;
    el.style.setProperty("--g2", (nc && avail ? Math.max(nr > 13 ? 26 : 30, Math.min(nr > 13 ? 26 : nr > 9 ? 32 : nr > 8 && window.innerHeight < 950 ? 34 : 42, Math.floor(avail / nc) - 4)) : 30) + "px");   // 9 rows on a low screen: a bit smaller, so the part under it is in view
    if (!c.rows.length) { el.innerHTML = label(c.label, "mem") + `<div class="muted small">${tx(c.missing || "empty")}</div>`; return; }
    // review P8: more than 8 columns ran past a phone's column (#98's dp tables, 10 cities): such tables get "wide" (smaller cells on a phone)
    let h = label(c.label, "mem") + `<table class="g2${(c.rows[0] || []).length > 8 ? " wide" : ""}">`;
    const ev = Array.isArray(c.every) ? c.every : [c.every, c.every];      // a line every k rows / columns
    if (c.clabels) h += `<tr>${c.rlabels ? "<th></th>" : ""}${c.clabels.map((x) => `<th>${tx(x)}</th>`).join("")}</tr>`;
    c.rows.forEach((row, r) => {
      h += `<tr>${c.rlabels ? `<th>${tx(c.rlabels[r])}</th>` : ""}${row.map((x, k) => {
        const st = c.states[r + "," + k] || "", cur = c.cur && c.cur[0] === r && c.cur[1] === k;
        const mk = (c.marks || {})[r + "," + k];
        return `<td data-r="${r}" data-c="${k}" class="${st} ${cur ? "cur" : ""}${mk ? " mk-" + mk : ""}${ev[1] && k && k % ev[1] === 0 ? " el" : ""}${ev[0] && r && r % ev[0] === 0 ? " et" : ""}">${tx(x)}</td>`;
      }).join("")}</tr>`;
    });
    el.innerHTML = h + "</table>";
    if (el._ro) { el._ro.disconnect(); el._ro = null; }
    if (c.arrows && c.arrows.length) {
      const draw = () => {
        const tb = el.querySelector("table"); if (!tb) return;
        const eb = el.getBoundingClientRect();
        const ctr = (r, k) => { const t = tb.querySelector(`td[data-r="${r}"][data-c="${k}"]`); if (!t) return null; const b = t.getBoundingClientRect(); return [b.left - eb.left + b.width / 2, b.top - eb.top + b.height / 2, b.width / 2, b.height / 2]; };
        const pts = [];
        c.arrows.forEach(([r1, c1, r2, c2]) => {
          const A = ctr(r1, c1), B = ctr(r2, c2); if (!A || !B) return;
          if (Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1) {      // two cells that touch: a short straight arrow over the gap between them
            const kx = Math.sign(c2 - c1), ky = Math.sign(r2 - r1);
            pts.push([A[0] + kx * (A[2] - 6), A[1] + ky * (A[3] - 6), B[0] - kx * (B[2] - 4), B[1] - ky * (B[3] - 4), 0]);
            return;
          }
          const dist = Math.hypot(B[0] - A[0], B[1] - A[1]);
          const bend = Math.min(46, 14 + dist * 0.22) * (r1 === r2 ? 1 : 0.8);
          // start above the source cell, land on the top edge of the target (for a flat row); pulled back from the borders
          pts.push(trim(A[0], A[1] - (r1 === r2 ? A[3] * 0.6 : 0), B[0], B[1] - (r1 === r2 ? B[3] * 0.6 : 0), Math.min(A[2], A[3]) * 0.9, Math.min(B[2], B[3]) + 3, bend));
        });
        drawArrows(el, pts, "c2arr");
      };
      draw();
      if (window.ResizeObserver) { el._ro = new ResizeObserver(draw); el._ro.observe(el); }
    }
  }


  // the recursion tree: one box per call, built from the run's call / return events (see c_calltree in engine/kit.py).
  // The whole tree's size is fixed for the run (c.W x c.H), so it never changes size; it scales down to fit.
  function calltree(c, el) {
    el.className = "ctree";
    if (!c.nodes.length) { el.innerHTML = label(c.label, "input") + '<div class="muted small">no calls yet</div>'; return; }
    const pos = c.nodes, H = c.H;
    let g = "";
    pos.forEach((n, k) => { if (n[4] >= 0 && pos[n[4]]) { const p = pos[n[4]]; g += `<line class="cte${n[6] && n[5] !== "hit" ? " rep" : ""}${n[5] === "hit" ? " hit" : ""}" x1="${p[0]}" y1="${p[1] + 13}" x2="${n[0]}" y2="${n[1] - 13}"/>`; } });
    pos.forEach((n) => {
      const [x, y, w, t, , st, rep, rv, mark] = n;
      g += `<g class="ctn ${st}${rep ? " rep" : ""}${n[4] < 0 ? " root" : ""}${mark ? " m-" + mark : ""}"><rect x="${x - w / 2}" y="${y - 13}" width="${w}" height="26" rx="7"/><text x="${x}" y="${y + 4.5}">${tx(t)}</text>` +
        (rv !== "" ? `<text class="ctr" x="${x}" y="${y + 26}">${st === "hit" ? "memo = " : "= "}${tx(rv)}</text>` : "") + `</g>`;
    });
    const [calls, reps, hits, total] = c.stats;
    el.innerHTML = label(c.label, "input") +
      `<div class="ctwrap"><svg class="ctsvg" viewBox="0 0 ${c.W} ${H}" width="${c.W}" height="${H}" style="width:min(100%,${c.W}px);min-width:${Math.round(c.W * 0.72)}px;height:auto" role="img">${g}</svg></div>` +
      `<div class="ctleg small"><span><i class="ctk run"></i>running now</span><span><i class="ctk wait"></i>waiting for a call it made</span><span><i class="ctk ret"></i>${esc(c.done || "answered")}</span>` +
      (c.lhit ? `<span><i class="ctk hit"></i>answered from memory</span>` : "") + (c.lrep ? `<span><i class="ctk rep"></i>${esc(c.again || "asked before")}</span>` : "") + `</div>` +
      `<div class="ctnote small muted">${calls} call${calls === 1 ? "" : "s"} so far of ${total}${reps ? (c.again ? ` · ${esc(c.again)}: ${reps}` : ` · ${reps} asked before`) : ""}${hits ? ` · ${hits} from memory` : ""}${c.more ? ` · ${c.more} more not drawn` : ""}</div>`;
    // a tree wider than the picture (a phone) scrolls sideways: keep the running call in view; once no call is
    // running (the run is over), keep the first call in view (review P10: #141 a2's root sat just off the right edge at the end)
    const wrap = el.querySelector(".ctwrap"), run = el.querySelector(".ctn.run rect") || el.querySelector(".ctn.root rect");
    if (wrap && run && wrap.scrollWidth > wrap.clientWidth + 1) {
      const wb = wrap.getBoundingClientRect(), rb = run.getBoundingClientRect();
      const mid = rb.left - wb.left + wrap.scrollLeft + rb.width / 2;
      wrap.scrollLeft = Math.max(0, Math.min(wrap.scrollWidth - wrap.clientWidth, mid - wrap.clientWidth / 2));
    }
  }

  // bars with heights (an elevation map / histogram). Solid bars are stacks of unit squares; "thin"
  // bars are lines at x = index (the gap between two lines is their distance). Water is blue squares
  // above a bar (c.cols[i].w = the water surface), or a container between two walls (c.cont).
  // Below the ground: index numbers, ▲ pointers, then the container's width in gaps.
  function bars(c, el, prev, opts) {
    el.className = "barsc" + (c.thin ? " thin" : "");
    const n = c.cols.length;
    if (!n) { el.innerHTML = label(c.label, "input") + `<div class="muted small">${tx(c.note || "empty list")}</div>`; return; }
    const top = Math.max(1, Math.ceil(c.top)), avail = (opts && opts.avail) || 560;
    const AX = c.scale ? 42 : 24, RP = c.lv ? 104 : 10;          // room on the right for the level lines' names
    const cw = Math.max(12, Math.min(52, Math.floor((avail - AX - RP - 4) / n)));
    const uh = Math.max(9, Math.min(34, Math.round(250 / top), Math.round(cw * 1.5)));
    const TOPM = 36, G = TOPM + top * uh;              // y of the ground
    const X = (i) => AX + i * cw, CX = (i) => AX + i * cw + cw / 2, Y = (v) => G - v * uh;
    const fs = Math.max(9, Math.min(13, cw * 0.42));
    let g = "";
    // faint grid lines and the height scale on the left
    // (a scaled picture, c.scale = real units per drawn unit: a round step in real units, e.g. 2,000)
    const SC = c.scale || 1;
    if (SC !== 1) {
      const raw = (top * SC) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), rs = [1, 2, 5, 10].map((m) => m * mag).find((x) => x >= raw);
      for (let r = 0; r <= top * SC + 1e-9; r += rs) {
        g += `<line class="bgrid${r ? "" : " ground"}" x1="${AX - 4}" x2="${X(n) + 2}" y1="${Y(r / SC)}" y2="${Y(r / SC)}"/>`;
        g += `<text class="bax" x="${AX - 7}" y="${Y(r / SC) + 4}">${compact(r)}</text>`;
      }
    } else {
      const step = top <= 10 ? 1 : top <= 20 ? 2 : top <= 50 ? 5 : 10;
      for (let v = 0; v <= top; v += step) {
        g += `<line class="bgrid${v ? "" : " ground"}" x1="${AX - 4}" x2="${X(n) + 2}" y1="${Y(v)}" y2="${Y(v)}"/>`;
        if (!c.noscale) g += `<text class="bax" x="${AX - 7}" y="${Y(v) + 4}">${v}</text>`;
      }
    }
    // the container between two walls (thin lines: from line a to line b; solid bars: the squares between them)
    const K = c.cont;
    if (K && K.level > 0) {
      const x1 = c.thin ? CX(K.a) : X(K.a + 1), x2 = c.thin ? CX(K.b) : X(K.b);
      if (x2 > x1) {
        g += `<rect class="bwater" x="${x1}" y="${Y(K.level)}" width="${x2 - x1}" height="${K.level * uh}"/>`;
        for (let v = 1; v < K.level; v++) g += `<line class="bwline" x1="${x1}" x2="${x2}" y1="${Y(v)}" y2="${Y(v)}"/>`;
        g += `<line class="blevel" x1="${x1}" x2="${x2}" y1="${Y(K.level)}" y2="${Y(K.level)}"/>`;
      }
    }
    const tie = c.walls && c.walls[0] !== c.walls[1] && c.cols[c.walls[0]].s === "short" && c.cols[c.walls[1]].s === "short";
    c.cols.forEach((col, i) => {
      const st = col.s || "";
      // water above this bar
      if (col.w != null && col.w > col.h) {
        const x = c.thin ? X(i) + 1 : X(i) + 2, w = c.thin ? cw - 2 : cw - 4;
        for (let v = Math.floor(col.h); v < Math.ceil(col.w); v++) {
          const y0 = Math.max(col.h, v), y1 = Math.min(col.w, v + 1);
          g += `<rect class="bwunit" x="${x}" y="${Y(y1)}" width="${w}" height="${(y1 - y0) * uh - 1}" rx="2"/>`;
        }
        if (c.wlabel !== false) {
          // the depth inside the water when it fits, else just above it
          const d = +((col.w - col.h) * SC).toFixed(2), fits = (col.w - col.h) * uh >= fs + 3;
          g += `<text class="bwt" x="${CX(i)}" y="${fits ? Y((col.h + col.w) / 2) + fs * 0.36 : Y(col.w) - 4}" style="font-size:${fs}px">${d}</text>`;
        }
      }
      // the bar
      if (c.thin) {
        const lw = Math.max(4, Math.min(10, cw * 0.24));
        if (col.h > 0) g += `<rect class="bbar ${st}" x="${CX(i) - lw / 2}" y="${Y(col.h)}" width="${lw}" height="${col.h * uh}" rx="${lw / 2}"/>`;
      } else {
        for (let v = 0; v < Math.ceil(col.h); v++) {
          const y1 = Math.min(col.h, v + 1);
          g += `<rect class="bbar ${st}" x="${X(i) + 2}" y="${Y(y1)}" width="${cw - 4}" height="${(y1 - v) * uh - 1}" rx="2"/>`;
        }
      }
      // the bar's height above it (above the water and its depth label when there is water)
      const wet = col.w != null && col.w > col.h, lift = wet ? ((col.w - col.h) * uh >= fs + 3 || c.wlabel === false ? 0 : fs + 2) : 0;
      const vy = Y(wet ? col.w : Math.max(col.h, 0)) - 5 - lift;
      g += `<text class="bval ${st}" x="${CX(i)}" y="${vy}" style="font-size:${fs}px">${tx(col.t)}</text>`;
      if (st === "short") g += `<text class="bshort" x="${CX(i)}" y="${Y(Math.max(col.h, 0)) - 7 - fs}" style="font-size:${Math.max(9, fs - 2)}px">${tie ? "tie" : "shorter"}</text>`;
    });
    // per-square states and text (row 1 = the bottom square)
    Object.entries(c.units || {}).forEach(([k, s]) => {
      const [i, r] = k.split(",").map(Number);
      g += `<rect class="bunit ${s}" x="${X(i) + 2}" y="${Y(r)}" width="${cw - 4}" height="${uh - 1}" rx="2"/>`;
    });
    Object.entries(c.utext || {}).forEach(([k, t]) => {
      const [i, r] = k.split(",").map(Number);
      g += `<text class="butxt" x="${CX(i)}" y="${Y(r - 0.5) + 4}" style="font-size:${Math.max(8, Math.min(fs, uh - 2))}px">${tx(t)}</text>`;
    });
    // level lines (left_max, right_max, the water level...)
    // (names in the right margin, at their line's height, pushed apart when two are close)
    let lastY = 1e9;
    (c.levels || []).map((lv) => [lv, Y(lv.y)]).sort((a, b) => b[1] - a[1]).forEach(([lv, y]) => {
      const x1 = X(lv.from), x2 = X(lv.to + 1);
      g += `<line class="blv ${lv.role}" x1="${x1}" x2="${x2}" y1="${y}" y2="${y}"/>`;
      if (lv.to < n - 1) g += `<line class="blv faint ${lv.role}" x1="${x2}" x2="${X(n) + 2}" y1="${y}" y2="${y}"/>`;
      const ty = Math.min(y + 4, lastY - 13);
      lastY = ty;
      g += `<text class="blvt ${lv.role}" x="${X(n) + 5}" y="${ty}">${tx(lv.label)}</text>`;
    });
    // index numbers, pointers, container width
    let y = G + 15;
    if (!c.noix) { c.cols.forEach((col, i) => (g += `<text class="bix" x="${CX(i)}" y="${y}">${i}</text>`)); y += 6; }
    const row = {};
    c.ptrs.forEach((p) => {
      const r = row[p.idx] = (row[p.idx] || 0) + 1;
      const py = y + (r - 1) * 26;
      g += `<text class="bptr ${p.role || "p1"}" x="${CX(p.idx)}" y="${py + 11}">${p.role === "p2" ? "△" : "▲"}</text><text class="bptr ${p.role || "p1"}" x="${CX(p.idx)}" y="${py + 24}">${tx(p.name)}</text>`;
    });
    y += Math.max(2, ...Object.values(row), 0) * 26 + 4;
    if (c.dim) {
      if (K) {
        const x1 = CX(K.a), x2 = CX(K.b), gaps = K.b - K.a;
        g += `<line class="bdim" x1="${x1}" x2="${x2}" y1="${y + 6}" y2="${y + 6}"/>`;
        for (let i = K.a; i <= K.b; i++) g += `<line class="bdim" x1="${CX(i)}" x2="${CX(i)}" y1="${y + (i === K.a || i === K.b ? 0 : 3)}" y2="${y + (i === K.a || i === K.b ? 12 : 9)}"/>`;
        g += `<text class="bdimt" x="${(x1 + x2) / 2}" y="${y + 26}">${tx(K.text != null ? K.text : `width ${gaps} ${gaps === 1 ? "gap" : "gaps"} × level ${compact(K.level * SC)} = ${compact(gaps * K.level * SC)}`)}</text>`;
      }
      y += 32;
    }
    const W = X(n) + RP;
    el.innerHTML = label(c.label, c.tag === "mem" ? "mem" : "input") +
      `<svg class="bsvg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" role="img" aria-label="${esc(c.label)}">${g}</svg>` +
      (c.note ? `<div class="arr-note">${tx(c.note)}</div>` : "");
  }

  // big numbers short: 1,000,000,000 -> 1B
  const compact = (n) => {
    const a = Math.abs(n), f = (x, u) => String(Math.round(x * 10) / 10).replace(/\.0$/, "") + u;
    return a >= 1e9 ? f(n / 1e9, "B") : a >= 1e6 ? f(n / 1e6, "M") : a >= 1e5 ? f(n / 1e3, "k") : String(Math.round(n * 100) / 100);
  };
  function intervals(c, el, _prev, opts) {
    el.className = "ivc";
    // review P6: on a phone the picture is narrower than 560 (its 72 % minimum width ran past the card): pick one of three fixed widths whose 72 % fits the column
    const avail = (opts && opts.avail) || 560;   // the same number when the page measures every step and when it draws one
    const lo = c.lo, hi = Math.max(c.hi, c.lo + 1), W = avail >= 560 ? 560 : Math.max(300, Math.floor(avail)), PAD = 24, RH = 30;   // drawn at the width that is there, so the words keep their size
    const lg = c.log && lo > 0;
    const X = (v) => { const t = lg ? (Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) : (v - lo) / (hi - lo); return PAD + Math.max(0, Math.min(1, t)) * (W - 2 * PAD); };
    const pts = c.points || [];
    let g = "", y = (pts.length || c.np) ? 30 : 10;   // review P6: keep the room for declared points even on a step that has none, so the picture never changes height
    const y0 = y;
    c.rows.forEach((r) => {
      g += `<text class="ivlab" x="0" y="${y + 10}">${tx(r.label)}</text>`; y += 16;
      const slots = r.line ? 1 : Math.max(r.items.length, r.slots || 0);
      r.items.forEach((it) => { g += `<rect class="iv ${it.state}" x="${X(it.s)}" y="${y}" width="${Math.max(10, X(it.e) - X(it.s))}" height="16" rx="4"/><text class="ivt" x="${X(it.s) > W * 0.6 ? X(it.e) : X(it.s)}"${X(it.s) > W * 0.6 ? ' text-anchor="end"' : ""} y="${y + 28}">${it.t != null ? tx(it.t) : compact(it.s) + "–" + compact(it.e)}</text>`; if (!r.line) y += RH; });
      y += (r.line ? RH : (slots - r.items.length) * RH) + 6;
    });
    // axis: a tick every 1 for short ranges, else a round step (1, 2, 5 x 10^k), always with both ends
    let ticks = [];
    if (lg) { for (let v = lo; v <= hi; v *= 10) ticks.push(v); }
    else if (hi - lo <= 12) { for (let v = lo; v <= hi; v++) ticks.push(v); }
    else {
      const raw = (hi - lo) / 6, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
      ticks.push(lo);
      for (let v = Math.ceil(lo / step) * step; v < hi; v += step) if (X(v) - X(ticks[ticks.length - 1]) > 34) ticks.push(v);
      if (X(hi) - X(ticks[ticks.length - 1]) > 34) ticks.push(hi); else ticks[ticks.length - 1] = hi;
    }
    ticks.forEach((v) => (g += `<text class="ivt" x="${X(v)}" y="${y + 12}" text-anchor="middle">${compact(v)}</text>`));
    // marker lines (mid, k ...) from the top label down to the axis; labels alternate between two heights
    let mk = "";
    pts.forEach((p, k) => {
      const x = X(p.x), ty = 11 + (k % 2) * 12;
      mk += `<line class="ivpt ${p.role}" x1="${x}" y1="${ty + 3}" x2="${x}" y2="${y}"/><text class="ivptl" x="${x}" y="${ty}" text-anchor="${x < 70 ? "start" : x > W - 70 ? "end" : "middle"}">${tx(p.label)} = ${compact(p.x)}</text>`;
    });
    el.innerHTML = label(c.label || "intervals", "input") + svgWrap(W, y + 18, mk + g, "ivsvg", "fit");   // marker lines behind the bars
  }

  // one row per variable: a name column as wide as the longest name, then the bits (they get
  // narrower on a phone instead of running off the edge), then "= value"
  function bits(c, el) {
    el.className = "bitsc";
    el.style.setProperty("--bn", ((c.namew || Math.max(1, ...c.rows.map((r) => String(r.name).length))) + 1) + "ch");
    el.innerHTML = label(c.label || "bits", "mem") + c.rows.map((r) => `<div class="brow"><span class="vn">${tx(r.name)}</span>${r.bits
      ? `<span class="bset">${r.bits.map((b) => `<span class="bit ${b ? "on" : ""}">${b}</span>`).join("")}</span><span class="bval muted small">= ${r.value}</span>`
      : '<span class="muted small">—</span>'}</div>`).join("");
  }

  function graph(c, el, prev, opts) {
    el.className = "graphc";
    const N = c.nodes.length, maxLen = Math.max(1, ...c.nodes.map((n) => String(n.label).length));
    // node size follows the longest label: a circle for 1-3 characters, a pill (rounded box) for longer words
    let fs = maxLen <= 3 ? 14 : maxLen <= 6 ? 12 : 10.5;
    if (c.size && c.size < 320 && maxLen <= 2) fs = Math.min(17, 14 * 320 / c.size);      // a small graph keeps its letters readable
    const pill = maxLen > 3;
    let hh = pill ? 13 : 17, hw = pill ? Math.max(20, maxLen * fs * 0.62 / 2 + 9) : 17;
    const rx = Math.max(60, Math.min(128, 160 - hw - 8)), ry = 128;
    const crowded = pill && N * (2 * hw + 6) > 2 * Math.PI * Math.min(rx, ry) * 0.9;   // neighbours would touch: stagger
    const pos = {}, half = {};
    c.nodes.forEach((n, i) => {
      const u = (n.x - 50) / 40, v = (n.y - 50) / 40, k = crowded && i % 2 ? 0.78 : 1;
      pos[n.id] = [160 + u * rx * k, 160 + v * ry * k];
      half[n.id] = [hw, hh];
    });
    // where the line from p towards q leaves node p (so an arrowhead touches the node's edge)
    const edgePt = (id, p, q, gap) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1, [w, h] = half[id];
      const t = pill ? Math.min(w / (Math.abs(dx) / d || 1e-9), h / (Math.abs(dy) / d || 1e-9)) : w;
      return [p[0] + dx / d * (t + gap), p[1] + dy / d * (t + gap)];
    };
    let g = arrowDefs("gah"), wl = "";
    const both = new Set();                  // a→b and b→a both drawn: bend each a little so they do not overlap
    if (c.directed) { const k = new Set(c.edges.map((e) => e.a + ">" + e.b)); c.edges.forEach((e) => { if (k.has(e.b + ">" + e.a) && e.a !== e.b) both.add(e.a + ">" + e.b); }); }
    c.edges.forEach((e) => {
      const a = pos[e.a], b = pos[e.b], cls = "gedge" + (e.state ? " ge-" + e.state : "");
      if (a && b && e.a === e.b) {            // a self-loop: a small circle on the outside of the node
        const dx = a[0] - 160, dy = a[1] - 160, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, cx = a[0] + ux * 24, cy = a[1] + uy * 24;
        g += `<circle class="${cls} gloop" cx="${cx}" cy="${cy}" r="10"/>`;
      } else if (a && b) {
        let a2 = a, b2 = b;
        if (both.has(e.a + ">" + e.b)) {     // shift sideways by 5 px
          const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, ox = -dy / d * 5, oy = dx / d * 5;
          a2 = [a[0] + ox, a[1] + oy]; b2 = [b[0] + ox, b[1] + oy];
        }
        const p1 = edgePt(e.a, a2, b2, 1), p2 = c.directed ? edgePt(e.b, b2, a2, 1.5) : edgePt(e.b, b2, a2, 0);
        const mk = c.directed ? `marker-end="url(#gah)"` : "";
        g += `<line class="${cls}" x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" ${mk}/>`;
        if (e.w != null) {                   // the edge's weight: beside the middle of the line, on the same side as its bend
          const dx = p2[0] - p1[0], dy = p2[1] - p1[1], d = Math.hypot(dx, dy) || 1;
          const side = both.has(e.a + ">" + e.b) ? 1 : (e.a < e.b ? 1 : -1), off = both.has(e.a + ">" + e.b) ? 9 : 8;
          const tt = 0.38, wx = p1[0] + dx * tt - dy / d * off * side, wy = p1[1] + dy * tt + dx / d * off * side + 4;   // nearer the start, so lines crossing in the middle keep apart
          wl += `<text class="gw${e.state ? " gw-" + e.state : ""}" x="${wx.toFixed(1)}" y="${wy.toFixed(1)}">${tx(e.w)}</text>`;
        }
      }
    });
    c.nodes.forEach((n) => {
      const [x, y] = pos[n.id];
      const shape = pill ? `<rect x="${x - hw}" y="${y - hh}" width="${2 * hw}" height="${2 * hh}" rx="${hh}"/>` : `<circle cx="${x}" cy="${y}" r="${hw}"/>`;
      g += `<g class="tnode ${n.state}">${shape}<text x="${x}" y="${y + fs * 0.36}" style="font-size:${fs}px">${tx(n.label)}</text></g>`;
    });
    g += wl;                                  // weights on top of the lines, under the pointer labels
    const names = {};                         // two variables at one node (slow and fast) are one label: "▲ slow, fast"
    (c.ptrs || []).forEach((p) => { if (pos[p.at]) (names[p.at] = names[p.at] || []).push(p.name); });
    Object.keys(names).forEach((at) => {
      const q = pos[at], name = names[at].join(", "), dx = q[0] - 160, dy = q[1] - 160, d = Math.hypot(dx, dy) || 1;
      // review P8: a label pushed out sideways past the picture's edge was pulled back over its own node
      // (a node on the far left / right of a phone picture): put it under the node instead, fully inside
      const half = (name.length + 2) * 4;
      let x = q[0] + dx / d * (hw + 6 + half * Math.abs(dx) / d), y = q[1] + dy / d * (hh + 13) + 5;      // far enough out that the words do not lie on the node
      if (d < 12 || x - half < 2 || x + half > 318) { x = Math.max(half + 2, Math.min(318 - half, q[0])); y = q[1] + hh + 15; }
      g += `<text class="lptr" x="${x.toFixed(1)}" y="${y.toFixed(1)}">▲ ${tx(name)}</text>`;
    });
    el.innerHTML = label(c.label, "input") + svgWrap(320, 320, g, "gsvg", c.size ? "fit" : false, c.size ? 0 : (opts || {}).avail).replace(/width="\d+" height="\d+" style="max-width:100%;min-width:[^;]+;/, (m) => (c.size ? `width="${c.size}" height="${c.size}" style="max-width:100%;min-width:min(${Math.round(c.size * 0.72)}px, 100%);` : m));
  }

  function ops(c, el) {
    el.className = "opsc";
    el.innerHTML = label(c.label, "input") + `<div class="oplist">${c.calls.map((o, i) =>
      `<span class="op ${o.state}"><code>${tx(o.text)}</code>${o.ret != null ? `<span class="oret">→ ${tx(o.ret)}</span>` : ""}</span>`).join("")}</div>`;
  }

  const R = { scatter, array, bars, ranges, grid, buckets, table, slots, merge, rounds, compare, vals, kv, stack, queue, heap, callstack, linked, tree, cells2d, calltree, intervals, bits, graph, ops };

  // an empty box again (a part that was switched off, or comes back): no old cells, state or inline sizes
  function resetPart(el) {
    el.innerHTML = ""; el.className = ""; el.removeAttribute("style");
    Object.keys(el.dataset).forEach((k) => { if (k !== "key") delete el.dataset[k]; });
  }

  // a part wider than its place scrolls sideways: keep the current cell in view
  function follow(el) {
    if (el.scrollWidth <= el.clientWidth + 1) return;
    const hit = el.querySelector("td.cur, .cell.cur, .cell.p1, .ptr, .cell.read, td.read, .cell.compare, .cell.match, td.yes");
    if (!hit) return;
    const a = el.getBoundingClientRect(), b = hit.getBoundingClientRect(), x = b.left - a.left + el.scrollLeft;
    if (x < el.scrollLeft + 8 || x + b.width > el.scrollLeft + el.clientWidth - 8) el.scrollLeft = Math.max(0, x + b.width / 2 - el.clientWidth / 2);
  }
  // drawings are not enlarged, and tables take their cell size from half the width, when they may share a line
  const SVGS = new Set(["heap", "tree", "graph", "linked"]);
  const optsFor = (c, o) => (!c.beside || !o ? o : SVGS.has(c.type) ? Object.assign({}, o, { avail: 0 }) : c.type === "cells2d" && o.avail ? Object.assign({}, o, { avail: Math.floor((o.avail - 40) / 2) }) : o);

  window.Viz = {
    val, esc,
    treeSvg, levelTree,
    // prev = the picture of the step before (same parts), so a part can show what changed
    // opts.avail = the width the picture has (cells of a long array get narrower to fit it)
    render(list, root, prev, opts) {
      const keep = new Set();
      (list || []).forEach((c, k) => {
        const before = prev && (prev.find((p, j) => p.type === c.type && (p.id || j) === (c.id || k)) || null);
        const id = c.type + ":" + (c.id || k);
        keep.add(id);
        let el = root.querySelector(`:scope > [data-key="${CSS.escape(id)}"]`);
        if (!el) { el = document.createElement("div"); el.dataset.key = id; }
        root.appendChild(el); // keeps order
        if (c.hidden) {   // switched off on this step: an empty box that keeps its room (the page reserves the biggest size)
          if (!el.dataset.gone) { resetPart(el); el.className = "partgone" + (c.beside ? " beside" : ""); el.dataset.gone = "1"; el.setAttribute("aria-hidden", "true"); }
          return;
        }
        if (el.dataset.gone) { resetPart(el); el.removeAttribute("aria-hidden"); }
        (R[c.type] || ((cc, e) => (e.textContent = JSON.stringify(cc))))(c, el, before, optsFor(c, opts) || {});
        if (c.beside) el.classList.add("beside");   // `beside: True` / `row: "name"` on a part: two parts share a line when they fit
        if (root.isConnected) follow(el);
      });
      [...root.children].forEach((ch) => { if (!keep.has(ch.dataset.key)) ch.remove(); });
    },
  };
})();
