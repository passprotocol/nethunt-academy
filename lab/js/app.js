/* NetHunt Lab - app shell: routing, lessons, exercises, quizzes, progress, theme. */
(function () {
  "use strict";
  const NH = window.NH;
  const C = window.NETHUNT_CONTENT;
  const esc = NH.esc;
  const main = document.getElementById("main");
  const MODS = C.modules;
  const LEVEL = { 1: ["★☆☆", "Warm-up"], 2: ["★★☆", "Practice"], 3: ["★★★", "Challenge"] };

  // ------------------------------------------------------------- progress
  const P = {
    key: "nethunt.progress.v1",
    load() { try { return JSON.parse(localStorage.getItem(this.key)) || { ex: {}, quiz: {} }; } catch (e) { return { ex: {}, quiz: {} }; } },
    save(p) { localStorage.setItem(this.key, JSON.stringify(p)); renderNav(); },
    passEx(id) { const p = this.load(); if (!p.ex[id]) { p.ex[id] = { passed: true, at: new Date().toISOString() }; this.save(p); } },
    quiz(m, q, choice) { const p = this.load(); p.quiz[m] = p.quiz[m] || {}; p.quiz[m][q] = choice; this.save(p); },
    modStats(m) {
      const p = this.load(); const mod = MODS[m];
      const done = mod.exercises.filter((e) => p.ex[e.id]).length;
      const qd = mod.quiz.filter((q, i) => (p.quiz[m] || {})[i] === q.answer).length;
      return { done, total: mod.exercises.length, qd, qt: mod.quiz.length };
    },
    reset() { localStorage.removeItem(this.key); Object.keys(localStorage).filter((k) => k.startsWith("nethunt.code.")).forEach((k) => localStorage.removeItem(k)); renderNav(); },
  };
  NH.progress = P;

  // ---------------------------------------------------------------- toast
  NH.toast = function (html, ms = 6000) {
    const t = document.createElement("div"); t.className = "toast"; t.innerHTML = html;
    document.getElementById("toasts").appendChild(t);
    setTimeout(() => t.classList.add("show"), 10);
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 400); }, ms);
  };

  // ---------------------------------------------------------------- theme
  function setTheme(t) {
    document.documentElement.dataset.theme = t; localStorage.setItem("nethunt.theme", t);
    document.getElementById("theme-btn").textContent = t === "dark" ? "☀️" : "🌙";
    NH.editors.forEach((e) => e.setTheme());
    NH.viz.retheme();
  }
  document.getElementById("theme-btn").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

  // ------------------------------------------------------------ py status
  const pill = document.getElementById("py-pill");
  NH.py.on("status", ({ status, msg }) => { pill.className = "pill " + status; pill.querySelector(".t").textContent = msg; });
  NH.py.on("viz", (m) => NH.viz.addDataset(m.name, m.csv, "python"));
  pill.onclick = () => { if (NH.py.status === "error") NH.py.restart(); else NH.py.start(); };

  // ------------------------------------------------------------------ nav
  function renderNav() {
    const nav = document.getElementById("nav-mods");
    const cur = location.hash;
    nav.innerHTML = MODS.map((m) => {
      const s = P.modStats(m.id); const pct = Math.round((100 * s.done) / s.total);
      return `<a href="#/m/${m.id}" class="${cur.startsWith(`#/m/${m.id}`) ? "active" : ""}">
        <span class="mnum ${s.done === s.total ? "done" : ""}">${s.done === s.total ? "✓" : m.id}</span>
        <span class="mtitle">${esc(m.title)}<span class="mbar"><i style="width:${pct}%"></i></span></span></a>`;
    }).join("");
    document.querySelectorAll(".nav-extra a").forEach((a) => a.classList.toggle("active", cur === a.getAttribute("href")));
    const all = MODS.reduce((a, m) => { const s = P.modStats(m.id); return [a[0] + s.done, a[1] + s.total]; }, [0, 0]);
    document.getElementById("overall").innerHTML = `<div class="ov-label">Course progress <b>${all[0]}/${all[1]}</b> practice items</div><div class="mbar big"><i style="width:${(100 * all[0]) / all[1]}%"></i></div>`;
  }

  // ---------------------------------------------------------------- pages
  function home() {
    const cards = MODS.map((m) => {
      const s = P.modStats(m.id);
      return `<a class="mod-card card" href="#/m/${m.id}">
        <div class="mc-top"><span class="mc-num">Module ${m.id}</span>${s.done === s.total ? '<span class="badge ok">Complete</span>' : s.done ? `<span class="badge">${s.done}/${s.total}</span>` : ""}</div>
        <div class="mc-title">${esc(m.title)}</div>
        <div class="mc-meta">${m.examples.length} explained examples · ${m.exercises.filter((e) => e.kind === "guided").length} guided + ${m.exercises.filter((e) => e.kind !== "guided").length} exercises · ${m.quiz.length} quiz questions</div>
        <div class="mbar"><i style="width:${(100 * s.done) / s.total}%"></i></div></a>`;
    }).join("");
    main.innerHTML = `
      <section class="hero">
        <div class="hero-text">
          <div class="eyebrow">Interactive companion to the workbook</div>
          <h1>${esc(C.product)}</h1>
          <p class="lead">${esc(C.subtitle)}. Written for absolute beginners: no programming experience needed. Write real Python (pandas, NumPy, matplotlib) right in your browser, with every example explained line by line, instant feedback on errors, auto-graded practice, and an interactive Visualizer to <em>see</em> the anomalies your scripts detect.</p>
          <div class="hero-cta"><a class="btn primary lg" href="#/m/0">Start Module 0 →</a><a class="btn lg" href="#/viz">Open the Visualizer</a><a class="btn ghost lg" href="#/playground">Playground</a></div>
        </div>
        <div class="hero-art" aria-hidden="true">${NH.heroSvg}</div>
      </section>
      <section class="how card">
        <div><b>1 · I do</b><span>Every worked example is explained <em>line by line</em> in plain English. Press <kbd>⏯ Run line by line</kbd> to run it one step at a time and see what each line does.</span></div>
        <div><b>2 · We do</b><span>Guided practice: the code is mostly written; fill in one or two <code>___</code> blanks. <kbd>Check</kbd> grades it instantly.</span></div>
        <div><b>3 · You do</b><span>Write the exercise yourself. Hints link straight back to the example lines you need. New words are in the <a href="#/glossary">Glossary</a>.</span></div>
      </section>
      <h2 class="section-title">Modules</h2>
      <div class="mod-grid">${cards}</div>
      <section class="card downloads">
        <h3>Downloads</h3>
        <p>Student workbook: <a href="downloads/NetHunt_Academy_Workbook.pdf">PDF</a> · <a href="downloads/NetHunt_Academy_Workbook.docx">Word</a> · Jupyter notebooks and data: <a href="downloads/NetHunt_Academy_Notebooks.zip">ZIP</a> · Sample data: <a href="data/conn.csv" download>conn.csv</a>, <a href="data/dns.csv" download>dns.csv</a></p>
      </section>`;
  }

  // ------------------------------------------------ worked examples (I do)
  function ensureEarlier(mod, ns, idx) {
    // Run earlier examples of this module first (like a notebook), so their variables exist.
    const ran = (NH.ranExamples[ns] = NH.ranExamples[ns] || new Set());
    return (async () => {
      for (let j = 0; j < idx; j++) if (!ran.has(j)) { await NH.py.run(mod.examples[j].code, { ns }); ran.add(j); }
    })();
  }

  function renderRunResult(box, r, streamed) {
    box.innerHTML = "";
    if (streamed) { const p = document.createElement("pre"); p.className = "st-text"; p.textContent = streamed; box.appendChild(p); }
    (r.figures || []).forEach((b64) => { const im = document.createElement("img"); im.src = "data:image/png;base64," + b64; im.alt = "chart produced by this step"; box.appendChild(im); });
    if (!r.ok && r.error) {
      const d = document.createElement("div"); d.className = "out-error";
      d.innerHTML = `<div class="err-head"><span class="err-type">${esc(r.error.type)}</span><span class="err-msg">${esc(r.error.msg)}</span></div><div class="err-explain"><strong>What this means:</strong> ${NH.explainError(r.error)}</div>`;
      box.appendChild(d);
    }
    if (!box.childNodes.length) { const p = document.createElement("div"); p.className = "st-quiet"; p.textContent = "✓ Ran. This line printed nothing; it only stored a result for later lines."; box.appendChild(p); }
  }

  function buildExample(holder, m, idx) {
    const mod = MODS[m], ex = mod.examples[idx], ns = `lesson-m${m}`;
    const wrap = document.createElement("div");
    wrap.className = "nh-ex explain-on"; wrap.id = `ex-${m}-${idx + 1}`;
    const rows = ex.steps.map((s, i) => {
      const lines = s.code.split("\n");
      const nums = lines.map((_, k) => s.start + k).join("\n");
      return `<div class="ex-step" data-i="${i}" tabindex="0" role="button" aria-label="Line ${s.start}">
        <div class="st-code"><pre class="st-ln" aria-hidden="true">${nums}</pre><pre class="cm-s-default static-code st-src"></pre></div>
        <div class="st-explain"><div class="st-label">${s.start === s.end ? `Line ${s.start}` : `Lines ${s.start}–${s.end}`}</div>${s.html}</div>
        <div class="st-out" hidden></div></div>`;
    }).join("");
    wrap.innerHTML = `
      <div class="ex-bar"><span class="ex-label">Example ${ex.num}</span><span class="ex-tag">I do · worked example</span><span class="spacer"></span>
        <button class="btn sm primary ex-run" title="Run the whole example">▶ Run</button>
        <button class="btn sm ex-step-btn" title="Run one line at a time and see what each line does">⏯ Run line by line</button>
        <button class="btn sm ghost ex-edit" title="Open the code in an editor and change it">✎ Edit &amp; run</button>
        <button class="btn sm ghost ex-toggle" aria-pressed="true" title="Show or hide the plain-English explanation next to each line">📖 Explain each line</button></div>
      <div class="ex-steps">${rows}</div>
      <div class="ex-stepbar" hidden><button class="btn sm st-prev">◀ Prev</button><span class="st-pos"></span><button class="btn sm primary st-next">Next line ▶</button><span class="st-status muted"></span><span class="spacer"></span><button class="btn sm ghost st-exit">✕ Close step-through</button></div>
      <div class="ex-editor-host" hidden></div>
      <div class="ex-expected"><div class="xp-title">What you should see</div>
        ${ex.out ? `<pre class="output">${esc(ex.out)}</pre>` : ex.figs.length ? "" : `<p class="muted"><em>Nothing is printed: this example only creates variables that later lines and examples use.</em></p>`}
        ${ex.figs.map((f) => `<img src="${f}" alt="Expected chart for Example ${ex.num}" loading="lazy">`).join("")}</div>
      <div class="ex-guide"><div class="xp-title">How to read it</div>${ex.guide}</div>`;
    wrap.querySelectorAll(".ex-step").forEach((row, i) => CodeMirror.runMode(ex.steps[i].code, "python", row.querySelector(".st-src")));
    holder.replaceWith(wrap);

    const stepEls = [...wrap.querySelectorAll(".ex-step")];
    const select = (i) => { stepEls.forEach((r, k) => r.classList.toggle("active", k === i)); };
    stepEls.forEach((r, i) => { r.onclick = () => select(i); r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(i); } }; });
    const toggle = wrap.querySelector(".ex-toggle");
    toggle.onclick = () => { const on = !wrap.classList.contains("explain-on"); wrap.classList.toggle("explain-on", on); toggle.setAttribute("aria-pressed", String(on)); };

    // ---- full run / editor
    let editor = null;
    const openEditor = () => {
      const host = wrap.querySelector(".ex-editor-host");
      if (!editor) {
        host.hidden = false;
        editor = new NH.CodeEditor(host, {
          code: ex.code, starter: ex.code, ns, storageKey: null,
          beforeRun: () => ensureEarlier(mod, ns, idx),
          afterRun: (r) => { if (r.ok) (NH.ranExamples[ns] = NH.ranExamples[ns] || new Set()).add(idx); },
          onReset: () => { NH.ranExamples[ns] = new Set(); },
        });
      }
      return editor;
    };
    wrap.querySelector(".ex-run").onclick = () => openEditor().run(false);
    wrap.querySelector(".ex-edit").onclick = () => { openEditor(); editor.cm.focus(); };

    // ---- step-through
    const bar = wrap.querySelector(".ex-stepbar");
    let cur = -1, busy = false, done = new Set();
    const show = () => {
      select(cur);
      bar.querySelector(".st-pos").textContent = `Step ${cur + 1} of ${ex.steps.length}`;
      bar.querySelector(".st-prev").disabled = cur <= 0 || busy;
      const nx = bar.querySelector(".st-next");
      nx.disabled = busy; nx.textContent = cur >= ex.steps.length - 1 ? "Finish ✓" : "Next line ▶";
      stepEls[cur].scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    const runStep = async (i) => {
      const s = ex.steps[i], outBox = stepEls[i].querySelector(".st-out");
      outBox.hidden = false;
      if (!s.run) {
        outBox.innerHTML = `<div class="st-quiet">⏸ This line starts or continues a block, so Python runs it together with the next line(s). Press <b>Next line</b>.</div>`;
        return;
      }
      if (done.has(i)) return;
      outBox.innerHTML = `<div class="st-quiet">Running…</div>`;
      let streamed = "";
      busy = true; show();
      try {
        const r = await NH.py.run(s.chunk, { ns, onStream: (k, t) => { streamed += t; } });
        renderRunResult(outBox, r, streamed);
        done.add(i);
        if (i === ex.steps.length - 1 && r.ok) (NH.ranExamples[ns] = NH.ranExamples[ns] || new Set()).add(idx);
      } catch (e) {
        outBox.innerHTML = `<div class="out-error"><div class="err-head"><span class="err-type">Lab error</span><span class="err-msg">${esc(e.message)}</span></div></div>`;
      } finally { busy = false; show(); }
    };
    const start = async () => {
      wrap.classList.add("stepping");
      bar.hidden = false; done = new Set(); cur = 0;
      stepEls.forEach((r) => { const o = r.querySelector(".st-out"); o.hidden = true; o.innerHTML = ""; });
      bar.querySelector(".st-status").textContent = NH.py.status === "ready" ? "" : "Waiting for Python to load…";
      busy = true; show();
      try {
        if (idx > 0) bar.querySelector(".st-status").textContent = "Running the earlier examples first so their variables exist…";
        await ensureEarlier(mod, ns, idx);
      } finally { bar.querySelector(".st-status").textContent = ""; busy = false; }
      await runStep(0);
    };
    wrap.querySelector(".ex-step-btn").onclick = start;
    bar.querySelector(".st-next").onclick = async () => {
      if (cur >= ex.steps.length - 1) { bar.hidden = true; wrap.classList.remove("stepping"); select(-1); NH.toast(`Example ${ex.num} finished. Now read <b>How to read it</b> below.`); return; }
      cur++; show(); await runStep(cur);
    };
    bar.querySelector(".st-prev").onclick = () => { if (cur > 0) { cur--; show(); } };
    bar.querySelector(".st-exit").onclick = () => { bar.hidden = true; wrap.classList.remove("stepping"); select(-1); };
  }

  function enhanceLessonCode(root, m) {
    root.querySelectorAll("div.nh-example").forEach((d) => { const n = +d.dataset.n; if (MODS[m].examples[n - 1]) buildExample(d, m, n - 1); });
    root.querySelectorAll("table").forEach((t) => { if (!t.parentElement.classList.contains("table-wrap")) { const w = document.createElement("div"); w.className = "table-wrap"; t.replaceWith(w); w.appendChild(t); } });
  }

  function lesson(m) {
    const mod = MODS[m]; if (!mod) return notFound();
    NH.py.start();
    const prev = MODS[m - 1], next = MODS[m + 1];
    main.innerHTML = `<article class="lesson">
      <div class="crumbs"><a href="#/">Home</a> / Module ${m}</div>
      <div class="lesson-body">${mod.html}</div>
      <section class="exercises" id="exercises">
        <h2>Practice: we do, then you do</h2>
        <p class="muted">Each skill comes in three steps. <b>I do:</b> the worked example above, explained line by line. <b>We do:</b> a guided version where you fill in one or two <code>___</code> blanks. <b>You do:</b> the full exercise on your own. Press <b>Run</b> to try your code and <b>Check</b> to auto-grade it. Your code and progress are saved in this browser.</p>
        <div id="ex-list"></div>
      </section>
      <section class="quiz card" id="quiz"><h2>Check your understanding</h2><div id="quiz-list"></div></section>
      <nav class="pager">${prev ? `<a class="btn" href="#/m/${prev.id}">← Module ${prev.id}</a>` : "<span></span>"}${next ? `<a class="btn primary" href="#/m/${next.id}">Module ${next.id}: ${esc(next.title)} →</a>` : `<a class="btn primary" href="#/report">Write your hunt report →</a>`}</nav>
    </article>`;
    const body = main.querySelector(".lesson-body");
    if (mod.videoUrl) {
      const p = document.createElement("p");
      p.className = "video-link";
      p.innerHTML = `<a href="${esc(mod.videoUrl)}" target="_blank" rel="noopener">▶ Watch the Module ${m} video</a>`;
      const h1 = body.querySelector("h1");
      if (h1) h1.insertAdjacentElement("afterend", p);
      else body.insertAdjacentElement("afterbegin", p);
    }
    enhanceLessonCode(body, m);
    const list = main.querySelector("#ex-list");
    const prog = P.load();
    const refLinks = (e) => (e.refs || []).map((r) => `<a href="#/m/${r.split(".")[0]}#ex-${r.replace(".", "-")}">Example ${r}</a>`).join(", ");
    mod.exercises.forEach((e) => {
      const guided = e.kind === "guided";
      const card = document.createElement("div"); card.className = "card exercise " + (guided ? "guided" : "independent"); card.id = e.id;
      const passed = !!prog.ex[e.id];
      const stage = guided
        ? `<div class="stage-note we"><b>We do · guided practice.</b> Most of the code is written for you. Replace each <code>___</code> blank, then press <b>Check</b>. Every blank uses something explained line by line in ${refLinks(e) || "the examples above"}.</div>`
        : `<div class="stage-note you"><b>You do · on your own.</b> <span class="ido">I do: review ${refLinks(e) || "the examples above"} first.</span> Then write the code yourself; the hints point back to the exact lines you need.</div>`;
      card.innerHTML = `<div class="ex-head"><div><span class="ex-num">${guided ? "We do · Guided practice" : "You do · Exercise"} ${e.num}</span><h3>${esc(guided ? `Warm-up for “${(mod.exercises.find((x) => x.id === e.forEx) || e).title}”` : e.title)}</h3></div>
        <div class="ex-meta">${guided ? '<span class="level guided-badge">Fill in the blanks</span>' : `<span class="level l${e.level}" title="${LEVEL[e.level][1]}">${LEVEL[e.level][0]} ${LEVEL[e.level][1]}</span>`}<span class="badge ok pass-badge" ${passed ? "" : "hidden"}>✓ Passed</span></div></div>
        ${stage}<div class="ex-prompt">${e.prompt}</div><div class="ex-editor"></div>`;
      list.appendChild(card);
      new NH.CodeEditor(card.querySelector(".ex-editor"), {
        code: e.starter, starter: e.starter, ns: "ex-" + e.id, check: e.check, hints: e.hints, storageKey: "nethunt.code." + e.id,
        onPass: () => { P.passEx(e.id); card.querySelector(".pass-badge").hidden = false; },
      });
    });
    const ql = main.querySelector("#quiz-list");
    const qp = (P.load().quiz[m]) || {};
    mod.quiz.forEach((q, i) => {
      const d = document.createElement("div"); d.className = "q";
      d.innerHTML = `<div class="q-text"><b>${i + 1}.</b> ${q.q}</div><div class="q-opts">${q.options.map((o, j) => `<button class="q-opt" data-j="${j}"><span class="q-letter">${String.fromCharCode(65 + j)}</span>${o}</button>`).join("")}</div><div class="q-why" hidden></div>`;
      const show = (j) => {
        d.querySelectorAll(".q-opt").forEach((b) => { const k = +b.dataset.j; b.classList.toggle("right", k === q.answer && j === q.answer); b.classList.toggle("wrong", k === j && j !== q.answer); });
        const w = d.querySelector(".q-why"); w.hidden = false;
        w.innerHTML = j === q.answer ? `<b>✓ Correct.</b> ${q.why}` : `<b>✗ Not quite.</b> Try another option.`;
      };
      d.querySelectorAll(".q-opt").forEach((b) => (b.onclick = () => { const j = +b.dataset.j; P.quiz(m, i, j); show(j); }));
      if (qp[i] != null) show(qp[i]);
      ql.appendChild(d);
    });
    main.querySelector(".lesson").addEventListener("click", (ev) => {
      const a = ev.target.closest("a[href^='#/m/']"); if (!a) return;
      const mm = a.getAttribute("href").match(/^#\/m\/(\d+)#(ex-[\d-]+)$/);
      if (!mm || +mm[1] !== m) return;
      const el = document.getElementById(mm[2]); if (!el) return;
      ev.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    });
    if (location.hash.includes("#", 1)) { const id = location.hash.split("#")[2]; const el = document.getElementById(id); if (el) setTimeout(() => el.scrollIntoView(), 50); }
  }

  function playground() {
    NH.py.start();
    const starter = `import pandas as pd
import matplotlib.pyplot as plt

df = pd.read_csv("conn.csv", parse_dates=["ts"])
print(df.shape)

# Try something: connections per hour for one host
host = "10.10.20.117"
s = df[df["src_ip"] == host].set_index("ts").resample("h").size()
s.plot(figsize=(9, 3), title=f"{host} connections per hour")
plt.show()

# Send any DataFrame to the Visualizer tab:
show_in_visualizer(df[df["src_ip"] == host], name=f"{host} traffic")
`;
    main.innerHTML = `<div class="page-head"><h1>Playground</h1><p class="lead">A free-form Python scratchpad with the course data loaded. Variables persist between runs until you press Reset. Files available: <span id="pg-files"><code>conn.csv</code>, <code>dns.csv</code></span>.
      <label class="btn ghost sm">⬆ Add a CSV to Python<input type="file" id="pg-up" accept=".csv,.txt,.log,.json" hidden></label></p></div>
      <div class="card"><div id="pg-ed"></div></div>`;
    new NH.CodeEditor(main.querySelector("#pg-ed"), { code: starter, starter, ns: "playground", storageKey: "nethunt.code.playground" });
    main.querySelector("#pg-up").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      await NH.py.start();
      const r = await NH.py.request({ type: "upload", name: f.name, bytes: await f.arrayBuffer() });
      NH.toast(`Uploaded <code>${esc(r.name)}</code>. Load it with <code>pd.read_csv("${esc(r.name)}")</code>.`);
      main.querySelector("#pg-files").innerHTML += `, <code>${esc(r.name)}</code>`;
    };
  }

  const REPORT = `FINDING #1: <short title, e.g. "Probable C2 beaconing from 10.10.20.117">
Hypothesis:     <H1..H5 - what you set out to test>
Host(s):        <internal IP(s)>          Counterpart: <external IP / domain / port>
First / last seen: <timestamps>
Technique:      <z-score k=?, CV threshold, rarity, rule...>
Evidence:       <numbers: counts, bytes, interval, z-score; attach chart>
Benign alternatives considered: <and why they were ruled out>
Assessment:     <Confirmed malicious / Suspicious - needs host forensics / Benign>
Confidence:     <Low / Medium / High>
Recommended actions: <isolate host, block IP/domain, pull EDR/memory, reset creds...>
Detection opportunity: <the rule you would deploy to catch this automatically>
`;
  function report() {
    const saved = localStorage.getItem("nethunt.report") || `# Hunt Report: NetHunt Academy Capstone\nAnalyst: \nDate: \n\n## Executive summary\n\n\n## Findings\n\n${REPORT}\n\n## Benign activity documented\n\n\n## Recommendations\n`;
    main.innerHTML = `<div class="page-head"><h1>Hunt report</h1><p class="lead">Module 7 capstone deliverable. Fill in one block per finding, then download it as Markdown to submit. It autosaves in this browser.</p></div>
      <div class="card report"><div class="report-bar"><button class="btn" id="rp-add">+ Add finding block</button><button class="btn primary" id="rp-dl">⬇ Download .md</button><span class="muted" id="rp-saved"></span></div>
      <textarea id="rp" spellcheck="true">${esc(saved)}</textarea></div>`;
    const ta = main.querySelector("#rp");
    ta.oninput = () => { localStorage.setItem("nethunt.report", ta.value); main.querySelector("#rp-saved").textContent = "Saved"; };
    main.querySelector("#rp-add").onclick = () => { const n = (ta.value.match(/FINDING #/g) || []).length + 1; ta.value += "\n" + REPORT.replace("#1", "#" + n); ta.oninput(); };
    main.querySelector("#rp-dl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ta.value], { type: "text/markdown" })); a.download = "nethunt_hunt_report.md"; a.click(); };
  }

  function collectCode() {
    const code = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("nethunt.code.")) code[k] = localStorage.getItem(k);
    }
    return code;
  }
  function hasSavedWork() {
    const p = P.load();
    if (Object.keys(p.ex || {}).length || Object.keys(p.quiz || {}).length) return true;
    if (localStorage.getItem("nethunt.report") != null) return true;
    return Object.keys(collectCode()).length > 0;
  }
  function plainObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function parseProgressFile(data) {
    if (!plainObj(data)) return null;
    if (plainObj(data.progress) && plainObj(data.progress.ex) && plainObj(data.progress.quiz)) {
      const code = {};
      if (data.code != null) {
        if (!plainObj(data.code)) return null;
        Object.keys(data.code).forEach((k) => {
          if (k.startsWith("nethunt.code.") && typeof data.code[k] === "string") code[k] = data.code[k];
        });
      }
      const out = { version: 2, progress: { ex: data.progress.ex, quiz: data.progress.quiz }, code };
      if (typeof data.report === "string") out.report = data.report;
      else if (data.report === null) out.report = null;
      return out;
    }
    if (plainObj(data.ex) && plainObj(data.quiz)) return { version: 1, progress: { ex: data.ex, quiz: data.quiz } };
    return null;
  }
  function exportProgress() {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      progress: P.load(),
      code: collectCode(),
      report: localStorage.getItem("nethunt.report"),
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    a.download = "nethunt_progress.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function applyProgress(parsed) {
    P.save(parsed.progress);
    if (parsed.version === 2) {
      Object.keys(localStorage).filter((k) => k.startsWith("nethunt.code.")).forEach((k) => localStorage.removeItem(k));
      Object.keys(parsed.code || {}).forEach((k) => localStorage.setItem(k, parsed.code[k]));
      if (parsed.report === null) localStorage.removeItem("nethunt.report");
      else if (typeof parsed.report === "string") localStorage.setItem("nethunt.report", parsed.report);
    }
    renderNav();
  }
  async function importProgressFile(file, input) {
    try {
      let data;
      try { data = JSON.parse(await file.text()); }
      catch (e) { NH.toast("Could not import: that file is not valid JSON."); return; }
      const parsed = parseProgressFile(data);
      if (!parsed) { NH.toast("Could not import: that file is not valid NetHunt progress JSON."); return; }
      if (hasSavedWork() && !confirm("This will overwrite the progress, saved code, and report already in this browser. Continue?")) return;
      applyProgress(parsed);
      const nEx = Object.keys(parsed.progress.ex || {}).length;
      const nQuiz = Object.keys(parsed.progress.quiz || {}).length;
      const nCode = Object.keys(parsed.code || {}).length;
      const bits = [`${nEx} exercise${nEx === 1 ? "" : "s"}`, `${nQuiz} quiz module${nQuiz === 1 ? "" : "s"}`];
      if (parsed.version === 2) {
        bits.push(`${nCode} saved code file${nCode === 1 ? "" : "s"}`);
        if (typeof parsed.report === "string") bits.push("the hunt report");
      }
      NH.toast("Imported " + bits.join(", ") + ".");
    } catch (e) {
      NH.toast("Could not import: that file is not valid NetHunt progress JSON.");
    } finally {
      if (input) input.value = "";
    }
  }
  function about() {
    main.innerHTML = `<div class="page-head"><h1>About & settings</h1></div>
      <div class="card prose">
        <p><b>${esc(C.product)}</b> runs Python entirely in your browser using <a href="https://pyodide.org" target="_blank" rel="noopener">Pyodide</a> (CPython compiled to WebAssembly) inside a Web Worker, so the page stays responsive while code runs. Nothing you type leaves your computer. The runtime and libraries load from a CDN the first time and are cached by the browser.</p>
        <p>Python runtime: <span id="ab-py">${NH.py.version ? "Python " + esc(NH.py.version.python) + " · Pyodide " + esc(NH.py.version.version) : "not loaded yet"}</span></p>
        <p>All network data is synthetic. Addresses use documentation ranges (RFC 5737) and suspicious domains use the reserved <code>.example</code> TLD.</p>
        <h3>Progress</h3><p>Your exercise progress, saved code, quiz answers and report are stored in this browser's localStorage.</p>
        <p><button class="btn" id="ab-export">⬇ Export progress</button> <button class="btn" id="ab-import">⬆ Import progress</button><input type="file" id="ab-import-file" accept=".json,application/json" hidden> <button class="btn danger" id="ab-reset">Reset all progress</button> <button class="btn ghost" id="ab-restart">Restart Python</button></p>
        <h3>Keyboard</h3><p><kbd>Ctrl/Cmd</kbd>+<kbd>Enter</kbd> run · <kbd>Shift</kbd>+<kbd>Enter</kbd> run + check · <kbd>Ctrl/Cmd</kbd>+<kbd>/</kbd> comment line · <kbd>Tab</kbd> indent</p>
      </div>`;
    main.querySelector("#ab-reset").onclick = () => { if (confirm("Erase all saved progress and code in this browser?")) { P.reset(); NH.toast("Progress reset."); } };
    main.querySelector("#ab-restart").onclick = () => { NH.py.restart(); NH.toast("Python restarting…"); };
    main.querySelector("#ab-export").onclick = exportProgress;
    const importInput = main.querySelector("#ab-import-file");
    main.querySelector("#ab-import").onclick = () => importInput.click();
    importInput.onchange = () => { const f = importInput.files[0]; if (f) importProgressFile(f, importInput); };
  }
  function glossary() {
    const g = C.glossary || [];
    main.innerHTML = `<div class="page-head"><h1>Glossary</h1><p class="lead">Every term, function, keyword and symbol introduced in the course, in plain English, with the module where it is first explained.</p>
      <input type="search" id="gl-q" class="gl-search" placeholder="Search the glossary, e.g. groupby, mask, f-string…" aria-label="Search the glossary"></div>
      <div class="card"><dl class="glossary" id="gl-list">${g.map((t) => `<div class="gl-item"><dt>${t.term} <a class="gl-mod" href="#/m/${t.mod}">Module ${t.mod}</a></dt><dd>${t.def}</dd></div>`).join("")}</dl></div>`;
    const q = main.querySelector("#gl-q");
    q.oninput = () => { const v = q.value.toLowerCase(); main.querySelectorAll(".gl-item").forEach((d) => { d.hidden = v && !d.textContent.toLowerCase().includes(v); }); };
  }
  function notFound() { main.innerHTML = `<div class="page-head"><h1>Not found</h1><p><a href="#/">Go home</a></p></div>`; }

  // --------------------------------------------------------------- router
  function route() {
    const h = location.hash || "#/";
    NH.editors.clear();
    NH.viz.unmount();
    document.body.classList.remove("nav-open");
    const m = h.match(/^#\/m\/(\d+)/);
    if (m) lesson(+m[1]);
    else if (h.startsWith("#/viz")) NH.viz.mount(main);
    else if (h.startsWith("#/playground")) playground();
    else if (h.startsWith("#/report")) report();
    else if (h.startsWith("#/about")) about();
    else if (h.startsWith("#/glossary")) glossary();
    else home();
    renderNav();
    if (!h.includes("#", 1)) window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  document.getElementById("menu-btn").onclick = () => document.body.classList.toggle("nav-open");
  setTheme(localStorage.getItem("nethunt.theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  route();
})();
