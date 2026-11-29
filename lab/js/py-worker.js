/* NetHunt Lab - Python runtime (Pyodide) in a Web Worker so the page never freezes.
 * Protocol (main -> worker): {type:'init'} | {type:'run', id, code, ns, reset, check, prelude}
 *                            | {type:'syntax', id, code} | {type:'resetns', ns}
 * (worker -> main): status | ready | stdout | stderr | viz | result | syntax | fatal
 */
const PYODIDE_VERSION = "314.0.8";
const INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
let pyodide = null;
self._nh_current = 0;
let ready = null;

self._nh_post = (kind, a, b) => {
  if (kind === "viz") self.postMessage({ type: "viz", name: String(a), csv: String(b) });
  else self.postMessage({ type: kind, id: self._nh_current, text: String(a) });
};

const PY_RUNTIME = String.raw`
import sys, io, os, json, base64, traceback, warnings
os.environ["MPLBACKEND"] = "Agg"
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from js import _nh_post
warnings.filterwarnings("ignore", message=".*non-interactive.*")
pd.set_option("display.width", 100)
pd.set_option("display.max_columns", 12)
plt.rcParams.update({"figure.dpi": 100, "savefig.dpi": 100})
plt.show = lambda *a, **k: None          # figures are captured after each run

_NS = {}

class _Tee(io.TextIOBase):
    def __init__(self, kind):
        self.kind, self.buf = kind, io.StringIO()
    def write(self, s):
        if s:
            self.buf.write(s)
            _nh_post(self.kind, s)
        return len(s)
    def flush(self):
        pass

def _make_ns(key):
    ns = {"__name__": "__main__", "_viz_sent": 0}
    def show_in_visualizer(df, name="My results"):
        """Send a DataFrame to the NetHunt Lab Visualizer tab."""
        if not isinstance(df, pd.DataFrame):
            if isinstance(df, pd.Series):
                df = df.reset_index()
            else:
                raise TypeError("show_in_visualizer() needs a pandas DataFrame (or Series)")
        if len(df) > 200_000:
            raise ValueError("That DataFrame is very large - filter or aggregate it to < 200,000 rows first")
        _nh_post("viz", str(name), df.to_csv(index=False))
        ns["_viz_sent"] = ns.get("_viz_sent", 0) + 1
        print(f"[NetHunt Lab] Sent {len(df):,} rows to the Visualizer as '{name}'. Open the Visualizer tab to see them.")
    ns["show_in_visualizer"] = show_in_visualizer
    _NS[key] = ns
    return ns

def _error_info(e, filename):
    info = {"type": type(e).__name__, "msg": str(e), "lineno": None}
    if isinstance(e, SyntaxError) and (e.filename == filename):
        info["lineno"] = e.lineno
        info["offset"] = e.offset
        info["msg"] = e.msg
        info["tb"] = "".join(traceback.format_exception_only(type(e), e))
        return info
    frames = traceback.extract_tb(e.__traceback__)
    start = next((i for i, f in enumerate(frames) if f.filename == filename), None)
    user = [f for f in frames if f.filename == filename]
    if user:
        info["lineno"] = user[-1].lineno
    kept = frames[start:] if start is not None else frames
    tb = "Traceback (most recent call last):\n" + "".join(traceback.format_list(kept))
    tb += "".join(traceback.format_exception_only(type(e), e))
    info["tb"] = tb
    if isinstance(e, KeyError):
        info["msg"] = repr(e.args[0]) if e.args else ""
    return info

def _nh_run(code, key, reset, check, prelude):
    ns = _NS.get(key) if (key in _NS and not reset) else _make_ns(key)
    plt.close("all")
    out, err = _Tee("stdout"), _Tee("stderr")
    old = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    res = {"ok": True, "figures": [], "check": None}
    try:
        exec(compile(code, "<editor>", "exec"), ns)
    except BaseException as e:
        res["ok"] = False
        res["error"] = _error_info(e, "<editor>")
    finally:
        sys.stdout, sys.stderr = old
    ns["_stdout"] = out.buf.getvalue()
    if check:   # NB: a JS null arrives as pyodide's jsnull, so test truthiness
        if not res["ok"]:
            res["check"] = {"passed": False, "msg": "Your code raised an error, so it can't be checked yet. Fix the error first."}
        else:
            ns["_shown_figs"] = []
            try:
                exec(compile(prelude + "\n" + check, "<check>", "exec"), ns)
                res["check"] = {"passed": True, "msg": "All checks passed."}
            except AssertionError as e:
                res["check"] = {"passed": False, "msg": str(e) or "Not quite - compare your result with the task."}
            except Exception as e:
                res["check"] = {"passed": False, "msg": f"The checker couldn't evaluate your answer ({type(e).__name__}: {e}). Make sure your variables have the expected type."}
    for n in plt.get_fignums():
        fig = plt.figure(n)
        b = io.BytesIO()
        try:
            fig.savefig(b, format="png", bbox_inches="tight")
            res["figures"].append(base64.b64encode(b.getvalue()).decode())
        except Exception as e:
            res["figures_error"] = str(e)
    plt.close("all")
    return json.dumps(res, default=str)

def _nh_syntax(code):
    try:
        compile(code, "<editor>", "exec")
        return json.dumps({"ok": True})
    except SyntaxError as e:
        return json.dumps({"ok": False, "error": {"type": type(e).__name__, "msg": e.msg, "lineno": e.lineno, "offset": e.offset}})

def _nh_reset(key):
    _NS.pop(key, None)
`;

async function init() {
  const post = (stage, msg) => self.postMessage({ type: "status", stage, msg });
  post("loading", "Downloading Python runtime…");
  const { loadPyodide } = await import(INDEX_URL + "pyodide.mjs");   // module worker (Pyodide 314+)
  pyodide = await loadPyodide({ indexURL: INDEX_URL });
  post("loading", "Loading pandas, NumPy and matplotlib…");
  await pyodide.loadPackage(["numpy", "pandas", "matplotlib"]);
  post("loading", "Loading sample network logs…");
  for (const f of ["conn.csv", "dns.csv"]) {
    const r = await fetch(new URL(`../data/${f}`, self.location.href));
    if (!r.ok) throw new Error(`Could not fetch ${f} (${r.status})`);
    pyodide.FS.writeFile(f, new Uint8Array(await r.arrayBuffer()));
  }
  await pyodide.runPythonAsync(PY_RUNTIME);
  self.postMessage({ type: "ready", version: pyodide.version, python: pyodide.runPython("import sys; sys.version.split()[0]") });
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      if (!ready) ready = init();
      await ready;
      return;
    }
    await ready;
    if (m.type === "run") {
      self._nh_current = m.id;
      try { await pyodide.loadPackagesFromImports(m.code); } catch (e) { /* unknown module -> ImportError explains */ }
      const fn = pyodide.globals.get("_nh_run");
      const out = fn(m.code, m.ns || "default", !!m.reset, m.check || "", m.prelude || "");
      fn.destroy();
      self.postMessage({ type: "result", id: m.id, ...JSON.parse(out) });
    } else if (m.type === "syntax") {
      const fn = pyodide.globals.get("_nh_syntax");
      const out = fn(m.code); fn.destroy();
      self.postMessage({ type: "syntax", id: m.id, ...JSON.parse(out) });
    } else if (m.type === "resetns") {
      const fn = pyodide.globals.get("_nh_reset"); fn(m.ns); fn.destroy();
    } else if (m.type === "files") {
      const files = pyodide.FS.readdir(".").filter((f) => !f.startsWith("."));
      self.postMessage({ type: "files", id: m.id, files });
    } else if (m.type === "upload") {
      pyodide.FS.writeFile(m.name, new Uint8Array(m.bytes));
      self.postMessage({ type: "uploaded", id: m.id, name: m.name });
    }
  } catch (e) {
    self.postMessage({ type: "fatal", id: m.id, error: String(e && e.message || e) });
  }
};
