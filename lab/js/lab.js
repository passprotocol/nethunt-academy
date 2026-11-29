/* NetHunt Lab - Python client, friendly error explanations, and the CodeEditor widget. */
(function () {
  "use strict";
  const NH = (window.NH = window.NH || {});

  // ------------------------------------------------------------ Python client
  class PyClient {
    constructor() {
      this.listeners = {};
      this.pending = new Map();
      this.seq = 0;
      this.status = "idle";
      this.queue = Promise.resolve();
    }
    on(evt, fn) { (this.listeners[evt] = this.listeners[evt] || []).push(fn); }
    emit(evt, data) { (this.listeners[evt] || []).forEach((f) => f(data)); }
    start() {
      if (this.worker) return this.readyPromise;
      this.worker = new Worker("js/py-worker.js", { type: "module" });
      this.setStatus("loading", "Starting Python…");
      this.readyPromise = new Promise((resolve, reject) => { this._resolveReady = resolve; this._rejectReady = reject; });
      this.worker.onmessage = (e) => this.handle(e.data);
      this.worker.onerror = (e) => { this.setStatus("error", "Python failed to start: " + (e.message || "worker error")); };
      this.worker.postMessage({ type: "init" });
      return this.readyPromise;
    }
    setStatus(s, msg) { this.status = s; this.statusMsg = msg; this.emit("status", { status: s, msg }); }
    handle(m) {
      if (m.type === "status") return this.setStatus("loading", m.msg);
      if (m.type === "ready") { this.version = m; this.setStatus("ready", `Python ${m.python} ready`); this._resolveReady(); return; }
      if (m.type === "viz") { this.emit("viz", m); return; }
      if (m.type === "fatal" && !m.id) { this.setStatus("error", m.error); this._rejectReady(new Error(m.error)); return; }
      const p = this.pending.get(m.id);
      if (!p) { if (m.type === "fatal") this.setStatus("error", m.error); return; }
      if (m.type === "stdout" || m.type === "stderr") { p.onStream && p.onStream(m.type, m.text); return; }
      this.pending.delete(m.id);
      if (m.type === "fatal") p.reject(new Error(m.error)); else p.resolve(m);
    }
    request(msg, onStream) {
      const id = ++this.seq;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject, onStream });
        this.worker.postMessage({ ...msg, id });
      });
    }
    async run(code, opts = {}) {
      await this.start();
      const job = this.queue.then(() => {
        this.setStatus("busy", "Running…");
        return this.request({ type: "run", code, ns: opts.ns, reset: opts.reset, check: opts.check ?? null,
          prelude: (window.NETHUNT_CONTENT || {}).checkPrelude || "" }, opts.onStream)
          .finally(() => this.setStatus("ready", `Python ${this.version.python} ready`));
      });
      this.queue = job.catch(() => {});
      return job;
    }
    async syntax(code) {
      if (this.status !== "ready") return null;
      return this.request({ type: "syntax", code });
    }
    resetNs(ns) { if (this.worker) this.worker.postMessage({ type: "resetns", ns }); }
    restart() {
      // Hard stop: terminate the worker (e.g. infinite loop) and start a fresh one.
      if (this.worker) this.worker.terminate();
      this.pending.forEach((p) => p.reject(new Error("Python was restarted")));
      this.pending.clear();
      this.worker = null; this.queue = Promise.resolve();
      NH.ranExamples = {};
      return this.start();
    }
  }
  NH.py = new PyClient();
  NH.ranExamples = {};

  // ------------------------------------------------------ friendly explanations
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  NH.esc = esc;

  NH.explainError = function (err) {
    const t = err.type, msg = err.msg || "";
    if (/'_{3,}'/.test(msg)) return "You still have a <code>___</code> blank in your code. Replace every <code>___</code> with the missing piece (the worked example linked above the editor shows exactly what goes there), then run again.";
    if (/ellipsis/i.test(msg)) return "You still have a <code>...</code> placeholder in your code. Replace every <code>...</code> with real code before running.";
    switch (t) {
      case "NameError": {
        const name = (msg.match(/name '([^']+)'/) || [])[1];
        if (name && /^_{2,}$/.test(name)) return "You still have a <code>___</code> blank in your code. Replace every <code>___</code> with the missing piece (look back at the worked example linked above the editor), then run again.";
        let s = `Python doesn't know anything called <code>${esc(name || "?")}</code>. Either it is misspelled (names are case-sensitive: <code>df</code> ≠ <code>DF</code>), or the line that creates it hasn't run yet.`;
        if (name === "pd") s += " Add <code>import pandas as pd</code> at the top.";
        else if (name === "np") s += " Add <code>import numpy as np</code> at the top.";
        else if (name === "plt") s += " Add <code>import matplotlib.pyplot as plt</code> at the top.";
        else if (name === "df") s += " Load the data first, e.g. <code>df = pd.read_csv(\"conn.csv\")</code>.";
        if (/Did you mean/.test(msg)) s += ` Python's suggestion: <em>${esc(msg.split("Did you mean:")[1] || "")}</em>`;
        return s;
      }
      case "KeyError":
        return `The key or column <code>${esc(msg)}</code> doesn't exist. For a DataFrame, print <code>df.columns</code> and copy the exact name. For a dictionary, print <code>d.keys()</code>. Watch for typos, capital letters and stray spaces.`;
      case "IndentationError": case "TabError":
        return "Python uses indentation (spaces at the start of a line) to group code. After a line ending in <code>:</code> (if/for/def/with) the next lines must be indented by 4 spaces. Lines in the same block must line up exactly. Don't mix tabs and spaces.";
      case "SyntaxError":
        if (/was never closed|unterminated|EOF/.test(msg)) return "Something was opened but never closed: a bracket <code>( [ {</code> or a quote <code>\"</code>. Check the highlighted line and the line above it.";
        if (/expected ':'/.test(msg)) return "Lines that start a block (<code>if</code>, <code>for</code>, <code>def</code>, <code>with</code>) must end with a colon <code>:</code>.";
        if (/invalid syntax\. Maybe you meant '=='/.test(msg) || /cannot assign/.test(msg)) return "Use <code>==</code> to compare and <code>=</code> to assign. Inside <code>df[...]</code> filters you almost always want <code>==</code>.";
        return "Python couldn't read this line: the grammar is off. Look for a missing comma, colon, bracket or quote on (or just before) the highlighted line.";
      case "TypeError":
        if (/can only concatenate str/.test(msg) || /must be str, not/.test(msg)) return "You're joining text with a number. Convert the number with <code>str(x)</code>, or use an f-string: <code>f\"total {x}\"</code>.";
        if (/unsupported operand/.test(msg)) return "This math operator doesn't work between these two types (e.g. text + number, or a list − a number). Check each value's type with <code>type(x)</code>. CSV values read with the <code>csv</code> module are strings: convert with <code>int()</code>/<code>float()</code>.";
        if (/NoneType/.test(msg)) return "Something is <code>None</code>. Usually a function forgot to <code>return</code> a value, or a method like <code>list.sort()</code> changed the list in place and returned None.";
        if (/not callable/.test(msg)) return "You put <code>()</code> after something that isn't a function, such as <code>df.shape()</code> (use <code>df.shape</code>) or a variable that shadows a function name.";
        if (/not subscriptable/.test(msg)) return "You used <code>[ ]</code> on something that can't be indexed. Check that the variable holds the list/dict/DataFrame you think it does.";
        if (/missing \d+ required positional argument|takes \d+ positional/.test(msg)) return "The function was called with the wrong number of arguments. Compare your call with the function's definition.";
        return "An operation got a value of the wrong type. Print the values involved, and their <code>type()</code>, just before the highlighted line.";
      case "AttributeError":
        if (/'DataFrame' object has no attribute/.test(msg)) return "That isn't a DataFrame method or column. Misspelled column? Use <code>df[\"column\"]</code> (brackets), and check <code>df.columns</code>.";
        if (/'Series' object has no attribute 'dt'|Can only use .dt accessor/.test(msg)) return "<code>.dt</code> only works on datetime columns. Load with <code>parse_dates=[\"ts\"]</code> or convert with <code>pd.to_datetime(df[\"ts\"])</code>.";
        if (/'str' object has no attribute/.test(msg)) return "You called a method on a piece of text that strings don't have. For a whole pandas column, use the <code>.str</code> accessor, e.g. <code>df[\"dst_ip\"].str.startswith(\"10.\")</code>.";
        return "That object doesn't have the attribute or method you asked for. Check the spelling and the object's type with <code>type(x)</code>.";
      case "ValueError":
        if (/truth value of a (Series|DataFrame) is ambiguous/.test(msg)) return "In pandas filters use <code>&amp;</code> (and), <code>|</code> (or), <code>~</code> (not) instead of <code>and</code>/<code>or</code>/<code>not</code>, and wrap each condition in parentheses: <code>df[(a &gt; 1) &amp; (b == 2)]</code>.";
        if (/invalid literal for int/.test(msg)) return "You tried to turn text that isn't a whole number into an <code>int</code>. Print the value first; it might be empty, a header, or a decimal (use <code>float()</code>).";
        return "The value has the right type but an unacceptable content. Read the message, then print the value that caused it.";
      case "FileNotFoundError":
        return "That file isn't in the lab's file system. Available files are <code>conn.csv</code> and <code>dns.csv</code> (plus anything you upload in the Playground). Check the spelling.";
      case "ZeroDivisionError": return "You divided by zero. Guard against it (e.g. only divide when the count is &gt; 0).";
      case "IndexError": return "You asked for a position that doesn't exist, e.g. <code>items[10]</code> on a 5-item list. Remember indexes start at 0. For pandas, use <code>.iloc[0]</code> and make sure the result isn't empty.";
      case "ModuleNotFoundError": case "ImportError": return "That library isn't available in the browser lab. This course needs only <code>pandas</code>, <code>numpy</code>, <code>matplotlib</code> and the standard library.";
      case "MemoryError": return "The browser ran out of memory. Work on a filtered or aggregated DataFrame instead of copying the whole data many times.";
      case "RecursionError": return "A function keeps calling itself without stopping. Check its stopping condition.";
      default: return "Read the last line of the traceback (the error type and message), then look at the highlighted line in your code.";
    }
  };

  // ---------------------------------------------------------------- CodeEditor
  NH.cmTheme = () => (document.documentElement.dataset.theme === "dark" ? "material-darker" : "default");

  class CodeEditor {
    /**
     * opts: { code, starter, ns, check, storageKey, onPass, compact, liveSyntax, hints, title }
     */
    constructor(host, opts) {
      this.opts = opts;
      this.host = host;
      this.hintIdx = 0;
      host.classList.add("nh-editor");
      host.innerHTML = `
        <div class="ed-wrap"></div>
        <div class="ed-toolbar">
          <button class="btn primary run" title="Run (Ctrl/Cmd+Enter)"><span class="i">▶</span> Run</button>
          ${opts.check ? '<button class="btn check" title="Run and auto-grade"><span class="i">✓</span> Check</button>' : ""}
          ${opts.hints && opts.hints.length ? `<button class="btn hint"><span class="i">💡</span> Hint <span class="hint-count">0/${opts.hints.length}</span></button>` : ""}
          <button class="btn ghost reset" title="Restore the starter code and clear variables"><span class="i">↺</span> Reset</button>
          <button class="btn danger stop" hidden title="Stop a long-running program (restarts Python)"><span class="i">■</span> Stop</button>
          <span class="ed-status" aria-live="polite"></span>
          <span class="spacer"></span>
          <span class="kbd-hint">Ctrl+Enter to run</span>
        </div>
        <div class="ed-hints"></div>
        <div class="ed-out" hidden>
          <div class="out-banner" hidden></div>
          <pre class="out-text"></pre>
          <div class="out-error" hidden></div>
          <div class="out-figs"></div>
        </div>`;
      const saved = opts.storageKey ? localStorage.getItem(opts.storageKey) : null;
      this.cm = CodeMirror(host.querySelector(".ed-wrap"), {
        value: saved ?? opts.code, mode: "python", theme: NH.cmTheme(), lineNumbers: true, indentUnit: 4,
        tabSize: 4, matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true, viewportMargin: Infinity,
        gutters: ["CodeMirror-linenumbers", "nh-err-gutter"],
        extraKeys: {
          "Ctrl-Enter": () => this.run(false), "Cmd-Enter": () => this.run(false),
          "Shift-Enter": () => this.run(!!opts.check),
          Tab: (cm) => cm.somethingSelected() ? cm.indentSelection("add") : cm.replaceSelection("    ", "end"),
          "Ctrl-/": "toggleComment", "Cmd-/": "toggleComment",
        },
      });
      NH.editors.add(this);
      this.cm.on("change", () => {
        this.clearErrorMark();
        if (opts.storageKey) { clearTimeout(this._save); this._save = setTimeout(() => localStorage.setItem(opts.storageKey, this.cm.getValue()), 400); }
        if (opts.liveSyntax !== false) { clearTimeout(this._syn); this._syn = setTimeout(() => this.liveSyntax(), 700); }
      });
      host.querySelector(".run").onclick = () => this.run(false);
      const cb = host.querySelector(".check"); if (cb) cb.onclick = () => this.run(true);
      const hb = host.querySelector(".hint"); if (hb) hb.onclick = () => this.nextHint();
      host.querySelector(".reset").onclick = () => this.reset();
      host.querySelector(".stop").onclick = () => { this.setStatus("Restarting Python…", "busy"); NH.py.restart(); };
      this.out = host.querySelector(".ed-out");
    }
    setTheme() { this.cm.setOption("theme", NH.cmTheme()); }
    refresh() { this.cm.refresh(); }
    clearErrorMark() {
      if (this.errLine != null) {
        this.cm.removeLineClass(this.errLine, "background", "cm-nh-error-line");
        this.cm.clearGutter("nh-err-gutter");
        this.errLine = null;
      }
      if (this.synWidget) { this.synWidget.clear(); this.synWidget = null; }
    }
    markError(lineno, msg, live) {
      if (!lineno) return;
      const ln = Math.min(Math.max(lineno - 1, 0), this.cm.lineCount() - 1);
      this.clearErrorMark();
      this.errLine = ln;
      this.cm.addLineClass(ln, "background", "cm-nh-error-line");
      const g = document.createElement("span");
      g.className = "nh-err-marker"; g.textContent = "●"; g.title = msg;
      this.cm.setGutterMarker(ln, "nh-err-gutter", g);
      if (live) {
        const w = document.createElement("div");
        w.className = "nh-live-syntax";
        w.textContent = `⚠ ${msg} (line ${lineno})`;
        this.synWidget = this.cm.addLineWidget(ln, w, { above: false });
      }
    }
    async liveSyntax() {
      const code = this.cm.getValue();
      if (!code.trim() || NH.py.status !== "ready") return;
      try {
        const r = await NH.py.syntax(code);
        if (!r || code !== this.cm.getValue()) return;
        if (!r.ok) this.markError(r.error.lineno, `${r.error.type}: ${r.error.msg}`, true);
      } catch (e) { /* ignore */ }
    }
    nextHint() {
      const hints = this.opts.hints || [];
      if (this.hintIdx >= hints.length) return;
      const box = this.host.querySelector(".ed-hints");
      const d = document.createElement("div");
      d.className = "hint-item";
      d.innerHTML = `<strong>Hint ${this.hintIdx + 1}:</strong> ${hints[this.hintIdx]}`;
      box.appendChild(d);
      this.hintIdx++;
      this.host.querySelector(".hint-count").textContent = `${this.hintIdx}/${hints.length}`;
      if (this.hintIdx >= hints.length) this.host.querySelector(".hint").disabled = true;
    }
    reset() {
      this.cm.setValue(this.opts.starter ?? this.opts.code);
      if (this.opts.storageKey) localStorage.removeItem(this.opts.storageKey);
      NH.py.resetNs(this.opts.ns);
      if (this.opts.onReset) this.opts.onReset();
      this.out.hidden = true;
      this.clearErrorMark();
    }
    setStatus(t, cls) { const s = this.host.querySelector(".ed-status"); s.textContent = t; s.className = "ed-status " + (cls || ""); }
    async run(withCheck) {
      const code = this.cm.getValue();
      this.clearErrorMark();
      const out = this.out, text = out.querySelector(".out-text"), errBox = out.querySelector(".out-error"),
        figs = out.querySelector(".out-figs"), banner = out.querySelector(".out-banner");
      out.hidden = false; text.textContent = ""; text.hidden = false; errBox.hidden = true; errBox.innerHTML = ""; figs.innerHTML = ""; banner.hidden = true;
      text.classList.remove("empty");
      const buttons = this.host.querySelectorAll(".ed-toolbar .btn:not(.stop)"); buttons.forEach((b) => (b.disabled = true));
      const stopBtn = this.host.querySelector(".stop"); stopBtn.hidden = false;
      this.setStatus(NH.py.status === "ready" ? "Running…" : "Waiting for Python to load…", "busy");
      const t0 = performance.now();
      let lines = 0;
      try {
        if (this.opts.beforeRun) await this.opts.beforeRun();
        const r = await NH.py.run(code, {
          ns: this.opts.ns, check: withCheck ? this.opts.check : null,
          onStream: (kind, s) => {
            if (lines > 3000) return;
            lines += (s.match(/\n/g) || []).length;
            const span = document.createElement("span");
            if (kind === "stderr") span.className = "stderr";
            span.textContent = lines > 3000 ? s + "\n… output truncated (over 3,000 lines) …\n" : s;
            text.appendChild(span);
          },
        });
        const ms = Math.round(performance.now() - t0);
        text.hidden = false;
        if (!text.textContent) { if (r.ok) { text.textContent = "(no printed output)"; text.classList.add("empty"); } else text.hidden = true; }
        (r.figures || []).forEach((b64, i) => {
          const img = new Image(); img.src = "data:image/png;base64," + b64; img.alt = `Figure ${i + 1}`; img.className = "fig";
          figs.appendChild(img);
        });
        if (!r.ok) {
          const e = r.error;
          this.markError(e.lineno, `${e.type}: ${e.msg}`);
          errBox.hidden = false;
          errBox.innerHTML = `
            <div class="err-head"><span class="err-type">${esc(e.type)}</span>${e.lineno ? `<span class="err-line">line ${e.lineno}</span>` : ""}
              <span class="err-msg">${esc(e.msg)}</span></div>
            <div class="err-explain"><strong>What this means:</strong> ${NH.explainError(e)}</div>
            <details ${e.type === "SyntaxError" || e.type === "IndentationError" ? "" : ""}><summary>Full Python traceback</summary><pre>${esc(e.tb || "")}</pre></details>`;
          this.setStatus(`Error after ${ms} ms`, "err");
        } else this.setStatus(`Done in ${ms} ms`, "ok");
        if (r.check) {
          banner.hidden = false;
          banner.className = "out-banner " + (r.check.passed ? "pass" : "fail");
          banner.innerHTML = r.check.passed ? `<strong>✓ Correct!</strong> ${esc(r.check.msg)} Progress saved.` : `<strong>✗ Not yet.</strong> ${esc(r.check.msg)}`;
          if (r.check.passed && this.opts.onPass) this.opts.onPass();
        }
        if (this.opts.afterRun) this.opts.afterRun(r);
      } catch (e) {
        errBox.hidden = false;
        errBox.innerHTML = `<div class="err-head"><span class="err-type">Lab error</span><span class="err-msg">${esc(e.message)}</span></div>
          <div class="err-explain">The Python runtime could not run your code. If it was stuck in a loop, it has been restarted. Otherwise check your internet connection (the runtime loads from a CDN) and try again.</div>`;
        this.setStatus("Failed", "err");
      } finally {
        buttons.forEach((b) => (b.disabled = false)); stopBtn.hidden = true;
        const hb = this.host.querySelector(".hint"); if (hb && this.hintIdx >= (this.opts.hints || []).length) hb.disabled = true;
      }
    }
  }
  NH.editors = new Set();
  NH.CodeEditor = CodeEditor;
})();
