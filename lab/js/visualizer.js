/* NetHunt Lab - Visualizer: time series with baseline band + anomalies, and heatmaps. Uses Plotly. */
(function () {
  "use strict";
  const NH = (window.NH = window.NH || {});
  const esc = (s) => NH.esc(s);
  const V = (NH.viz = { datasets: {}, state: null });

  // ---------------------------------------------------------------- data
  const TS_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;
  function parseTs(v) {
    // Treat log timestamps as naive wall-clock time (no time zones) -> UTC ms.
    if (v == null) return NaN;
    const m = TS_RE.exec(String(v));
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
    if (d) return Date.UTC(+d[1], +d[2] - 1, +d[3]);
    if (typeof v === "number" && v > 1e9 && v < 1e11) return v * 1000; // epoch seconds (Zeek style)
    return NaN;
  }
  const pad = (n) => String(n).padStart(2, "0");
  function fmt(ms, withTime = true) {
    const d = new Date(ms);
    const s = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    return withTime ? `${s} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : s;
  }
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function makeDataset(name, rows, source) {
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const tsCol = cols.find((c) => /^(ts|timestamp|time|bucket|first_seen|datetime|date)$/i.test(c));
    if (tsCol) rows.forEach((r) => (r.__t = parseTs(r[tsCol])));
    const valid = tsCol ? rows.filter((r) => !isNaN(r.__t)) : [];
    const numeric = cols.filter((c) => c !== tsCol && rows.slice(0, 200).every((r) => r[c] === null || r[c] === "" || typeof r[c] === "number"));
    const hostCol = cols.find((c) => c === "src_ip") || cols.find((c) => /host|src/i.test(c));
    return { name, rows: valid, allRows: rows, cols, tsCol, numeric, hostCol, source, added: Date.now() };
  }
  V.addDataset = function (name, csvText, source) {
    const parsed = Papa.parse(csvText.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true });
    const ds = makeDataset(name, parsed.data, source);
    let key = name, i = 2;
    while (V.datasets[key] && V.datasets[key].source !== source) key = `${name} (${i++})`;
    V.datasets[key] = ds;
    ds.key = key;
    if (source === "python") {
      try { sessionStorage.setItem("nh.viz." + key, csvText.length < 2_500_000 ? csvText : ""); } catch (e) { /* quota */ }
      const keys = new Set(JSON.parse(sessionStorage.getItem("nh.viz.keys") || "[]")); keys.add(key);
      sessionStorage.setItem("nh.viz.keys", JSON.stringify([...keys]));
    }
    NH.toast && NH.toast(`Visualizer received “${esc(key)}” (${ds.allRows.length.toLocaleString()} rows). <a href="#/viz">Open Visualizer →</a>`);
    if (V.mounted) V.refreshSources(source === "python" || source === "upload" ? key : null);
    else V.pendingFocus = key;
    return ds;
  };
  V.loadSample = async function () {
    if (V.datasets["Sample: conn.csv"]) return V.datasets["Sample: conn.csv"];
    if (!V._samplePromise) V._samplePromise = fetch("data/conn.csv").then((r) => r.text()).then((t) => {
      const parsed = Papa.parse(t.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true });
      const ds = makeDataset("Sample: conn.csv", parsed.data, "sample");
      ds.key = "Sample: conn.csv";
      V.datasets[ds.key] = ds;
      return ds;
    });
    return V._samplePromise;
  };
  // restore python datasets after reload
  try {
    JSON.parse(sessionStorage.getItem("nh.viz.keys") || "[]").forEach((k) => {
      const t = sessionStorage.getItem("nh.viz." + k);
      if (t) { const parsed = Papa.parse(t.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true }); const ds = makeDataset(k, parsed.data, "python"); ds.key = k; V.datasets[k] = ds; }
    });
  } catch (e) { /* ignore */ }

  // ------------------------------------------------------------- metrics
  function metricList(ds) {
    const m = [{ id: "count", label: "Connections (row count)" }];
    const pretty = { bytes_out: "Bytes out (upload)", bytes_in: "Bytes in (download)", duration: "Duration (s, total)" };
    ds.numeric.forEach((c) => { if (!/port$/i.test(c) && c !== "z") m.push({ id: "sum:" + c, label: pretty[c] || `Sum of ${c}` }); });
    if (ds.numeric.includes("bytes_out") && ds.numeric.includes("bytes_in")) m.push({ id: "total_bytes", label: "Total bytes (out + in)" });
    if (ds.cols.includes("dst_ip")) m.push({ id: "uniq:dst_ip", label: "Distinct destination IPs" });
    if (ds.cols.includes("dst_port")) m.push({ id: "uniq:dst_port", label: "Distinct destination ports" });
    return m;
  }
  function makeAgg(metric) {
    if (metric === "count") return { init: () => 0, add: (a) => a + 1, done: (a) => a };
    if (metric === "total_bytes") return { init: () => 0, add: (a, r) => a + (+r.bytes_out || 0) + (+r.bytes_in || 0), done: (a) => a };
    if (metric.startsWith("sum:")) { const c = metric.slice(4); return { init: () => 0, add: (a, r) => a + (+r[c] || 0), done: (a) => a }; }
    if (metric.startsWith("uniq:")) { const c = metric.slice(5); return { init: () => new Set(), add: (a, r) => (a.add(r[c]), a), done: (a) => a.size }; }
  }
  const BUCKETS = { "10min": 600e3, "1h": 3600e3, "4h": 4 * 3600e3, "1d": 86400e3 };

  function timeSeries(ds, host, metric, bucketMs) {
    const agg = makeAgg(metric);
    const rows = host === "__all" ? ds.rows : ds.rows.filter((r) => String(r[ds.hostCol]) === host);
    let tmin = Infinity, tmax = -Infinity;
    ds.rows.forEach((r) => { if (r.__t < tmin) tmin = r.__t; if (r.__t > tmax) tmax = r.__t; });
    const start = Math.floor(tmin / bucketMs) * bucketMs, n = Math.floor((tmax - start) / bucketMs) + 1;
    const acc = Array.from({ length: n }, agg.init);
    rows.forEach((r) => { const i = Math.floor((r.__t - start) / bucketMs); acc[i] = agg.add(acc[i], r); });
    return { start, bucketMs, x: acc.map((_, i) => start + i * bucketMs), y: acc.map(agg.done), rows };
  }
  function meanStd(a) {
    const v = a.filter((x) => x != null && !isNaN(x));
    const m = v.reduce((s, x) => s + x, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(v.length - 1, 1));
    return [m, sd];
  }
  function baseline(ts, method, k) {
    const { x, y } = ts; const n = y.length;
    const mean = new Array(n), sd = new Array(n);
    // Leave-one-out: each bucket is compared with the OTHER buckets in its group, so an anomaly
    // cannot inflate its own baseline (the leakage problem from Module 4).
    const loo = (idx) => {
      const n = idx.length; let S = 0, SS = 0;
      idx.forEach((i) => { S += y[i]; SS += y[i] * y[i]; });
      idx.forEach((i) => {
        if (n < 3) { mean[i] = null; sd[i] = null; return; }
        const m = (S - y[i]) / (n - 1);
        const v = Math.max(0, (SS - y[i] * y[i] - (n - 1) * m * m) / (n - 2));
        mean[i] = m; sd[i] = Math.sqrt(v);
      });
    };
    if (method === "overall") {
      loo(y.map((_, i) => i));
    } else if (method === "hourofday") {
      // same hour-of-day, weekdays and weekends separately (seasonal baseline)
      const groups = {};
      x.forEach((t, i) => { const d = new Date(t); const key = (ts.bucketMs >= 86400e3 ? "" : d.getUTCHours()) + (d.getUTCDay() % 6 === 0 ? "w" : "d"); (groups[key] = groups[key] || []).push(i); });
      Object.values(groups).forEach(loo);
    } else if (method === "robust") {
      // robust seasonal baseline: median ± k · (1.4826 · MAD), resistant to outliers (Module 3)
      const groups = {};
      x.forEach((t, i) => { const d = new Date(t); const key = (ts.bucketMs >= 86400e3 ? "" : d.getUTCHours()) + (d.getUTCDay() % 6 === 0 ? "w" : "d"); (groups[key] = groups[key] || []).push(i); });
      const med = (a) => { const b = [...a].sort((p, q) => p - q); const h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
      // practical-significance floor: quiet groups (median and MAD near 0) would otherwise flag any tiny blip
      const sorted = [...y].sort((p, q) => p - q), p90 = sorted[Math.floor(0.9 * (sorted.length - 1))] || 0;
      const floor = Math.max(1, 0.05 * p90);
      Object.values(groups).forEach((idx) => {
        const vals = idx.map((i) => y[i]); const m = med(vals);
        let sc = 1.4826 * med(vals.map((v) => Math.abs(v - m)));
        if (!sc) sc = meanStd(vals)[1];
        sc = Math.max(sc, floor);
        idx.forEach((i) => { mean[i] = m; sd[i] = sc; });
      });
    } else { // rolling: previous W buckets (excludes the current one -> no leakage)
      const W = Math.max(6, Math.round(86400e3 / ts.bucketMs));
      for (let i = 0; i < n; i++) {
        if (i < Math.min(W, 3)) { mean[i] = null; sd[i] = null; continue; }
        const [m, s] = meanStd(y.slice(Math.max(0, i - W), i)); mean[i] = m; sd[i] = s;
      }
    }
    const upper = mean.map((m, i) => (m == null ? null : m + k * sd[i]));
    const lower = mean.map((m, i) => (m == null ? null : Math.max(0, m - k * sd[i])));
    const z = y.map((v, i) => (mean[i] == null || !sd[i] ? 0 : (v - mean[i]) / sd[i]));
    const anomalies = y.map((v, i) => i).filter((i) => upper[i] != null && sd[i] > 0 && y[i] > upper[i]);
    return { mean, sd, upper, lower, z, anomalies };
  }

  // -------------------------------------------------------------- theme
  function themeLayout() {
    const dark = document.documentElement.dataset.theme === "dark";
    const fg = dark ? "#d7deea" : "#1d2433", grid = dark ? "#2a3446" : "#e6ebf2";
    return {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: { color: fg, family: "Inter, Segoe UI, sans-serif", size: 12 },
      xaxis: { gridcolor: grid, zerolinecolor: grid }, yaxis: { gridcolor: grid, zerolinecolor: grid },
      legend: { orientation: "h", y: -0.16, x: 0, yanchor: "top" }, margin: { l: 60, r: 20, t: 40, b: 40 }, hovermode: "closest",
    };
  }
  const deep = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) ? deep(a[k] || {}, b[k]) : b[k]; return o; };
  const fmtNum = (v) => (Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(2) + " G" : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + " M" : Math.abs(v) >= 1e4 ? (v / 1e3).toFixed(1) + " k" : (+v).toLocaleString(undefined, { maximumFractionDigits: 2 }));

  // -------------------------------------------------------------- view
  V.mount = async function (root) {
    V.mounted = true;
    root.innerHTML = `
      <div class="page-head">
        <h1>Visualizer</h1>
        <p class="lead">Turn network logs into pictures. Pick a metric and a host to see its time series with a <strong>baseline band (mean ± k·σ)</strong>; anything above the band is flagged in red. Detections you send from Python with <code>show_in_visualizer(df)</code> appear as orange ✕ markers, so you can confirm that your script and the baseline agree. Each bucket is compared with the <em>other</em> buckets in its baseline group (leave-one-out), so an anomaly cannot hide inside its own baseline.</p>
      </div>
      <div class="viz-controls card">
        <label>Data <select id="vz-ds"></select></label>
        <label>Overlay detections <select id="vz-ov"></select></label>
        <label>Metric <select id="vz-metric"></select></label>
        <label>Host <select id="vz-host"></select></label>
        <label>Time bucket <select id="vz-bucket"><option value="10min">10 minutes</option><option value="1h" selected>1 hour</option><option value="4h">4 hours</option><option value="1d">1 day</option></select></label>
        <label>Baseline <select id="vz-method"><option value="hourofday" selected>Same hour-of-day (seasonal)</option><option value="robust">Robust: median ± k·MAD (seasonal)</option><option value="overall">Overall mean (all buckets)</option><option value="rolling">Rolling previous 24 h</option></select></label>
        <label class="k">Threshold k = <b id="vz-kval">3</b><input id="vz-k" type="range" min="1" max="8" step="0.5" value="3"></label>
        <label class="chk"><input id="vz-log" type="checkbox"> Log scale</label>
        <label class="upload btn ghost">⬆ Upload CSV<input id="vz-file" type="file" accept=".csv,text/csv" hidden></label>
      </div>
      <div class="viz-stats" id="vz-stats"></div>
      <div class="card chart-card"><div class="chart-title">Time series</div><div id="vz-ts" class="chart"></div></div>
      <div class="card chart-card">
        <div class="chart-title">Heatmap
          <select id="vz-hmode"><option value="hosthour">Host × hour of day</option><option value="dayhour">Day × hour of day</option><option value="hostday">Host × day</option></select>
          <label class="chk"><input id="vz-hlog" type="checkbox" checked> log10 color</label>
        </div>
        <div id="vz-hm" class="chart tall"></div>
      </div>
      <div class="card"><div class="chart-title">Flagged buckets <span class="muted" id="vz-anom-count"></span></div><div id="vz-table" class="table-wrap"></div></div>`;
    const $ = (id) => root.querySelector("#" + id);
    V.$ = $;
    $("vz-stats").innerHTML = `<div class="loading">Loading sample logs…</div>`;
    await V.loadSample();
    if (V.pendingFocus && V.datasets[V.pendingFocus]) { V.refreshSources(V.pendingFocus); V.pendingFocus = null; }
    else V.refreshSources();
    ["vz-ds", "vz-ov", "vz-metric", "vz-host", "vz-bucket", "vz-method", "vz-log", "vz-hmode", "vz-hlog"].forEach((id) => $(id).addEventListener("change", (e) => { if (id === "vz-ds") V.refreshControls(); V.render(); }));
    $("vz-k").addEventListener("input", () => { $("vz-kval").textContent = $("vz-k").value; clearTimeout(V._kt); V._kt = setTimeout(V.render, 60); });
    $("vz-file").addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then((t) => { V.addDataset("Upload: " + f.name, t, "upload"); });
    });
    V.render();
  };
  V.unmount = function () { V.mounted = false; };

  V.refreshSources = function (selectKey) {
    const $ = V.$; if (!$) return;
    const keys = Object.keys(V.datasets);
    const prevDs = $("vz-ds").value, prevOv = $("vz-ov").value;
    const label = (k) => `${V.datasets[k].source === "python" ? "🐍 " : V.datasets[k].source === "upload" ? "⬆ " : ""}${k} (${V.datasets[k].allRows.length.toLocaleString()})`;
    const withTs = keys.filter((k) => V.datasets[k].tsCol);
    $("vz-ds").innerHTML = withTs.map((k) => `<option value="${esc(k)}">${esc(label(k))}</option>`).join("");
    $("vz-ov").innerHTML = `<option value="">(none)</option>` + withTs.filter((k) => V.datasets[k].source !== "sample").map((k) => `<option value="${esc(k)}">${esc(label(k))}</option>`).join("");
    // python/upload results default to overlay on top of the sample (if they are small detection lists)
    if (selectKey && V.datasets[selectKey] && V.datasets[selectKey].tsCol) {
      const ds = V.datasets[selectKey];
      if (ds.allRows.length <= 5000) { $("vz-ds").value = prevDs && V.datasets[prevDs] ? prevDs : "Sample: conn.csv"; $("vz-ov").value = selectKey; }
      else $("vz-ds").value = selectKey;
    } else {
      $("vz-ds").value = prevDs && V.datasets[prevDs] ? prevDs : "Sample: conn.csv";
      if (prevOv && V.datasets[prevOv]) $("vz-ov").value = prevOv;
      else { const py = withTs.filter((k) => V.datasets[k].source === "python").sort((a, b) => V.datasets[b].added - V.datasets[a].added)[0]; if (py && V.datasets[py].allRows.length <= 5000 && !prevOv) $("vz-ov").value = py; }
    }
    V.refreshControls();
    // focus the overlay's host if there is exactly one
    const ov = V.datasets[$("vz-ov").value];
    if (selectKey && ov && ov.hostCol) {
      const hosts = [...new Set(ov.rows.map((r) => String(r[ov.hostCol])))];
      if (hosts.length === 1 && [...$("vz-host").options].some((o) => o.value === hosts[0])) $("vz-host").value = hosts[0];
      if (ov.numeric.includes("bytes_out") && [...$("vz-metric").options].some((o) => o.value === "sum:bytes_out")) $("vz-metric").value = "sum:bytes_out";
    }
    if (selectKey) V.render();
  };
  V.refreshControls = function () {
    const $ = V.$; const ds = V.datasets[$("vz-ds").value]; if (!ds) return;
    const pm = $("vz-metric").value, ph = $("vz-host").value;
    $("vz-metric").innerHTML = metricList(ds).map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join("");
    if ([...$("vz-metric").options].some((o) => o.value === pm)) $("vz-metric").value = pm;
    const hosts = ds.hostCol ? [...new Set(ds.rows.map((r) => String(r[ds.hostCol])))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
    $("vz-host").innerHTML = `<option value="__all">All hosts</option>` + hosts.map((h) => `<option>${esc(h)}</option>`).join("");
    $("vz-host").disabled = !ds.hostCol;
    if (hosts.includes(ph)) $("vz-host").value = ph;
  };
  V.setControls = function (o) { // used by deep links / tests
    const $ = V.$; for (const [k, v] of Object.entries(o)) { const el = $("vz-" + k); if (!el) continue; if (el.type === "checkbox") el.checked = !!v; else el.value = v; if (k === "k") $("vz-kval").textContent = v; }
    V.render();
  };

  V.render = function () {
    const $ = V.$; if (!$ || !V.mounted) return;
    const ds = V.datasets[$("vz-ds").value]; if (!ds) return;
    const metric = $("vz-metric").value || "count", host = $("vz-host").value || "__all";
    const bucket = $("vz-bucket").value, bucketMs = BUCKETS[bucket], k = +$("vz-k").value, method = $("vz-method").value;
    const ts = timeSeries(ds, host, metric, bucketMs);
    const b = baseline(ts, method, k);
    const mLabel = $("vz-metric").selectedOptions[0]?.textContent || metric;
    const xs = ts.x.map((t) => fmt(t));
    const L = themeLayout();
    const traces = [
      { x: xs, y: b.upper, mode: "lines", line: { width: 0 }, hoverinfo: "skip", showlegend: false, connectgaps: false },
      { x: xs, y: b.lower, mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(19,168,158,0.18)", name: method === "robust" ? `baseline median ± ${k}·MAD` : `baseline mean ± ${k}σ`, hoverinfo: "skip", connectgaps: false },
      { x: xs, y: b.mean, mode: "lines", line: { width: 1, dash: "dot", color: "#13a89e" }, name: method === "robust" ? "baseline median" : "baseline mean", hoverinfo: "skip" },
      { x: xs, y: ts.y, mode: "lines", line: { width: 1.4, color: "#3b6ea5" }, name: mLabel, customdata: b.z.map((z) => z.toFixed(2)), hovertemplate: "%{x}<br>%{y:,}<br>z = %{customdata}<extra></extra>" },
      { x: b.anomalies.map((i) => xs[i]), y: b.anomalies.map((i) => ts.y[i]), mode: "markers", marker: { color: "#e0393e", size: 9, line: { color: "#fff", width: 1 } }, name: `anomaly (above band)`, customdata: b.anomalies.map((i) => b.z[i].toFixed(1)), hovertemplate: "ANOMALY %{x}<br>%{y:,}<br>z = %{customdata}<extra></extra>" },
    ];
    // overlay of user detections
    const ov = V.datasets[$("vz-ov").value];
    let ovCount = 0, ovMatched = 0;
    if (ov && ov !== ds) {
      const pts = {};
      ov.rows.forEach((r) => {
        if (host !== "__all" && ov.hostCol && String(r[ov.hostCol]) !== host) return;
        const i = Math.floor((r.__t - ts.start) / bucketMs);
        if (i < 0 || i >= ts.y.length) return;
        ovCount++;
        (pts[i] = pts[i] || []).push(r);
      });
      const idx = Object.keys(pts).map(Number);
      ovMatched = idx.filter((i) => b.anomalies.includes(i)).length;
      traces.push({
        x: idx.map((i) => xs[i]), y: idx.map((i) => ts.y[i]), mode: "markers", name: `Your detections: ${ov.key}`,
        marker: { symbol: "x-thin-open", size: 16, color: "#f39c12", line: { width: 3, color: "#f39c12" } },
        text: idx.map((i) => pts[i].slice(0, 4).map((r) => ov.cols.filter((c) => c !== ov.tsCol).slice(0, 4).map((c) => `${c}: ${r[c]}`).join(", ")).join("<br>") + (pts[i].length > 4 ? `<br>… +${pts[i].length - 4} more` : "")),
        hovertemplate: "YOUR DETECTION %{x}<br>%{text}<extra></extra>",
      });
    }
    const layout = deep(L, {
      title: { text: `${mLabel}: ${host === "__all" ? "all hosts" : host} · per ${$("vz-bucket").selectedOptions[0].textContent}`, font: { size: 14 } },
      yaxis: { type: $("vz-log").checked ? "log" : "linear", title: { text: mLabel } }, xaxis: { type: "date" }, height: 460,
    });
    Plotly.react("vz-ts", traces, layout, { responsive: true, displaylogo: false });

    // stats
    const hostsN = ds.hostCol ? new Set(ds.rows.map((r) => r[ds.hostCol])).size : "–";
    $("vz-stats").innerHTML = [
      ["Rows", ds.rows.length.toLocaleString()], ["Hosts", hostsN],
      ["Time span", `${fmt(ts.x[0], false)} → ${fmt(ts.x[ts.x.length - 1], false)}`],
      ["Buckets flagged", `${b.anomalies.length} <small>of ${ts.y.length}</small>`],
      ov ? ["Your detections", `${ovCount} <small>rows · ${ovMatched} on flagged buckets</small>`] : ["Overlay", "<small>none: send one from Python</small>"],
    ].map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");

    // anomalies table
    const top = [...b.anomalies].sort((i, j) => b.z[j] - b.z[i]).slice(0, 25);
    $("vz-anom-count").textContent = `(${b.anomalies.length}; top 25 by z-score)`;
    $("vz-table").innerHTML = top.length ? `<table><thead><tr><th>Bucket start</th><th>${esc(mLabel)}</th><th>Baseline mean</th><th>z</th><th>Top hosts in bucket</th></tr></thead><tbody>` +
      top.map((i) => {
        const t0 = ts.x[i], t1 = t0 + bucketMs;
        const inB = ts.rows.filter((r) => r.__t >= t0 && r.__t < t1);
        let topHosts = "";
        if (ds.hostCol) { const c = {}; inB.forEach((r) => (c[r[ds.hostCol]] = (c[r[ds.hostCol]] || 0) + 1)); topHosts = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h, n]) => `${esc(h)} <small>(${n})</small>`).join(", "); }
        return `<tr><td>${fmt(t0)}</td><td>${fmtNum(ts.y[i])}</td><td>${fmtNum(b.mean[i])}</td><td><b>${b.z[i].toFixed(1)}</b></td><td>${topHosts}</td></tr>`;
      }).join("") + "</tbody></table>" : `<p class="muted">Nothing above the band at k = ${k}. Lower k, change the metric, or pick a host.</p>`;

    V.renderHeatmap(ds, metric, host, mLabel);
  };

  V.renderHeatmap = function (ds, metric, host, mLabel) {
    const $ = V.$; const mode = $("vz-hmode").value, logc = $("vz-hlog").checked;
    const agg = makeAgg(metric);
    let rowsKey, colsKey, rowLabel, colLabel, rows = ds.rows;
    if (mode === "dayhour" && host !== "__all" && ds.hostCol) rows = rows.filter((r) => String(r[ds.hostCol]) === host);
    const dayKey = (t) => { const d = new Date(t); return `${fmt(t, false)} ${DAYS[d.getUTCDay()]}`; };
    if (mode === "hosthour") { rowsKey = (r) => String(r[ds.hostCol]); colsKey = (r) => new Date(r.__t).getUTCHours(); rowLabel = "host"; colLabel = "hour of day"; }
    else if (mode === "dayhour") { rowsKey = (r) => dayKey(r.__t); colsKey = (r) => new Date(r.__t).getUTCHours(); rowLabel = "day"; colLabel = "hour of day"; }
    else { rowsKey = (r) => String(r[ds.hostCol]); colsKey = (r) => fmt(r.__t, false); rowLabel = "host"; colLabel = "day"; }
    if (!ds.hostCol && mode !== "dayhour") { Plotly.purge("vz-hm"); $("vz-hm").innerHTML = `<p class="muted pad">This dataset has no host column. Use “Day × hour”.</p>`; return; }
    const cells = new Map(), rset = new Set(), cset = new Set();
    rows.forEach((r) => { const rk = rowsKey(r), ck = colsKey(r); rset.add(rk); cset.add(ck); const key = rk + "|" + ck; cells.set(key, agg.add(cells.has(key) ? cells.get(key) : agg.init(), r)); });
    const rk = [...rset].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const ck = mode === "hostday" ? [...cset].sort() : Array.from({ length: 24 }, (_, i) => i);
    const raw = rk.map((r) => ck.map((c) => { const v = cells.get(r + "|" + c); return v == null ? 0 : agg.done(v); }));
    const z = raw.map((row) => row.map((v) => (logc ? Math.log10(v + 1) : v)));
    const L = themeLayout();
    const title = mode === "dayhour" ? `${mLabel} by day and hour · ${host === "__all" ? "all hosts" : host}` : `${mLabel} by ${rowLabel} and ${colLabel}`;
    Plotly.react("vz-hm", [{
      type: "heatmap", z, x: ck.map((c) => (typeof c === "number" ? `${pad(c)}:00` : c)), y: rk, customdata: raw, colorscale: "Viridis",
      hovertemplate: `${rowLabel}: %{y}<br>${colLabel}: %{x}<br>${esc(mLabel)}: %{customdata:,}<extra></extra>`,
      colorbar: { title: { text: logc ? "log10(v+1)" : "", side: "right" } },
    }], deep(L, { title: { text: title, font: { size: 14 } }, height: Math.max(380, 22 * rk.length + 120), margin: { l: 120 }, yaxis: { autorange: "reversed", type: "category" }, xaxis: { type: "category" } }),
    { responsive: true, displaylogo: false });
  };
  V.retheme = function () { if (V.mounted) V.render(); };
})();
