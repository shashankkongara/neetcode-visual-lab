/* Real Python in the browser tab (Pyodide). Loads once, then answers trace calls. */
import { loadPyodide } from "./pyodide/pyodide.mjs";

const ready = (async () => {
  const py = await loadPyodide({ indexURL: new URL("./pyodide/", import.meta.url).href, env: { PYTHONHASHSEED: "0" } })   // sets keep one order, like the ready-made steps;
  const zip = await (await fetch(new URL("./lab.zip", import.meta.url))).arrayBuffer();
  py.unpackArchive(zip, "zip", { extractDir: "/" });
  py.runPython(`
import sys, json
sys.path.insert(0, "/nc/visual-lab")
from engine import api

def _lab_call(fn, pid, a, text):
    try:
        if fn == "trace":
            return json.dumps({"ok": True, "value": api.pack(api.trace(pid, a, text or ""))})
        if fn == "race":
            return json.dumps({"ok": True, "value": api.race(pid, text)})
        return json.dumps({"ok": True, "value": "pong"})
    except api.InputError as e:
        return json.dumps({"ok": False, "error": str(e)})
    except RecursionError:
        return json.dumps({"ok": False, "error": "That input makes the code call itself too deeply for the browser. Try a smaller input."})
    except Exception as e:
        return json.dumps({"ok": False, "error": "Something went wrong: %s" % e})
`);
  return py;
})();

self.onmessage = async (e) => {
  const m = e.data;
  try {
    const py = await ready;
    const out = JSON.parse(py.globals.get("_lab_call")(m.fn, m.pid || 0, m.a || 0, m.input == null ? null : m.input));
    self.postMessage(Object.assign({ id: m.id }, out));
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: "Python couldn't start in this browser: " + (err && err.message || err) });
  }
};
