/* Website mode: the same four calls the local server answers, without a server.
   - problem list / problem page: ready-made JSON files
   - a built-in scenario: a ready-made steps file
   - "Run mine" (your own input): real Python running in this tab (Pyodide), in a background worker */
(function () {
  const ROOT = new URL("..", document.currentScript.src).href;   // the site root, wherever it is hosted
  const getJSON = async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error("Couldn't load " + u.replace(ROOT, "") + " (" + r.status + ")");
    return r.json();
  };
  const probs = {};
  let worker = null, seq = 0;
  const waiting = {};
  function py(call) {
    if (!worker) {
      worker = new Worker(ROOT + "py/worker.js", { type: "module" });
      worker.onmessage = (e) => {
        const w = waiting[e.data.id]; if (!w) return;
        delete waiting[e.data.id];
        e.data.ok ? w.res(e.data.value) : w.rej(new Error(e.data.error));
      };
      worker.onerror = (e) => {
        Object.values(waiting).forEach((w) => w.rej(new Error("Python couldn't start in this browser: " + (e.message || "unknown error"))));
        worker = null;
      };
      window.dispatchEvent(new CustomEvent("lab-python", { detail: "loading" }));
    }
    return new Promise((res, rej) => { const id = ++seq; waiting[id] = { res, rej }; worker.postMessage(Object.assign({ id }, call)); });
  }
  const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]") || []; } catch (e) { return []; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  let tutorSolved = [];
  window.labSite = {
    root: ROOT,
    seen(id) { const a = jget("lab-seen"); if (!a.includes(id)) { a.push(id); jset("lab-seen", a); } try { localStorage.setItem("lab-last", String(id)); } catch (e) { /* ok */ } },
    setSolved(id, on) { let a = jget("lab-solved").filter((x) => x !== id); if (on) a.push(id); jset("lab-solved", a); return on || tutorSolved.includes(id); },
    isSolved(id) { return jget("lab-solved").includes(id) || tutorSolved.includes(id); },
    byTutor(id) { return tutorSolved.includes(id); },
  };
  window.labWarmPython = () => py({ fn: "ping" }).catch(() => {});

  // An old or mistyped link like #/p/999 would leave an empty page: drop it, so the lab opens its first problem
  const fixHash = () => { const m = location.hash.match(/^#\/p\/(\d+)/); if (m && !(+m[1] >= 1 && +m[1] <= 150)) history.replaceState(null, "", location.pathname + location.search); };
  fixHash();
  window.addEventListener("hashchange", fixHash);

  // Esc goes up a level, like on the other pages: from a problem to its pattern page
  // (first it just closes the problem list on a phone, and it never fires while you type)
  let slugOf = {};
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) return;
    if (document.body.classList.contains("focus")) return;   // app.js: Esc leaves focus mode first
    const scrim = document.getElementById("sideScrim");
    if (scrim && !scrim.hidden) { scrim.click(); return; }
    const m = location.hash.match(/#\/p\/(\d+)/), slug = m && slugOf[+m[1]];
    location.href = ROOT + (slug ? "pattern/" + slug + "/" : "#roadmap");
  });

  window.labApi = async function (u) {
    const url = new URL(u, "http://x");
    const parts = url.pathname.split("/").filter(Boolean);     // ["api", ...]
    if (parts[1] === "problems") {
      try { tutorSolved = (await getJSON(ROOT + "data/progress.json")).solved || []; } catch (e) { tutorSolved = []; }
      const list = await getJSON(ROOT + "data/problems.json");
      list.forEach((r) => (slugOf[r.id] = r.pslug));
      return list;
    }
    if (parts[1] === "problem") {
      const p = await getJSON(ROOT + "data/problem/" + parts[2] + ".json");
      probs[p.id] = p;
      p.solved = window.labSite.isSolved(p.id);
      return p;
    }
    if (parts[1] === "trace") {
      const pid = +url.searchParams.get("pid"), a = +url.searchParams.get("a"), input = url.searchParams.get("input") || "";
      const p = probs[pid];
      const sc = p && p.scenarios && p.scenarios.find((s) => s.text === input);
      if (sc) {
        const t = await getJSON(ROOT + "data/trace/" + pid + "/" + a + "-" + sc.id + ".json");
        if (t.error) throw new Error(t.error);
        return t;
      }
      const er = document.querySelector("#inputs .err");
      const first = !worker;
      if (first && er) er.innerHTML = '<span class="pyload">Starting Python in this tab (first time only, a few seconds)…</span>';
      try { return await py({ fn: "trace", pid, a, input }); }
      finally { const l = document.querySelector("#inputs .pyload"); if (l) l.remove(); }
    }
    if (parts[1] === "race") return py({ fn: "race", pid: +parts[2], input: url.searchParams.get("input") });
    throw new Error("not found");
  };
})();
