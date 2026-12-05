/* Voltage LSTM results page: builds each tab from window.VOLTAGE (written by scripts/build_site.py). */
(function () {
  "use strict";
  const D = window.VOLTAGE;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const num = (v, d = 0) => Number(v).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
  // Readings are a fraction of rated voltage; errors are shown in percentage points (pp) of rated.
  const pp = (v, d = 1) => (v * 100).toFixed(d);
  const lvl = (v) => Math.round(v * 100) + "%";
  const spct = (v, d = 0) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%";
  const badge = (status, text) => `<span class="badge ${status}">${esc(text || status)}</span>`;
  const legend = (items) => `<div class="legend">${items.map((i) => `<span><i class="${i.box ? "box" : ""} ${i.dash ? "dash" : ""}" style="background:var(${i.color});color:var(${i.color})"></i>${esc(i.label)}</span>`).join("")}</div>`;
  function h(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content; }
  function head(eyebrow, title, lede) {
    return `<div class="panel-head"><div><span class="eyebrow">${esc(eyebrow)}</span><h2>${esc(title)}</h2>${lede ? `<p class="lede">${lede}</p>` : ""}</div></div>`;
  }
  function seg(id, options, value) {
    return `<div class="seg" id="${id}" role="group">${options.map((o) => `<button type="button" data-v="${esc(o.value)}" aria-pressed="${String(o.value) === String(value)}">${esc(o.label)}</button>`).join("")}</div>`;
  }
  function onSeg(root, id, fn) {
    const g = $("#" + id, root);
    g.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      for (const x of g.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
      fn(b.dataset.v);
    });
  }

  // ---------------------------------------------------------------- time helpers
  const S = D.series, T = S.t, Y = S.y;
  const t0 = new Date(S.start + "Z").getTime();
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dateAt = (min) => new Date(t0 + min * 60000);
  const hhmm = (d) => String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  const monday = Date.UTC(dateAt(0).getUTCFullYear(), dateAt(0).getUTCMonth(), dateAt(0).getUTCDate()); // series starts on a Monday
  const dayIdx = (min) => Math.floor((t0 + min * 60000 - monday) / 86400000); // 0 = first Monday
  const tLabel = (min, long) => { const d = dateAt(min); return long ? `Day ${dayIdx(min) + 1} · ${DAYS[d.getUTCDay()]} ${hhmm(d)}` : `${DAYS[d.getUTCDay()]} ${hhmm(d)}`; };
  const timeTicks = (lo, hi, n) => {
    const span = hi - lo, steps = [15, 30, 60, 120, 180, 360, 720, 1440];
    const step = steps.find((s) => span / s <= n) || 1440;
    const first = Math.ceil((t0 / 60000 + lo) / step) * step - t0 / 60000;
    const out = []; for (let v = first; v <= hi; v += step) out.push(v); return out;
  };
  const tickFmt = (span) => (v, long) => long ? tLabel(v, true) : span > 1440 * 1.5 ? (hhmm(dateAt(v)) === "00:00" ? DAYS[dateAt(v).getUTCDay()] : hhmm(dateAt(v))) : hhmm(dateAt(v));

  // ---------------------------------------------------------------- shared facts
  const CAT = {
    normal: { label: "Normal heat", color: "--s3" },
    anomalous: { label: "Anomalous (> 2 h)", color: "--s8" },
    weekly_startup: { label: "Weekly start-up", color: "--s4" },
    idle: { label: "Idle (never heated)", color: "--neutral" },
  };
  const P = D.benchmark.protocol, C = D.benchmark.configs, V = D.benchmark.variants;
  const VCOLOR = ["--s1", "--s5", "--s6", "--s3"];
  const MODEL = {};
  const TINY = { lstm: "LSTM original", lstm_residual: "LSTM residual", lstm_elapsed: "LSTM + time" };
  V.forEach((v, i) => { MODEL[v.name] = { label: v.label, short: v.label.replace(/^LSTM · /, "LSTM "), tiny: TINY[v.name] || v.name, color: VCOLOR[i % VCOLOR.length], lstm: true }; });
  MODEL.persistence = { label: "Persistence (last value)", short: "Persistence", tiny: "Persistence", color: "--s4" };
  MODEL.window_mean = { label: "Mean of last 10 min", short: "10-min mean", tiny: "10-min mean", color: "--s7" };
  const LSTMS = V.map((v) => v.name);
  const models = (s) => Object.keys(MODEL).filter((m) => s[m]);
  // Best LSTM (variant × lookback) by fold-averaged MAE; `best` is its lookback config.
  // Headline pick: best mean skill vs persistence (same windows), only among lookbacks where every
  // fold has enough test windows to mean something. Errors at different lookbacks are on different windows.
  const MIN_WINDOWS = 50;
  const minWin = (c) => Math.min(...c.folds.map((f) => f.persistence.n));
  const eligible = C.filter((c) => minWin(c) >= MIN_WINDOWS).length ? C.filter((c) => minWin(c) >= MIN_WINDOWS) : C;
  const bestPick = eligible.flatMap((c) => LSTMS.filter((m) => c.summary[m]).map((m) => ({ c, m, skill: c.summary[m].skill.mean }))).sort((a, b) => b.skill - a.skill)[0];
  const best = bestPick.c, bestM = bestPick.m;
  const F = D.fornadas;
  const catCount = (k) => F.filter((f) => f.cat === k).length;
  const heats = F.filter((f) => f.cat !== "idle");
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const days = (T[T.length - 1] - T[0]) / 1440;
  const transShare = (cfg) => {
    let tr = 0, all = 0;
    for (const f of cfg.folds) { const r = f.persistence.regime_n; tr += r.transition || 0; all += (r.transition || 0) + (r.steady || 0); }
    return all ? tr / all : 0;
  };
  const regimeMae = (cfg, model, reg) => cfg.summary[model].mae_by_regime[reg].mean;

  // ---------------------------------------------------------------- tabs
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const built = new Set(), builders = {};
  const key = (t) => t.getAttribute("aria-controls").replace(/^panel-/, "");
  const panel = (id) => document.getElementById("panel-" + id);
  function activate(id, focus) {
    const tab = tabs.find((t) => key(t) === id) || tabs[0];
    id = key(tab);
    for (const t of tabs) { const on = t === tab; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; panel(key(t)).hidden = !on; }
    if (!built.has(id) && builders[id]) { built.add(id); try { builders[id](panel(id)); } catch (e) { panel(id).innerHTML = `<p class="empty">This section could not be built: ${esc(e.message)}</p>`; console.error(e); } }
    if (focus) tab.focus();
    if (location.hash.slice(1) !== id) history.replaceState(null, "", "#" + id);
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => activate(key(t)));
    t.addEventListener("keydown", (e) => {
      const k = e.key, n = tabs.length;
      const j = k === "ArrowRight" ? (i + 1) % n : k === "ArrowLeft" ? (i - 1 + n) % n : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
      if (j >= 0) { e.preventDefault(); activate(key(tabs[j]), true); }
    });
  });
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-goto]"); if (a) { e.preventDefault(); activate(a.dataset.goto); window.scrollTo({ top: a.classList.contains("brand") ? 0 : $(".tabbar").offsetTop, behavior: "smooth" }); } });
  window.addEventListener("hashchange", () => activate(location.hash.slice(1)));
  const tabbar = $(".tabbar");
  const stick = () => tabbar.classList.toggle("stuck", tabbar.getBoundingClientRect().top <= 0 && window.scrollY > 0);
  window.addEventListener("scroll", stick, { passive: true }); stick();

  const toggle = $("#theme-toggle");
  const theme = () => document.documentElement.dataset.theme || "dark";
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("vf-theme", t); } catch (e) {}
    toggle.setAttribute("aria-label", t === "dark" ? "Switch to light theme" : "Switch to dark theme");
    UC.redrawAll();
  }
  toggle.addEventListener("click", () => setTheme(theme() === "dark" ? "light" : "dark"));
  setTheme(theme());
  $("#status-strip").innerHTML = `<span class="live">Replay</span><span><b>${num(T.length)}</b> readings</span><span><b>${F.filter((f) => f.cat !== "idle").length}</b> heats</span><span><b>${((T[T.length - 1] - T[0]) / 1440).toFixed(1)}</b> days</span>`;
  $("#foot-meta").textContent = `Built ${D.meta.generated}${D.meta.commit ? " · commit " + D.meta.commit : ""} · every number on this page is read from a result file in the repository`;

  // ================================================================ OVERVIEW
  builders.overview = (root) => {
    const L = best.summary[bestM], Pe = best.summary.persistence;
    const beats = L.mae.mean < Pe.mae.mean;
    // The variant that does best on switching windows, at the same lookback.
    const trM = LSTMS.filter((m) => best.summary[m]).sort((a, b) => regimeMae(best, a, "transition") - regimeMae(best, b, "transition"))[0];
    const trL = regimeMae(best, trM, "transition"), trP = regimeMae(best, "persistence", "transition");
    const stP = regimeMae(best, "persistence", "steady");
    const orig = best.summary.lstm;
    root.append(h(`
      <section class="hero">
        <div class="heatmap" id="ov-heat" aria-hidden="true"></div>
        <div class="crosshair h" style="top:38%"></div><div class="crosshair v" style="left:62%"></div>
        <div class="hud">
          <dl><dt>Sampling</dt><dd>1 min</dd><dt>Readings</dt><dd>${num(T.length)}</dd><dt>Heats</dt><dd>${heats.length} (${catCount("anomalous")} anomalous)</dd><dt>Horizon</dt><dd>${best.horizon} min</dd></dl>
          <dl class="right"><dt>Best_LSTM</dt><dd>${pp(L.mae.mean)} pp MAE</dd><dt>Persistence</dt><dd class="hot">${pp(Pe.mae.mean)} pp MAE</dd><dt>Walk-forward</dt><dd>${P.n_folds} folds</dd><dt>Skill</dt><dd class="hot">${spct(L.skill.mean, 1)}</dd></dl>
        </div>
        <span class="eyebrow">Induction furnace · minute-level voltage</span>
        <h2>Voltage forecasting <em>for an induction furnace</em></h2>
        <p class="lede">One week of minute-level voltage, segmented into heats. Three LSTM formulations forecast the next <b>${best.horizon} minutes</b> and are compared with persistence (repeat the last reading) and a 10-minute mean on the same windows, over <b>${P.n_folds} walk-forward folds</b>. No window crosses a heat boundary.</p>
        <div class="actions"><a class="btn cta" href="#operations" data-goto="operations">Operations dashboard <span class="arrow">→</span></a><a class="btn" href="#replay" data-goto="replay">Replay the forecasts</a><a class="btn" href="#benchmark" data-goto="benchmark">See the benchmark</a><a class="btn" href="https://github.com/Calazansmacchiutti/voltage-times-series-lstm" target="_blank" rel="noopener">GitHub</a></div></section>
      <div class="grid cols-4">
        <div class="card accent kpi"><span class="label">Best LSTM · ${best.horizon}-min horizon</span><span class="value">${pp(L.mae.mean)}<small>pp MAE</small></span><span class="detail">${esc(MODEL[bestM].short)} · lookback ${best.lookback} min · ± ${pp(L.mae.std)} pp across folds</span></div>
        <div class="card kpi"><span class="label">Persistence baseline</span><span class="value">${pp(Pe.mae.mean)}<small>pp MAE</small></span><span class="detail">${badge(beats ? "pass" : "fail", beats ? `best LSTM ${spct(-(L.mae.mean / Pe.mae.mean - 1))} better` : `best LSTM ${spct(L.mae.mean / Pe.mae.mean - 1)} worse`)}</span></div>
        <div class="card kpi"><span class="label">At ON/OFF switches</span><span class="value">${pp(trL)}<small>vs ${pp(trP)} pp</small></span><span class="detail">${esc(MODEL[trM].short)} vs persistence on the ${num(transShare(best) * 100)}% of windows with a switch</span></div>
        <div class="card kpi"><span class="label">Heats in the week</span><span class="value">${heats.length}<small>heats</small></span><span class="detail">${catCount("anomalous")} anomalous · ${catCount("weekly_startup")} weekly start-up · median ${num(median(heats.map((f) => f.dur_h)) * 60)} min</span></div>
      </div>
      <div class="section-title">The pipeline</div>
      <div class="flow">
        <div class="step"><b>Ingest</b><span>Load the minute-level feed, parse timestamps and keep the acquisition system's auto-correction flag.</span></div>
        <div class="step"><b>Segment</b><span>Split the series into heats (fornadas) at ≥ ${D.config.separation_minutes} min of null voltage or a sampling gap.</span></div>
        <div class="step"><b>Classify</b><span>Normal, anomalous (&gt; ${D.config.anomalous_hours} h), weekly start-up (plateau below ${lvl(D.config.weekly_peak_max)}) or idle.</span></div>
        <div class="step"><b>Window</b><span>Lookback → ${best.horizon}-step windows built inside one heat only, so no window spans an outage.</span></div>
        <div class="step"><b>Walk forward</b><span>${P.n_folds} folds with an expanding training set; every fold tests on heats that come later in time.</span></div>
        <div class="step"><b>Score</b><span>Three LSTM variants against persistence and a moving mean, overall, per step ahead, and on steady vs switching windows.</span></div>
      </div>
      <div class="section-title">What each tab shows</div>
      <div class="grid cols-3" id="ov-cards"></div>
      <div class="section-title">Key findings</div>
      <div class="card"><ul id="ov-findings" style="margin:0;padding-left:1.1rem"></ul></div>`));
    const cards = [
      ["operations", "Operations", "Furnace state, melt time and tap-to-tap per heat, heats per day and the health of the data feed."],
      ["equipment", "Equipment health", "Status, energy and a health index for the furnace and the compressed-air units, with a forecast of when each one needs maintenance."],
      ["signal", "The signal", `The full week with every heat shaded by category. ${days.toFixed(1)} days, ${num(T.length)} readings, ${S.corrected.length} auto-corrected by the acquisition system.`],
      ["replay", "Forecast replay", "Step through every test window of the last fold: history, truth, any LSTM variant and the naive forecast on one chart."],
      ["benchmark", "Benchmark", `${V.length} LSTM variants × ${C.length} lookbacks × ${P.n_folds} folds: error per step ahead, steady vs switching windows, and fold-to-fold spread.`],
      ["methods", "Methods & limits", "Evaluation protocol, the first version of the project, limits and next steps."],
    ];
    $("#ov-cards", root).append(h(cards.map(([id, t, d]) => `<a class="card" href="#${id}" data-goto="${id}"><span class="eyebrow">Open tab →</span><h3>${esc(t)}</h3><p class="sub" style="margin:0.3rem 0 0">${esc(d)}</p></a>`).join("")));
    const f = [];
    const oS = regimeMae(best, "lstm", "steady");
    f.push(`<b>Original LSTM (level, MSE loss):</b> ${pp(orig.mae.mean)} pp against ${pp(Pe.mae.mean)} pp for persistence. MSE rewards the conditional mean, so on a steady plateau it forecasts a partial switch that never happens: ${pp(oS, 1)} pp of error where persistence makes ${pp(stP, 1)}.`);
    if (best.summary.lstm_residual) {
      const R = best.summary.lstm_residual;
      f.push(`<b>Residual LSTM (MAE loss):</b> predicting the change from the last reading, with the loss the model is scored on, brings the error to ${pp(R.mae.mean)} pp. With ${best.lookback} minutes of voltage as input, the model converges to forecasting almost no change.`);
    }
    if (best.summary.lstm_elapsed) {
      const runs = C.flatMap((c) => c.folds), wins = runs.filter((f) => f.lstm_elapsed.mae < f.persistence.mae).length;
      f.push(`<b>Residual LSTM + time in heat:</b> adding minutes elapsed in the current heat gives ${pp(regimeMae(best, "lstm_elapsed", "transition"))} pp on switching windows against ${pp(trP)} for persistence (${pp(best.summary.lstm_elapsed.mae.mean)} pp overall). It beats persistence in ${wins} of ${runs.length} fold × lookback runs, by small margins. The timing of a switch is not contained in the last minutes of voltage.`);
    }
    const thin = C.filter((c) => minWin(c) < MIN_WINDOWS);
    const thinNote = thin.map((c) => { const m = LSTMS.filter((k) => c.summary[k]).sort((x, y) => c.summary[x].mae.mean - c.summary[y].mae.mean)[0]; return c.summary[m].mae.mean < c.summary.persistence.mae.mean ? ` At a ${c.lookback}-minute lookback the ${esc(MODEL[m].short)} does score ${pp(c.summary[m].mae.mean)} against ${pp(c.summary.persistence.mae.mean)} pp, but on folds of as few as ${minWin(c)} windows, too few to call.` : ""; }).join("");
    f.push(`<b>Overall:</b> ${beats ? `the best LSTM (${esc(MODEL[bestM].short)}, ${best.lookback}-min lookback) beats persistence by ${spct(-(L.mae.mean / Pe.mae.mean - 1))}` : `no LSTM variant beats persistence`} at the lookbacks with enough test windows (${pp(L.mae.mean)} vs ${pp(Pe.mae.mean)} pp). The spread between folds (± ${pp(Pe.mae.std)} pp for persistence alone) is larger than any gap between models.${thinNote}`);
    f.push(`<b>Weekend fold:</b> the fold that covers the weekly start-up, a plateau near 65% of rated that appears nowhere in training, is where every LSTM falls furthest behind persistence. With one week of data there is a single weekend, so more data is the next step, not a larger model.`);
    f.push(`The first version of this project reported an LSTM MAE of 8.7 pp with no baseline. Repeating the last value scores ${pp(Pe.mae.mean)} pp on the same task.`);
    $("#ov-findings", root).innerHTML = f.map((x) => `<li style="margin-bottom:0.55rem">${x}</li>`).join("");
    drawHeroHeat($("#ov-heat", root));
  };

  // ================================================================ HEAT SIGNATURE (hero + operations)
  // Mean voltage per day × time-of-day bin. A molten ramp: cold steel → red heat → orange → white-hot.
  const RAMP = [[0, [26, 20, 17]], [0.2, [70, 22, 10]], [0.45, [150, 40, 8]], [0.7, [236, 92, 18]], [0.86, [255, 160, 50]], [1, [255, 232, 180]]];
  const heatColor = (v) => {
    for (let i = 1; i < RAMP.length; i++) if (v <= RAMP[i][0]) {
      const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], k = (v - a) / (b - a);
      return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * k)).join(",")})`;
    }
    return `rgb(${RAMP[RAMP.length - 1][1].join(",")})`;
  };
  const minOfDay = (m) => ((t0 + m * 60000 - monday) % 86400000) / 60000;
  function heatSig(bin) {
    const nCol = 1440 / bin, rows = new Map();
    for (let i = 0; i < T.length; i++) {
      const d = dayIdx(T[i]), c = Math.floor(minOfDay(T[i]) / bin);
      if (!rows.has(d)) rows.set(d, { sum: new Float64Array(nCol), n: new Uint16Array(nCol) });
      const r = rows.get(d); r.sum[c] += Y[i]; r.n[c]++;
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).filter(([, r]) => r.n.reduce((a, b) => a + b, 0) >= 30)
      .map(([d, r]) => ({ d, cells: Array.from(r.sum, (s, c) => (r.n[c] ? s / r.n[c] : null)), n: r.n }));
  }
  function drawHeroHeat(host) {
    const rows = heatSig(15), nCol = 96;
    const cells = rows.flatMap((r, y) => r.cells.map((v, x) => v === null ? "" : `<rect x="${x + 0.06}" y="${y + 0.08}" width="0.88" height="0.84" fill="${heatColor(v)}"/>`)).join("");
    host.innerHTML = `<svg viewBox="0 0 ${nCol} ${rows.length}" preserveAspectRatio="none">${cells}</svg>`;
  }
  function heatGrid(host, bin) {
    const rows = heatSig(bin), nCol = 1440 / bin;
    const draw = () => {
      const w = host.clientWidth || 900, lw = 92, top = 6, ch = 30, cw = (w - lw - 8) / nCol, H = top + rows.length * ch + 26;
      let s = `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="Mean voltage by day and time of day">`;
      rows.forEach((r, y) => {
        const dd = dateAt(T.find((m) => dayIdx(m) === r.d));
        s += `<text x="0" y="${top + y * ch + ch / 2 + 4}">Day ${r.d + 1} · ${DAYS[dd.getUTCDay()]}</text>`;
        r.cells.forEach((v, x) => { s += `<rect data-r="${y}" data-c="${x}" x="${lw + x * cw}" y="${top + y * ch}" width="${Math.max(1, cw - 1.5)}" height="${ch - 3}" fill="${v === null ? "var(--surface-2)" : heatColor(v)}"/>`; });
      });
      for (let hh = 0; hh <= 24; hh += 3) s += `<text x="${lw + (hh * 60 / bin) * cw}" y="${H - 6}" text-anchor="middle">${String(hh).padStart(2, "0")}:00</text>`;
      host.innerHTML = s + "</svg>";
      host.querySelector("svg").addEventListener("mousemove", (ev) => {
        const t = ev.target.closest("rect"); if (!t) return UC.hideTip();
        const r = rows[+t.dataset.r], c = +t.dataset.c, v = r.cells[c], a = c * bin;
        UC.showTip(`<div class="t-head">Day ${r.d + 1} · ${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}</div>${v === null ? `<div class="t-row"><span>no readings</span><b>—</b></div>` : `<div class="t-row"><span>mean voltage</span><b>${lvl(v)}</b></div><div class="t-row"><span>readings</span><b>${r.n[c]}</b></div>`}`, ev);
      });
      host.querySelector("svg").addEventListener("mouseleave", UC.hideTip);
    };
    draw(); new ResizeObserver(() => draw()).observe(host);
  }

  // ================================================================ OPERATIONS
  // A control-room read of the same week. Every figure is derived from the voltage feed;
  // nothing here is simulated.
  builders.operations = (root) => {
    const ON = D.config.on_threshold;
    const H = heats.map((f) => {
      let on = 0; for (let i = f.s; i < f.e; i++) if (Y[i] >= ON) on += Math.min(T[i + 1] - T[i], 2);
      return { ...f, start: T[f.s], end: T[f.e], melt: on, day: dayIdx(T[f.s]) };
    });
    const tap = []; for (let k = 1; k < H.length; k++) { const g = H[k].start - H[k - 1].start; if (g < 360) tap.push(g); }
    let onMin = 0, logged = 0; const gaps = [];
    for (let i = 1; i < T.length; i++) { const d = T[i] - T[i - 1]; if (d <= 2) { logged += d; if (Y[i - 1] >= ON) onMin += d; } else if (d > 15) gaps.push({ at: T[i - 1], len: d }); }
    const util = onMin / logged;
    const dayList = [...new Set(H.map((x) => x.day))].sort((a, b) => a - b);
    const dayName = (d) => `D${d + 1} ${DAYS[(1 + d) % 7]}`;
    const corrPct = S.corrected.length / T.length;
    const longest = gaps.reduce((a, g) => (g.len > a.len ? g : a), { len: 0, at: 0 });
    const anomalies = H.filter((x) => x.cat === "anomalous"), startups = H.filter((x) => x.cat === "weekly_startup");
    const health = [
      { nm: "Readings received", vl: `${num(T.length)}`, pct: 1, ok: true },
      { nm: "Feed stalls > 15 min", vl: `${gaps.length} · longest ${num(longest.len / 60, 1)} h`, pct: Math.min(1, gaps.length / 40), ok: gaps.length < 10 },
      { nm: "Auto-corrected readings", vl: `${S.corrected.length} · ${(corrPct * 100).toFixed(1)}%`, pct: Math.min(1, corrPct * 20), ok: corrPct < 0.02 },
      { nm: "Heats over 2 h (anomalous)", vl: `${anomalies.length} of ${H.length}`, pct: anomalies.length / H.length, ok: anomalies.length / H.length < 0.1 },
      { nm: "Time ON while logging", vl: `${(util * 100).toFixed(0)}%`, pct: util, ok: true },
    ];
    root.append(h(`${head("Operations", "Furnace operations", `Furnace state, melt time and tap-to-tap per heat, heats per day, data-feed health and an event log, all computed from the voltage series. Use the slider to move through the week.`)}
      <div class="ops-status" id="op-status"></div>
      <div class="controls" style="margin:12px 0 0"><label class="field" style="flex:1">Replay the week<input type="range" id="op-scrub" min="0" max="${T.length - 1}" value="${H[Math.floor(H.length / 2)].s + 30}" style="width:100%"></label><button class="btn" id="op-play">▶ Play</button></div>
      <div class="card" style="margin-top:12px"><div class="card-head"><div><h3>Last 3 hours</h3><p class="sub">Voltage around the replay cursor, with the ON threshold.</p></div></div><div id="op-live"></div></div>
      <div class="section-title">Shift KPIs</div>
      <div class="grid cols-4">
        <div class="card accent kpi"><span class="label">Heats this week</span><span class="value">${H.length}<small>heats</small></span><span class="detail">${num(H.length / dayList.length, 1)} per working day</span></div>
        <div class="card kpi"><span class="label">Median melt time</span><span class="value">${num(median(H.map((x) => x.melt)))}<small>min ON</small></span><span class="detail">time above ${lvl(ON)} of rated inside a heat</span></div>
        <div class="card kpi"><span class="label">Median tap-to-tap</span><span class="value">${num(median(tap))}<small>min</small></span><span class="detail">start of one heat to the next, same shift</span></div>
        <div class="card kpi"><span class="label">Exceptions</span><span class="value">${anomalies.length + startups.length}<small>flags</small></span><span class="detail">${badge("fail", anomalies.length + " anomalous")} ${badge("warn", startups.length + " start-up")}</span></div>
      </div>
      <div class="grid cols-2" style="margin-top:12px">
        <div class="card"><div class="card-head"><div><h3>Heats per day</h3><p class="sub">Stacked by category.</p></div></div>${legend(["normal", "anomalous", "weekly_startup"].map((k) => ({ box: true, color: CAT[k].color, label: CAT[k].label })))}<div id="op-perday"></div></div>
        <div class="card"><div class="card-head"><div><h3>Heat duration, in order</h3><p class="sub">Each column is one heat; the dashed lines are the median and the 2-hour anomaly limit.</p></div></div>${legend(["normal", "anomalous", "weekly_startup"].map((k) => ({ box: true, color: CAT[k].color, label: CAT[k].label })))}<div id="op-dur"></div></div>
      </div>
      <div class="card" style="margin-top:12px"><div class="card-head"><div><h3>Heat signature</h3><p class="sub">Mean voltage by day and half hour: the shift pattern, the night stops and the weekend start-up at a glance.</p></div></div><div id="op-grid" class="chart"></div>
        <div class="legend" style="margin-top:0.6rem"><span>0%</span><span style="flex:0 0 220px;height:8px;background:linear-gradient(90deg,${[0, 0.2, 0.45, 0.7, 0.86, 1].map(heatColor).join(",")})"></span><span>100% of rated</span></div></div>
      <div class="grid cols-2" style="margin-top:12px">
        <div class="card"><div class="card-head"><div><h3>Data feed health</h3><p class="sub">What a model in production would depend on.</p></div></div><div class="health">${health.map((x) => `<div class="row"><span class="nm">${esc(x.nm)}</span><span class="vl">${esc(x.vl)}</span><span class="bar"><i class="${x.ok ? "ok" : ""}" style="width:${Math.max(2, x.pct * 100).toFixed(1)}%"></i></span></div>`).join("")}</div>
          <p class="foot">Green bars are within normal range; amber bars are worth an alert. Thresholds are illustrative.</p></div>
        <div class="card"><div class="card-head"><div><h3>Event log</h3><p class="sub">Exceptions a supervisor would be paged for.</p></div></div><div class="table-wrap" style="max-height:330px;overflow-y:auto"><table class="data"><thead><tr><th>When</th><th>Event</th><th class="num">Detail</th></tr></thead><tbody id="op-log"></tbody></table></div></div>
      </div>`));

    // event log
    const ev = [
      ...anomalies.map((x) => ({ t: x.start, b: badge("fail", "Anomalous heat"), d: `${num(x.dur_h * 60)} min · peak ${lvl(x.peak)}` })),
      ...startups.map((x) => ({ t: x.start, b: badge("warn", "Weekly start-up"), d: `plateau ${lvl(x.peak)}` })),
      ...gaps.filter((g) => g.len > 60).map((g) => ({ t: g.at, b: badge("neutral", "Feed stalled"), d: `${num(g.len / 60, 1)} h without data` })),
    ].sort((a, b) => a.t - b.t);
    $("#op-log", root).innerHTML = ev.map((e) => `<tr><td class="mono">${esc(tLabel(e.t, true))}</td><td>${e.b}</td><td class="num">${esc(e.d)}</td></tr>`).join("");

    UC.columns($("#op-perday", root), {
      height: 240, cats: dayList.map(dayName), stacked: true, yLabel: "heats",
      series: ["normal", "anomalous", "weekly_startup"].map((k) => ({ name: CAT[k].label, color: CAT[k].color, values: dayList.map((d) => H.filter((x) => x.day === d && x.cat === k).length) })),
      aria: "Heats per day by category",
    });
    const medDur = median(H.map((x) => x.dur_h * 60));
    UC.columns($("#op-dur", root), {
      height: 240, cats: H.map((x) => "#" + (x.i + 1)), tickEvery: 10, fmt: (v) => num(v), yLabel: "minutes",
      series: [{ name: "duration", values: H.map((x) => x.dur_h * 60), colors: H.map((x) => CAT[x.cat].color), color: "--s3" }],
      refs: [{ y: medDur, label: `median ${num(medDur)} min`, color: "--ink-3", left: true }, { y: D.config.anomalous_hours * 60, label: "2 h limit", color: "--bad" }],
      tip: (k) => { const x = H[k]; return `<div class="t-head">Heat #${x.i + 1} · ${esc(CAT[x.cat].label)}</div><div class="t-row"><span>start</span><b>${esc(tLabel(x.start, true))}</b></div><div class="t-row"><span>duration</span><b>${num(x.dur_h * 60)} min</b></div><div class="t-row"><span>melt (ON)</span><b>${num(x.melt)} min</b></div><div class="t-row"><span>peak</span><b>${lvl(x.peak)}</b></div>`; },
      aria: "Duration of every heat",
    });
    heatGrid($("#op-grid", root), 30);

    // status + scrubber
    const scrub = $("#op-scrub", root), status = $("#op-status", root);
    const setAt = (i) => {
      const v = Y[i], m = T[i], st = v >= ON ? "Melting" : v > D.config.null_threshold ? "Holding" : "Off";
      const cur = F.find((f) => f.s <= i && i <= f.e);
      const prev = H.filter((x) => x.end < m).pop();
      status.innerHTML = `
        <div class="state"><span class="lamp ${st === "Off" ? "off" : ""}"></span><div><div class="lbl">Furnace_01 · ${esc(tLabel(m, true))}</div><div class="big">${st}</div></div></div>
        <div><div class="lbl">Voltage</div><div class="big">${lvl(v)}<small>of rated</small></div><div class="sub2">ON above ${lvl(ON)}</div></div>
        <div><div class="lbl">Current heat</div><div class="big">${cur && cur.cat !== "idle" ? "#" + (cur.i + 1) : "—"}</div><div class="sub2">${cur && cur.cat !== "idle" ? `${num(m - T[cur.s])} min in · ${esc(CAT[cur.cat].label)}` : prev ? `last heat ended ${num((m - prev.end) / 60, 1)} h ago` : "no heat yet"}</div></div>
        <div><div class="lbl">Heats so far</div><div class="big">${H.filter((x) => x.start <= m).length}<small>/ ${H.length}</small></div><div class="sub2">${anomalies.filter((x) => x.start <= m).length} anomalous</div></div>`;
      UC.series($("#op-live", root), {
        height: 200, x: { min: m - 180, max: m, ticks: timeTicks, fmt: tickFmt(180) }, y: { min: 0, max: 1, fmt: lvl },
        lines: [{ name: "voltage", x: T, y: Y, color: "--accent", width: 2, step: true, gap: 15 }],
        hlines: [{ y: ON, label: "ON", color: "--neutral" }], vlines: [{ x: m, label: "now", color: "--accent-2" }],
        aria: "Voltage in the three hours before the replay cursor",
      });
    };
    scrub.addEventListener("input", () => setAt(+scrub.value));
    let timer = null; const btn = $("#op-play", root);
    btn.addEventListener("click", () => {
      if (timer) { clearInterval(timer); timer = null; btn.textContent = "▶ Play"; return; }
      btn.textContent = "❚❚ Pause";
      timer = setInterval(() => { const n = (+scrub.value + 4) % T.length; scrub.value = n; setAt(n); }, 60);
    });
    setAt(+scrub.value);
  };

  // ================================================================ EQUIPMENT HEALTH
  // Furnace: real data, health index per heat. Compressed-air units: simulated (D.fleet.simulated).
  const FIG = {
    furnace: (glow) => `<svg viewBox="0 0 120 110" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
      <ellipse cx="60" cy="24" rx="30" ry="7" fill="${glow}" stroke="none" opacity="0.9"/><ellipse cx="60" cy="24" rx="30" ry="7"/>
      <path d="M30 24 L35 84 Q60 92 85 84 L90 24"/>${[34, 44, 54, 64, 74].map((y) => `<path d="M${28 + (y - 24) / 12} ${y} Q60 ${y + 8} ${92 - (y - 24) / 12} ${y}" stroke="var(--accent)" opacity="0.8"/>`).join("")}
      <path d="M22 92 H98 M28 92 V102 M92 92 V102 M90 30 H104 V60 M30 30 H16 V60"/></svg>`,
    compressor: () => `<svg viewBox="0 0 120 110" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
      <rect x="14" y="20" width="78" height="70" rx="2"/>${[30, 38, 46, 54].map((y) => `<path d="M24 ${y} H58"/>`).join("")}<rect x="66" y="28" width="18" height="30" rx="1"/>
      <circle cx="75" cy="72" r="9"/><path d="M75 63 V81 M66 72 H84"/><path d="M92 40 H106 V14 H96"/><path d="M14 90 V98 M92 90 V98"/></svg>`,
    piston: () => `<svg viewBox="0 0 120 110" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
      <rect x="12" y="62" width="96" height="30" rx="15"/><rect x="26" y="30" width="26" height="22" rx="2"/><path d="M30 30 V22 H48 V30"/>
      <circle cx="80" cy="42" r="12"/><path d="M52 42 H68 M39 52 V62 M80 54 V62 M24 92 V100 M96 92 V100"/></svg>`,
    dryer: () => `<svg viewBox="0 0 120 110" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
      <rect x="30" y="10" width="56" height="88" rx="2"/><rect x="40" y="20" width="20" height="10" rx="1"/>${[44, 52, 60, 68, 76].map((y) => `<path d="M40 ${y} H76"/>`).join("")}
      <path d="M86 28 H104 M86 80 H104 M16 28 H30 M16 80 H30"/><circle cx="72" cy="25" r="3"/></svg>`,
  };
  const hColor = (s) => (s === null || s === undefined ? "--neutral" : s >= 80 ? "--good" : s >= 60 ? "--warn" : "--bad");
  function gauge(score, label) {
    const v = score ?? 0, a = Math.PI * (1 - v / 100), x = 60 + 46 * Math.cos(a), y = 58 - 46 * Math.sin(a);
    return `<svg class="gauge" viewBox="0 0 120 70" aria-label="${esc(label)}: ${score ?? "no data"}">
      <path d="M14 58 A46 46 0 0 1 106 58" stroke="var(--surface-3)" stroke-width="9" fill="none"/>
      ${score === null || score === undefined ? "" : `<path d="M14 58 A46 46 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" stroke="var(${hColor(score)})" stroke-width="9" fill="none"/>`}
      <text x="60" y="54" text-anchor="middle" class="g-val">${score === null || score === undefined ? "—" : Math.round(score)}</text>
      <text x="60" y="68" text-anchor="middle" class="g-lbl">${esc(label)}</text></svg>`;
  }
  const compBars = (c, names) => `<div class="health">${Object.entries(names).map(([k, nm]) => { const v = c ? c[k] : null; return `<div class="row"><span class="nm">${esc(nm)}</span><span class="vl">${v === null || v === undefined ? "—" : Math.round(v * 100)}</span><span class="bar"><i class="${v >= 0.8 ? "ok" : ""}" style="width:${v === null || v === undefined ? 0 : Math.max(2, v * 100)}%"></i></span></div>`; }).join("")}</div>`;

  builders.equipment = (root) => {
    const HL = D.health, FL = D.fleet, TH = FL.threshold, ON = D.config.on_threshold;
    const HH = HL.heats, last = HH[HH.length - 1];
    const fcast = HL.forecast;
    const yEnd = Y[Y.length - 1], fState = yEnd >= ON ? "running" : "stopped";
    const M = FL.machines;
    const st = { running: 0, stopped: 0, idle: 0, no_data: 0 }; M.forEach((m) => st[m.status]++); st[fState]++;
    const alerts = M.filter((m) => m.health.days_to_threshold !== null);
    const kwNow = M.reduce((a, m) => a + (m.status === "no_data" ? 0 : m.power_now), 0);
    const kwh = M.reduce((a, m) => a + m.energy_kwh, 0);
    const dayLbl = (k) => `Day ${k + 1}`;
    const STATUS = { running: ["pass", "Running"], stopped: ["neutral", "Stopped"], idle: ["neutral", "Standby"], no_data: ["warn", "No data"] };

    root.append(h(`${head("Equipment", "Equipment health", `Status, energy and a 0–100 health index per machine, with a forecast of when each one reaches the maintenance threshold (${TH}). The furnace index is computed per heat from the voltage series; the compressed-air units are simulated from the furnace's own shift pattern.`)}
      <div class="ops-status">
        <div class="state"><span class="lamp ${alerts.length ? "" : "off"}"></span><div><div class="lbl">Plant · end of week</div><div class="big">${alerts.length ? alerts.length + " alert" + (alerts.length > 1 ? "s" : "") : "No alerts"}</div></div></div>
        <div><div class="lbl">Machines</div><div class="big">${st.running}<small>running</small></div><div class="sub2">${st.stopped + st.idle} stopped or standby · ${st.no_data} without data</div></div>
        <div><div class="lbl">Active power now</div><div class="big">${num(kwNow, 1)}<small>kW</small></div><div class="sub2">compressed-air units</div></div>
        <div><div class="lbl">Energy this week</div><div class="big">${num(kwh)}<small>kWh</small></div><div class="sub2">compressed-air units</div></div>
      </div>

      <div class="section-title">Induction furnace</div>
      <div class="machine card ${last.roll < TH ? "accent" : ""}">
        <div class="m-id"><div class="m-fig" style="color:var(--ink-2)">${FIG.furnace(fState === "running" ? "var(--accent)" : "var(--surface-3)")}</div>
          <div><span class="eyebrow">FURNACE-01</span><h3>Induction furnace</h3>${badge(STATUS[fState][0], STATUS[fState][1])}</div>
          <dl class="m-facts"><dt>Heats</dt><dd>${HH.length}</dd><dt>Last heat</dt><dd>#${last.i + 1}</dd><dt>Reference plateau</dt><dd>${lvl(HL.reference.plateau)}</dd><dt>Median duration</dt><dd>${num(HL.reference.median_duration_h * 60)} min</dd></dl></div>
        <div class="m-health">${gauge(last.roll, "health · 5-heat mean")}
          <p class="foot" style="margin:0.2rem 0 0.7rem">Next ${fcast.score.length} heats: <b>${num(fcast.score[fcast.score.length - 1])}</b> (${num(fcast.lo[fcast.lo.length - 1])}–${num(fcast.hi[fcast.hi.length - 1])}). ${fcast.significant ? `Trend ${fcast.slope > 0 ? "+" : ""}${num(fcast.slope, 1)} per heat over the last 20.` : "No significant trend over the last 20 heats."}</p>
          ${compBars(last, { dur: "Duration vs median", plat: "Plateau level", stab: "Voltage stability ON" })}</div>
        <div class="m-chart"><div class="legend"><span><i style="background:var(--ink-3)"></i>per heat</span><span><i style="background:var(--accent)"></i>5-heat mean</span><span><i class="dash" style="color:var(--accent-2)"></i>forecast and 90% band</span><span><i class="dash" style="color:var(--bad)"></i>maintenance threshold</span></div><div id="eq-furnace"></div></div>
      </div>

      <div class="section-title">Compressed air ${badge("info", "Simulated data")}</div>
      <p class="muted" style="margin:-0.4rem 0 1rem;font-size:0.88rem">The plant's compressors and dryers are not in the dataset. They are simulated on a 5-minute grid: air demand follows the furnace shifts, C-01 wears over the week (loaded current rises for the same demand), D-02 loses its data feed and C-03 is a standby unit with one test run. The health index weighs current drift at equal demand (35%), current noise (20%), start frequency (15%), supply-voltage stability (10%) and data completeness (20%).</p>
      <div id="eq-fleet" style="display:grid;gap:12px"></div>`));

    // furnace health chart, x = heat number
    const xs = HH.map((r) => r.i + 1), nx = xs[xs.length - 1];
    const fx = fcast.score.map((_, k) => nx + k + 1);
    UC.series($("#eq-furnace", root), {
      height: 250, x: { min: xs[0], max: fx[fx.length - 1], fmt: (v) => "#" + Math.round(v) }, y: { min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100], fmt: (v) => String(v) },
      lines: [
        { name: "per heat", x: xs, y: HH.map((r) => r.score), color: "--ink-3", width: 1 },
        { name: "5-heat mean", x: xs, y: HH.map((r) => r.roll), color: "--accent", width: 2.4 },
        { name: "forecast", x: [nx].concat(fx), y: [last.roll].concat(fcast.score), color: "--accent-2", width: 2, dash: true },
        { name: "band low", x: fx, y: fcast.lo, color: "--accent-2", width: 1, dash: true },
        { name: "band high", x: fx, y: fcast.hi, color: "--accent-2", width: 1, dash: true },
      ],
      hlines: [{ y: TH, label: "maint.", color: "--bad" }],
      aria: "Furnace health index per heat with forecast",
    });

    // fleet cards
    const host = $("#eq-fleet", root);
    const G = M[0].v.map((_, k) => FL.t0 + k * FL.step);
    M.forEach((m, j) => {
      const H = m.health, valid = H.score.filter((s) => s !== null), now = valid[valid.length - 1];
      const lastDay = H.days[H.score.lastIndexOf(now)];
      const fdays = H.forecast.score.map((_, k) => lastDay + k + 1);
      const [bc, bt] = STATUS[m.status];
      const alert = H.days_to_threshold !== null;
      const card = h(`<div class="machine card ${alert ? "accent" : ""}">
        <div class="m-id"><div class="m-fig">${FIG[m.kind]()}</div>
          <div><span class="eyebrow">${esc(m.id)}</span><h3>${esc(m.name)}</h3>${badge(bc, m.status === "no_data" ? `No data since ${tLabel(m.last_seen, true)}` : bt)} ${alert ? badge("fail", `Maintenance in ~${num(H.days_to_threshold, 0)} day${H.days_to_threshold >= 1.5 ? "s" : ""}`) : ""}</div>
          <dl class="m-facts"><dt>Power now</dt><dd>${m.status === "no_data" ? "—" : num(m.power_now, 1) + " kW"}</dd><dt>Energy, week</dt><dd>${num(m.energy_kwh)} kWh</dd><dt>Run hours</dt><dd>${num(m.run_h, 1)} h</dd><dt>Starts</dt><dd>${m.starts}</dd></dl></div>
        <div class="m-health">${gauge(now, "health · latest day")}<div id="eq-h${j}"></div>
          ${compBars(H.components.filter(Boolean).pop(), { drift: "Current at equal demand", noise: "Current noise", cycling: "Start frequency", voltage: "Supply voltage", data: "Data completeness" })}</div>
        <div class="m-chart"><div class="legend"><span><i style="background:var(--s1)"></i>voltage</span><span><i style="background:var(--accent)"></i>current</span><span class="muted">% of nominal (${FL.nominal_v} V · ${m.rated_a} A)</span></div><div id="eq-c${j}"></div></div>
      </div>`);
      host.append(card);
      UC.series($("#eq-h" + j, root), {
        height: 120, x: { min: H.days[0], max: fdays[fdays.length - 1], fmt: (v) => "D" + (Math.round(v) + 1) }, y: { min: 0, max: 100, ticks: [0, 60, 100], fmt: String },
        lines: [
          { name: "health", x: H.days, y: H.score.map((s) => (s === null ? NaN : s)), color: hColor(now), width: 2.2 },
          { name: "forecast", x: [lastDay].concat(fdays), y: [now].concat(H.forecast.score), color: "--accent-2", width: 1.6, dash: true },
        ],
        hlines: [{ y: TH, label: "", color: "--bad" }], aria: `${m.id} health by day with forecast`,
      });
      UC.series($("#eq-c" + j, root), {
        height: 230, x: { min: 0, max: G[G.length - 1], ticks: timeTicks, fmt: tickFmt(G[G.length - 1]) }, y: { min: 0, max: 1.3, ticks: [0, 0.5, 1], fmt: (v) => Math.round(v * 100) + "%" },
        lines: [
          { name: "voltage", x: G, y: m.v.map((v) => (v === null ? NaN : v / FL.nominal_v)), color: "--s1", width: 1.2 },
          { name: "current", x: G, y: m.i.map((v) => (v === null ? NaN : v / m.rated_a)), color: "--accent", width: 1, step: true },
        ],
        aria: `${m.id} voltage and current over the week`,
      });
    });
  };

  // ================================================================ SIGNAL
  builders.signal = (root) => {
    const nDays = dayIdx(T[T.length - 1]) + 1;
    const perDay = Array.from({ length: nDays }, (_, d) => T.filter((m) => dayIdx(m) === d).length);
    const opts = [{ value: "all", label: "Whole week" }].concat(perDay.map((n, d) => ({ value: d, n, label: `Day ${d + 1} · ${DAYS[(1 + d) % 7]}` })).filter((o) => o.n >= 60));
    root.append(h(`${head("The signal", "Voltage and heat segmentation", `Voltage as a share of the furnace's rated value. The furnace idles around <b>18%</b> and heats near <b>92%</b>; a <b>heat</b> (fornada) runs from the first rise until voltage stays null for ${D.config.separation_minutes} minutes. Click a shaded band for its details.`)}
      <div class="controls">${seg("sg-day", opts, "all")}</div>
      <div class="card"><div class="card-head"><div><h3>Voltage, % of rated</h3><p class="sub" id="sg-sub"></p></div></div>
        ${legend(Object.values(CAT).map((c) => ({ box: true, color: c.color, label: c.label })).concat([{ color: "--bad", box: true, label: "Auto-corrected reading" }]))}
        <div id="sg-chart"></div></div>
      <div class="grid cols-2" style="margin-top:14px">
        <div class="card"><h3>Duration and peak of every heat</h3><p class="sub">Good heats reach ~92% and finish within ${D.config.anomalous_hours} h; the weekend start-up runs long at a lower plateau.</p><div id="sg-scatter"></div></div>
        <div class="card"><h3>Heats by category</h3><p class="sub">Counted over the whole week. Idle segments are on-but-not-melting periods and never enter a forecast window as heats.</p><div id="sg-bars"></div>
          <div class="callout" style="margin-top:1rem">Thresholds: null ≤ ${lvl(D.config.null_threshold)} · heating ≥ ${lvl(D.config.heating_threshold)} · full plateau ≥ ${lvl(D.config.weekly_peak_max)} · anomalous &gt; ${D.config.anomalous_hours} h.</div></div>
      </div>`));
    const bands = F.map((f) => ({ x0: T[f.s], x1: T[f.e], color: CAT[f.cat].color, opacity: 0.2, tip: `<div class="t-head">Heat #${f.i + 1} · ${esc(CAT[f.cat].label)}</div><div class="t-row"><span>start</span><b>${esc(tLabel(T[f.s], true))}</b></div><div class="t-row"><span>duration</span><b>${num(f.dur_h * 60)} min</b></div><div class="t-row"><span>peak</span><b>${lvl(f.peak)}</b></div>` }));
    const dots = S.corrected.map((i) => ({ x: T[i], y: Y[i], color: "--bad", r: 2.6 }));
    function draw(v) {
      const host = $("#sg-chart", root); host.innerHTML = "";
      const lo = v === "all" ? T[0] : Math.max(T[0], (monday - t0) / 60000 + Number(v) * 1440), hi = v === "all" ? T[T.length - 1] : Math.min(T[T.length - 1], lo + 1440);
      const inRange = F.filter((f) => T[f.e] >= lo && T[f.s] <= hi);
      $("#sg-sub", root).textContent = `${tLabel(lo, true)} → ${tLabel(hi, true)} · ${inRange.filter((f) => f.cat !== "idle").length} heats in view`;
      UC.series(host, {
        height: 320, x: { min: lo, max: hi, ticks: timeTicks, fmt: tickFmt(hi - lo) }, y: { min: 0, max: 1, fmt: lvl },
        bands, dots, lines: [{ name: "voltage", x: T, y: Y, color: "--ink", width: 1.2, step: true, gap: 15 }],
        hlines: [{ y: D.config.on_threshold, label: "ON", color: "--neutral" }],
        aria: "Furnace voltage over the week with heats shaded",
      });
    }
    onSeg(root, "sg-day", draw); draw("all");
    UC.scatter($("#sg-scatter", root), {
      height: 300, x: { label: "duration (min)", fmt: (v) => num(v) }, y: { label: "peak (% of rated)", fmt: lvl },
      points: F.map((f) => ({ x: f.dur_h * 60, y: f.peak, color: CAT[f.cat].color, tip: `<div class="t-head">Heat #${f.i + 1} · ${esc(CAT[f.cat].label)}</div><div class="t-row"><span>duration</span><b>${num(f.dur_h * 60)} min</b></div><div class="t-row"><span>peak</span><b>${lvl(f.peak)}</b></div>` })),
    });
    UC.bars($("#sg-bars", root), { rows: Object.entries(CAT).map(([k, c]) => ({ label: c.label, value: catCount(k), color: c.color })), labelW: 170 });
  };

  // ================================================================ REPLAY
  builders.replay = (root) => {
    const withReplay = C.filter((c) => c.replay && c.replay.origin.length);
    let cfg = withReplay.find((c) => c === best) || withReplay[0], mdl = bestM, k = 0, timer = null;
    const lastFold = P.folds[P.folds.length - 1];
    root.append(h(`${head("Forecast replay", "Forecasts on the last fold", `The last walk-forward fold tests on heats from <b>${esc(tLabel((new Date(lastFold.test_start + "Z") - t0) / 60000, true))}</b> to <b>${esc(tLabel((new Date(lastFold.test_end + "Z") - t0) / 60000, true))}</b>, which no model saw in training. At each origin the model gets the last <i>lookback</i> minutes and forecasts the next ${cfg.horizon}. Press <b>Space</b> to play, <b>← →</b> to step, <b>T</b> to jump to the next ON/OFF switch.`)}
      <div class="controls">
        <label class="field">Model${seg("rp-m", LSTMS.map((m) => ({ value: m, label: MODEL[m].short.replace(/^LSTM /, "") })), mdl)}</label>
        <label class="field">Lookback${seg("rp-lb", withReplay.map((c) => ({ value: c.lookback, label: c.lookback + " min" })), cfg.lookback)}</label>
        <label class="field" style="flex:1;min-width:240px">Window <input type="range" id="rp-slider" min="0" value="0" style="width:100%"></label>
        <button class="btn" id="rp-play" type="button">Play</button>
        <button class="btn" id="rp-next" type="button">Next switch →</button>
      </div>
      <div class="card"><div class="card-head"><div><h3 id="rp-title"></h3><p class="sub" id="rp-sub"></p></div><div id="rp-badge"></div></div>
        <div id="rp-legend"></div>
        <div id="rp-chart"></div></div>
      <div class="grid cols-3" style="margin-top:14px" id="rp-kpis"></div>`));
    const slider = $("#rp-slider", root);
    const isTransition = (o) => { const last = Y[o - 1] >= 0.5; for (let j = 0; j < cfg.horizon; j++) if ((Y[o + j] >= 0.5) !== last) return true; return false; };
    function render() {
      const R = cfg.replay, o = R.origin[k], H = cfg.horizon, lb = cfg.lookback;
      const fx = Array.from({ length: H }, (_, j) => T[o + j]);
      const actual = fx.map((_, j) => Y[o + j]), lstm = R[mdl][k], pers = fx.map(() => Y[o - 1]);
      const mae = (p) => p.reduce((s, v, j) => s + Math.abs(v - actual[j]), 0) / H;
      const mL = mae(lstm), mP = mae(pers), tr = isTransition(o);
      const lo = T[o - 1] - lb - 30, hi = T[o - 1] + H + 15;
      $("#rp-title", root).textContent = `Origin ${tLabel(T[o], true)}`;
      $("#rp-sub", root).textContent = `Window ${k + 1} of ${R.origin.length} · ${MODEL[mdl].label} · lookback ${lb} min · horizon ${H} min`;
      $("#rp-legend", root).innerHTML = legend([{ color: "--ink", label: "Actual" }, { color: MODEL[mdl].color, label: MODEL[mdl].short + " forecast", dash: true }, { color: MODEL.persistence.color, label: "Persistence", dash: true }, { color: "--accent", box: true, label: "Lookback the model sees" }]);
      $("#rp-badge", root).innerHTML = tr ? badge("warn", "ON/OFF switch in horizon") : badge("neutral", "steady");
      const host = $("#rp-chart", root); host.innerHTML = "";
      UC.series(host, {
        height: 320, x: { min: lo, max: hi, ticks: timeTicks, fmt: tickFmt(hi - lo) }, y: { min: 0, max: 1, fmt: lvl },
        bands: [{ x0: T[o - lb], x1: T[o - 1], color: "--accent", opacity: 0.08 }],
        lines: [
          { name: "actual", x: T, y: Y, color: "--ink", width: 1.6, step: true, gap: 15 },
          { name: MODEL[mdl].short, x: [T[o - 1]].concat(fx), y: [Y[o - 1]].concat(lstm), color: MODEL[mdl].color, width: 2.4, dash: true },
          { name: "persistence", x: [T[o - 1]].concat(fx), y: [Y[o - 1]].concat(pers), color: MODEL.persistence.color, width: 2, dash: true },
        ],
        vlines: [{ x: T[o - 1], label: "now", color: "--accent" }],
        hoverTol: 1.5, aria: "Forecast replay chart",
      });
      $("#rp-kpis", root).innerHTML = `
        <div class="card kpi"><span class="label">${esc(MODEL[mdl].short)} · this window</span><span class="value">${pp(mL)}<small>pp MAE</small></span><span class="detail">${mL < mP ? badge("pass", "beats persistence here") : mL > mP ? badge("fail", "persistence wins here") : badge("tie", "tie")}</span></div>
        <div class="card kpi"><span class="label">Persistence · this window</span><span class="value">${pp(mP)}<small>pp MAE</small></span><span class="detail">repeats ${lvl(Y[o - 1])} for ${H} minutes</span></div>
        <div class="card kpi"><span class="label">${esc(MODEL[mdl].short)} · whole fold</span><span class="value">${pp(cfg.folds[cfg.folds.length - 1][mdl].mae)}<small>pp MAE</small></span><span class="detail">persistence ${pp(cfg.folds[cfg.folds.length - 1].persistence.mae)} pp on the same ${num(cfg.folds[cfg.folds.length - 1][mdl].n)} windows</span></div>`;
      slider.value = k;
    }
    function setCfg(lb) { cfg = withReplay.find((c) => String(c.lookback) === String(lb)); slider.max = cfg.replay.origin.length - 1; k = Math.min(k, cfg.replay.origin.length - 1); render(); }
    function nextSwitch() { const R = cfg.replay; for (let j = 1; j <= R.origin.length; j++) { const n = (k + j) % R.origin.length; if (isTransition(R.origin[n])) { k = n; render(); return; } } }
    function play(on) { if (timer) { clearInterval(timer); timer = null; } if (on) timer = setInterval(() => { k = (k + 1) % cfg.replay.origin.length; render(); }, 350); $("#rp-play", root).textContent = timer ? "Pause" : "Play"; }
    onSeg(root, "rp-lb", setCfg);
    onSeg(root, "rp-m", (m) => { mdl = m; render(); });
    slider.addEventListener("input", () => { k = Number(slider.value); render(); });
    $("#rp-play", root).addEventListener("click", () => play(!timer));
    $("#rp-next", root).addEventListener("click", nextSwitch);
    document.addEventListener("keydown", (e) => {
      if (panel("replay").hidden || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== "range") return;
      if (e.key === " ") { e.preventDefault(); play(!timer); }
      else if (e.key === "ArrowRight") { k = Math.min(cfg.replay.origin.length - 1, k + 1); render(); }
      else if (e.key === "ArrowLeft") { k = Math.max(0, k - 1); render(); }
      else if (e.key.toLowerCase() === "t") nextSwitch();
    });
    setCfg(cfg.lookback);
    const first = cfg.replay.origin.findIndex((o) => isTransition(o)); if (first >= 0) { k = first; render(); }
  };

  // ================================================================ BENCHMARK
  builders.benchmark = (root) => {
    root.append(h(`${head("Benchmark", "LSTM variants and baselines", `Each number is the mean over <b>${P.n_folds} walk-forward folds</b>; error bars show the fold-to-fold spread (± 1 SD). Errors are in <b>percentage points of rated voltage</b> (pp): an MAE of 5 pp means the forecast misses by 5% of rated, on average, over the ${best.horizon} steps.`)}
      <div class="controls"><label class="field">Lookback${seg("bm-lb", C.map((c) => ({ value: c.lookback, label: c.lookback + " min" })), best.lookback)}</label></div>
      <div class="grid" id="bm-kpis" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))"></div>
      <div class="grid cols-2" style="margin-top:14px">
        <div class="card"><h3>Error by step ahead</h3><p class="sub">Persistence is perfect one minute ahead and degrades as the horizon opens up; this is where a learned model can add something.</p><div id="bm-steps"></div></div>
        <div class="card"><h3>Steady windows vs ON/OFF switches</h3><p class="sub" id="bm-reg-sub"></p><div id="bm-regime"></div></div>
      </div>
      <div class="section-title">Fold by fold</div>
      <div class="card"><div class="table-wrap" id="bm-folds"></div><p class="foot muted" style="margin:0.8rem 0 0;font-size:0.86rem">Skill = 1 − MAE / MAE of persistence. Positive means the model beats persistence.</p></div>
      <div class="section-title">How much history to give the model</div>
      <div class="card"><p class="sub">Mean error of every model per lookback (± 1 SD across folds). A longer lookback means fewer windows per heat, both to train on and to test on, so the comparison is only fair within one lookback. ${C.filter((c) => minWin(c) < MIN_WINDOWS).map((c) => `At ${c.lookback} min some folds have only ${minWin(c)} test windows; those scores are reported, not used for the headline.`).join(" ")}</p><div id="bm-lookback"></div></div>`));
    function render(lb) {
      const c = C.find((x) => String(x.lookback) === String(lb)), s = c.summary;
      const k = (m) => s[m];
      $("#bm-kpis", root).innerHTML = Object.keys(MODEL).filter((m) => s[m]).map((m) => `<div class="card kpi ${m === bestM ? "accent" : ""}"><span class="label">${esc(MODEL[m].label)}</span><span class="value">${pp(k(m).mae.mean)}<small>pp MAE</small></span><span class="detail">RMSE ${pp(k(m).rmse.mean)} pp · skill ${spct(k(m).skill.mean, 1)}</span></div>`).join("") +
        `<div class="card kpi"><span class="label">Test windows</span><span class="value">${num(c.folds.reduce((a, f) => a + f.lstm.n, 0))}</span><span class="detail">${num(transShare(c) * 100)}% contain an ON/OFF switch</span></div>`;
      const steps = $("#bm-steps", root); steps.innerHTML = "";
      UC.line(steps, {
        height: 290, x: { label: "minutes ahead", name: "step" }, y: { fmt: (v) => pp(v) + " pp", min: 0 },
        series: Object.keys(MODEL).filter((m) => s[m]).map((m) => ({ name: MODEL[m].label, color: MODEL[m].color, marker: false, points: s[m].mae_by_step.map((v, i) => ({ x: i + 1, y: v })) })),
        aria: "MAE by step ahead",
      });
      steps.insertAdjacentHTML("afterbegin", legend(Object.keys(MODEL).filter((m) => s[m]).map((m) => ({ color: MODEL[m].color, label: MODEL[m].label }))));
      $("#bm-reg-sub", root).innerHTML = `Persistence is exact while the furnace holds a plateau; switches carry most of the error. ${num(transShare(c) * 100)}% of the test windows contain one.`;
      const reg = $("#bm-regime", root); reg.innerHTML = "";
      const rows = [];
      for (const r of ["steady", "transition"]) for (const m of Object.keys(MODEL)) if (s[m]) {
        const v = s[m].mae_by_regime[r];
        rows.push({ label: `${r === "steady" ? "Steady" : "Switch"} · ${MODEL[m].short}`, value: v.mean, lo: Math.max(0, v.mean - v.std), hi: v.mean + v.std, color: MODEL[m].color });
      }
      UC.bars(reg, { rows, fmt: (v) => pp(v) + " pp", labelW: 260, rowH: 30 });
      $("#bm-folds", root).innerHTML = `<table class="data"><thead><tr><th>Fold</th><th>Test period</th><th class="num">Train heats</th><th class="num">Windows</th><th class="num">Switches</th>${models(s).map((m) => `<th class="num">${esc(MODEL[m].tiny)}</th>`).join("")}<th class="num">Best LSTM skill</th></tr></thead><tbody>${c.folds.map((f, i) => {
        const pr = P.folds[i], rn = f.persistence.regime_n, sh = (rn.transition || 0) / ((rn.transition || 0) + (rn.steady || 0));
        const a = (new Date(pr.test_start + "Z") - t0) / 60000, b = (new Date(pr.test_end + "Z") - t0) / 60000;
        return `<tr><td>${i + 1}</td><td style="white-space:nowrap">${esc(tLabel(a))} → ${esc(tLabel(b))}</td><td class="num">${pr.train_fornadas}</td><td class="num">${num(f.lstm.n)}</td><td class="num">${num(sh * 100)}%</td>${Object.keys(MODEL).filter((m) => f[m]).map((m) => `<td class="num">${pp(f[m].mae, 2)}</td>`).join("")}${(() => { const sk = Math.max(...LSTMS.filter((m) => f[m]).map((m) => f[m].skill)); return `<td class="num">${badge(sk > 0 ? "pass" : "fail", spct(sk, 0))}</td>`; })()}</tr>`;
      }).join("")}</tbody></table>`;
    }
    onSeg(root, "bm-lb", render); render(best.lookback);
    UC.bars($("#bm-lookback", root), {
      rows: C.flatMap((c) => models(c.summary).filter((m) => m !== "window_mean").map((m) => {
        const s = c.summary[m], tw = MODEL[m].lstm ? c.training.reduce((a, t) => a + t[m].train_windows, 0) / c.training.length : null;
        return { label: `${c.lookback} min · ${MODEL[m].short}`, value: s.mae.mean, lo: Math.max(0, s.mae.mean - s.mae.std), hi: s.mae.mean + s.mae.std, color: MODEL[m].color,
          tip: `<div class="t-head">${esc(MODEL[m].label)} · lookback ${c.lookback} min</div><div class="t-row"><span>MAE</span><b>${pp(s.mae.mean, 2)} ± ${pp(s.mae.std, 2)} pp</b></div><div class="t-row"><span>skill</span><b>${spct(s.skill.mean, 1)}</b></div>${tw ? `<div class="t-row"><span>train windows / fold</span><b>${num(tw)}</b></div>` : ""}<div class="t-row"><span>test windows</span><b>${num(c.folds.reduce((a, f) => a + f.persistence.n, 0))}</b></div>` };
      })),
      fmt: (v) => pp(v) + " pp", labelW: 280, rowH: 28,
    });
  };

  // ================================================================ METHODS
  builders.methods = (root) => {
    root.append(h(`${head("Methods & limits", "Evaluation protocol and limits", "")}
      <div class="grid cols-2">
        <div class="card"><h3>Evaluation protocol</h3>
          <ul style="padding-left:1.1rem;margin:0.6rem 0 0">
            <li><b>Heat-aware windows.</b> The series is cut into heats; every lookback → horizon window lives inside one heat, so no window spans a shutdown or a data outage.</li>
            <li><b>Walk-forward folds.</b> The last 40% of the week is split into ${P.n_folds} consecutive test blocks. Each fold trains on every heat before its block (the last 15% of those drive early stopping) and tests on the block. Whole heats are assigned to one side, never split.</li>
            <li><b>Baselines on the same windows.</b> Persistence repeats the last reading; the moving mean repeats the mean of the last 10 minutes. Skill = 1 − MAE / MAE<sub>persistence</sub>.</li>
            <li><b>Two regimes.</b> A window is a <i>switch</i> if the furnace crosses the ${lvl(D.config.on_threshold)} ON threshold inside the horizon, otherwise <i>steady</i>.</li>
            <li><b>Model.</b> One LSTM layer (${P.lstm_units} units) → dropout 0.2 → dense ${best.horizon}-step output, Adam, up to ${P.epochs_max} epochs with early stopping (patience 8), seed ${P.seed}. Three variants, each changing one thing:
              <ul style="padding-left:1.1rem;margin:0.3rem 0 0">
                <li><i>original</i>: voltage level in, absolute levels out, MSE loss;</li>
                <li><i>residual</i>: level and offset from the last reading in, the change from the last reading out, MAE loss (the metric it is scored on);</li>
                <li><i>+ time in heat</i>: as residual, plus minutes elapsed in the current heat, which is known at forecast time.</li>
              </ul></li>
          </ul></div>
        <div class="card"><h3>The first version, and what it taught</h3>
          <p class="sub" style="margin-top:0.6rem">An earlier notebook treated the same week as one series with 20 engineered features and a single time-ordered split.</p>
          <div class="table-wrap"><table class="data"><thead><tr><th>Task</th><th>Model</th><th class="num">Result</th></tr></thead><tbody>
            <tr><td>Anomaly flag</td><td>XGBoost</td><td class="num">F1 0.978</td></tr>
            <tr><td>Anomaly flag</td><td>Gradient boosting</td><td class="num">F1 0.973</td></tr>
            <tr><td>Forecast</td><td>LSTM</td><td class="num">MAE 0.087</td></tr>
            <tr><td>Forecast</td><td>LSTM + attention</td><td class="num">MAE 0.128</td></tr></tbody></table></div>
          <ul style="padding-left:1.1rem;margin:0.8rem 0 0">
            <li>Attention made the forecast worse (0.087 → 0.128): on one week of data, extra parameters bought variance, not signal.</li>
            <li>No baseline was reported. On this signal, repeating the last value is a strong forecast, so the 0.087 could not be judged; this version fixes that first.</li>
            <li>Windows crossed shutdowns and outages, and one split meant one draw. Heat-aware windows and walk-forward folds replace both.</li>
          </ul></div>
        <div class="card"><h3>Limits and next steps</h3>
          <ul style="padding-left:1.1rem;margin:0.6rem 0 0">
            <li><b>One week.</b> ${heats.length} heats is a small sample; fold-to-fold spread is reported for that reason, and every conclusion here is about this week.</li>
            <li><b>Univariate.</b> The model sees voltage only. Time of day, time since the heat started and the shift schedule are obvious next features.</li>
            <li><b>Health index.</b> The furnace index is a weighted score (duration, plateau, stability) built for monitoring, not a validated failure model; the compressed-air units are simulated. Real compressor data (current, pressure, vibration) and maintenance records would allow a supervised remaining-useful-life model.</li>
            <li><b>Point forecasts.</b> No uncertainty yet; a quantile head or conformal intervals would say how sure each forecast is.</li>
            <li><b>Operator question.</b> For an operator the relevant question is probably <i>when will this heat end?</i> rather than the voltage curve: a duration or event model is the natural next step.</li>
          </ul></div>
      </div>`));
  };

  activate(location.hash.slice(1) || "overview");
})();
