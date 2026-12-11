/* DUMBPAMINE IDX TERMINAL — frontend (vanilla JS + lightweight-charts) */
(() => {
"use strict";
const LWC = window.LightweightCharts;
const S = {
  d: null, view: "mkt", ticker: null, charts: [], dcharts: [],
  sort: { flow: ["nf5", -1], signal: ["rank", 1], watch: ["ticker", 1] },
  fsig: "ALL", fsec: "ALL", fnews: "", ai: null, liq: true, q: "", cap: 200,
  dtab: "gp", fund: null, mapColor: "chg", mapSize: "val",
};
const VIEWS = [
  ["mkt", "F1", "MKT", "Pasar"], ["rating", "F2", "RATING", "Rating kualitas saham"], ["porto", "F3", "PORT", "Portofolio & risiko"], ["news", "F4", "SENT", "Arah narasi berita"],
  ["makro", "F5", "MAKRO", "Suku bunga & tekanan politik"], ["map", "F6", "MAP", "Heatmap"], ["jrnl", "JRNL", "JURNAL", "Jurnal trading"], ["trk", "TRK", "TRACK", "Track record live"],
  ["evts", "EVTS", "KALENDER", "Kalender event"], ["upd", "UPD", "UPDATE", "Riwayat update"], ["help", "HELP", "HELP", "Metode & bantuan"],
];
const DTABS = [["gp", "GP", "Chart & money flow"], ["des", "DES", "Profil"], ["fa", "FA", "Fundamental"], ["inf", "INF", "Inflow lanjutan"], ["fs", "FS", "Laporan keuangan"], ["ee", "EE", "Proyeksi"], ["val", "DCF", "Harga wajar"], ["capm", "CAPM", "Beta & biaya ekuitas"], ["d3", "3D", "Analisis 3D"], ["qm", "QM", "Model kuant"], ["dvd", "DVD", "Dividen"], ["cn", "CN", "Berita"]];
const COL = { up: "#2ebd6b", down: "#f0474f", s1: "#cf7d0e", s2: "#2e8fd0", s3: "#d0559a", grid: "#151515", text: "#8c8c8c", line: "#1E1E1E", brand: "#FF0B0B" };
const SIGCLS = { "STRONG BUY": "SB", BUY: "BUY", HOLD: "HOLD", REDUCE: "REDUCE", EXIT: "EXIT", AVOID: "AVOID" };
const SIGRANK = { "STRONG BUY": 0, BUY: 1, HOLD: 2, REDUCE: 3, EXIT: 4, AVOID: 5 };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem("idxq." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("idxq." + k, JSON.stringify(v)); } catch { /* storage tidak tersedia */ } },
};

/* ---------------- format ---------------- */
const NF = (d) => new Intl.NumberFormat("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
const nf0 = NF(0), nf1 = NF(1), nf2 = NF(2);
const useTiming = () => !S.d || !S.d.config || (S.d.config.weights.timing || 0) > 0;
const num = (x, d = 0) => (x == null || isNaN(x) ? "–" : (d === 0 ? nf0 : d === 1 ? nf1 : NF(d)).format(x));
const pct = (x, d = 1) => (x == null || isNaN(x) ? "–" : (x > 0 ? "+" : "") + NF(d).format(x * 100) + "%");
const cls = (x) => (x == null || isNaN(x) || Math.abs(x) < 1e-9 ? "neu" : x > 0 ? "up" : "down");
const rp = (bn, sign = true) => {
  if (bn == null || isNaN(bn)) return "–";
  const s = sign && bn > 0 ? "+" : bn < 0 ? "-" : "";
  const a = Math.abs(bn);
  return s + (a >= 1000 ? nf2.format(a / 1000) + " T" : a >= 10 ? nf0.format(a) + " M" : nf1.format(a) + " M");
};
const rupiah = (x) => "Rp" + nf0.format(Math.round(x || 0));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (iso) => {
  const m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (m < 60) return Math.max(1, Math.round(m)) + " mnt";
  if (m < 1440) return Math.round(m / 60) + " jam";
  return Math.round(m / 1440) + " hr";
};
const sig = (s) => `<span class="sig ${SIGCLS[s]}">${s}</span>`;
const scoreColor = (v) => (v >= 60 ? COL.up : v <= 40 ? COL.down : "#777");
const scoreBar = (v) => `<div class="scorecell"><span class="n">${num(v)}</span><div class="bar"><span style="width:${Math.max(2, v || 0)}%;background:${scoreColor(v)}"></span></div></div>`;
const divBar = (x, max) => {
  const w = Math.min(50, (Math.abs(x || 0) / (max || 1)) * 50);
  return `<div class="bar div"><span style="left:${x >= 0 ? 50 : 50 - w}%;width:${w}%;background:${x >= 0 ? COL.up : COL.down}"></span></div>`;
};
const toast = (msg) => { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2200); };
const stock = (t) => S.d.stocks.find((s) => s.ticker === t);

/* ---------------- data ---------------- */
async function load(first) {
  let d = window.__DATA__;
  if (!d) {
    try {
      const r = await fetch("data/latest.json?ts=" + Date.now(), { cache: "no-store" });
      d = await r.json();
    } catch (e) {
      bootDone();
      if (first) $("#view").innerHTML = `<div class="callout red">Gagal memuat data: ${esc(e.message)}. Jalankan <code>python -m engine.run</code> terlebih dahulu.</div>`;
      return;
    }
    if (d && d.enc) {
      S.locked = true;
      const env = d;
      d = await tryStoredKey(env);
      if (!d) { bootDone(); showLogin(env); return; }
    }
  }
  applyData(d, first);
}
function bootDone() { const b = document.getElementById("boot"); if (b && !b.classList.contains("out")) { b.classList.add("out"); setTimeout(() => b.remove(), 450); } }
function applyData(d, first) {
  const changed = !S.d || S.d.meta.generated_at !== d.meta.generated_at;
  S.d = d;
  if (d.fund) S.fund = normFund(d.fund);
  if (changed) {
    jrAlerts();
    renderChrome();
    route();
    bootDone();
    if (!first) toast("Data diperbarui " + d.meta.generated_at.slice(11, 16) + " WIB");
  }
}

/* ---------------- login: data dienkripsi AES-GCM, kunci = PBKDF2(username:password) ---------------- */
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64e = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
async function deriveKey(user, pass, env) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(user.trim().toLowerCase() + ":" + pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(env.salt), iterations: env.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
}
async function decryptEnv(env, key) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(env.iv) }, key, b64d(env.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function savedKey() {
  try { return sessionStorage.getItem("idxq.key") || localStorage.getItem("idxq.key"); } catch { return null; }
}
async function tryStoredKey(env) {
  try {
    if (!S.key) { const raw = savedKey(); if (!raw) return null; S.key = await crypto.subtle.importKey("raw", b64d(raw), "AES-GCM", true, ["decrypt"]); }
    return await decryptEnv(env, S.key);
  } catch { S.key = null; return null; }
}
function showLogin(env) {
  const el = $("#login");
  if (!el.hidden) return;
  el.hidden = false;
  const msg = $("#lg-msg"), form = $("#lg-form");
  if (!window.crypto || !crypto.subtle) { msg.textContent = "Browser ini tidak mendukung enkripsi (butuh HTTPS)."; return; }
  $("#lg-user").focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = "Memeriksa…";
    try {
      const key = await deriveKey($("#lg-user").value, $("#lg-pass").value, env);
      const d = await decryptEnv(env, key);
      S.key = key;
      try {
        const raw = b64e(await crypto.subtle.exportKey("raw", key));
        ($("#lg-keep").checked ? localStorage : sessionStorage).setItem("idxq.key", raw);
      } catch { /* storage tidak tersedia */ }
      $("#lg-pass").value = ""; msg.textContent = ""; el.hidden = true;
      applyData(d, true);
    } catch { msg.textContent = "Username atau password salah."; }
  };
}
function logout() {
  try { localStorage.removeItem("idxq.key"); sessionStorage.removeItem("idxq.key"); } catch { /* abaikan */ }
  location.hash = ""; location.reload();
}

/* ---------------- chrome: header / tape / nav ---------------- */
function renderChrome() {
  const m = S.d.meta;
  $("#tickers").innerHTML = S.d.stocks.map((s) => `<option value="${s.ticker}">${esc(s.name)}</option>`).join("");
  const banner = [];
  if (m.mode === "demo") banner.push(`<div class="demo-bar"><b>MODE DEMO — DATA SIMULASI, BUKAN HARGA PASAR.</b> Semua angka, sinyal & berita di pratinjau ini dibangkitkan acak untuk menguji tampilan. Deploy ke GitHub (lihat README) untuk data live otomatis.</div>`);
  (m.warnings || []).filter((w) => !/foreign flow/i.test(w)).forEach((w) => banner.push(`<div class="warn-bar">⚠ ${esc(w)}</div>`));
  // tab yang terbuka sejak sebelum deploy masih memakai kode lama: tawarkan muat ulang saat versi data berganti
  S.bootVer = S.bootVer || m.version;
  if (m.version && S.bootVer && m.version !== S.bootVer) banner.push(`<div class="warn-bar upd-bar" data-reload="1" style="cursor:pointer">↻ Terminal versi ${esc(m.version)} sudah tersedia — <b>klik di sini untuk memuat ulang</b>.</div>`);
  $("#banner").innerHTML = banner.join("");
  const items = S.d.stocks.filter((s) => s.signal !== "AVOID").sort((a, b) => (b.flow.value || 0) - (a.flow.value || 0)).slice(0, 40)
    .map((s) => `<span data-t="${s.ticker}"><b>${s.ticker}</b>${num(s.last)} <i class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</i></span>`).join("");
  const ih = S.d.market.ihsg;
  $("#tape").innerHTML = `<span><b>IHSG</b>${num(ih.last, 2)} <i class="${cls(ih.chg_pct)}">${pct(ih.chg_pct, 2)}</i></span>` + items + items;
  renderNav();
  { const on = $("#nav button.on"); if (on) { const n = $("#nav"), l = on.offsetLeft - n.offsetLeft, r = l + on.offsetWidth;
      if (l < n.scrollLeft || r > n.scrollLeft + n.clientWidth) n.scrollLeft = Math.max(0, l - 24); } }
  tick();
}

function tick() {
  if (!S.d) return;
  const m = S.d.meta;
  const now = new Date();
  const wib = new Date(now.getTime() + (now.getTimezoneOffset() + 420) * 60000);
  const hh = wib.toTimeString().slice(0, 8);
  const ageMin = (now - new Date(m.generated_at)) / 60000;
  const open = m.market_status === "OPEN";
  let fresh = m.mode === "demo" ? `<span class="pill demo">DEMO</span>`
    : m.stale || (ageMin > 75 && liveSession(wib)) ? `<span class="pill stale">STALE ${Math.round(ageMin)}m</span>`
    : `<span class="pill live"><span class="dot"></span>LIVE</span>`;
  $("#status").innerHTML = `${fresh}<span class="pill ${open ? "open" : "closed"}">BEI ${esc(sessionLabel(wib))}</span>
    <span class="mut hide-m">Data ${esc(m.data_asof)} · upd ${esc(m.generated_at.slice(11, 16))}</span><span class="amb b">${hh} WIB</span>${S.locked ? `<button class="pill" data-logout style="cursor:pointer;background:none">KELUAR</button>` : ""}`;
}
function liveSession(w) {
  const d = w.getDay(), t = w.getHours() * 60 + w.getMinutes();
  return d >= 1 && d <= 5 && t >= 540 && t <= 970;
}
function sessionLabel(w) {
  const d = w.getDay(), t = w.getHours() * 60 + w.getMinutes(), fri = d === 5;
  if (d === 0 || d === 6) return "TUTUP";
  if (t >= 525 && t < 540) return "PRE-OPEN";
  if (t >= 540 && t < (fri ? 690 : 720)) return "SESI 1";
  if (t < (fri ? 840 : 810) && t >= (fri ? 690 : 720)) return "ISTIRAHAT";
  if (t >= (fri ? 840 : 810) && t < 950) return "SESI 2";
  if (t >= 950 && t < 975) return "PRE-CLOSE";
  return "TUTUP";
}

/* ---------------- routing ---------------- */
/* Mode pemilik: JURNAL & TRACK hanya tampil di perangkat yang sudah diaktifkan dengan kode pemilik.
   Ini hanya menyembunyikan menu (situs statis & repo publik) — isi jurnal sendiri memang hanya ada di browser tempat ia dicatat. */
const PRIV_VIEWS = ["jrnl", "trk"], OWNER_H = "ba0ece284068158d20662c751bad09f4b7658d0436f51b6df2f87280ce6bfb3d";
const isOwner = () => !!store.get("owner", false);
const views = () => VIEWS.filter((v) => isOwner() || !PRIV_VIEWS.includes(v[0]));
async function ownerCmd(code) {
  if (!code || code === "OFF" || code === "KELUAR") { store.set("owner", false); toast("Mode pemilik dimatikan di perangkat ini — JURNAL & TRACK disembunyikan."); if (PRIV_VIEWS.includes(S.view)) go("mkt"); renderNav(); return; }
  let hx = "";
  try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)); hx = [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); } catch { toast("Browser ini tidak mendukung verifikasi kode."); return; }
  if (hx !== OWNER_H) { toast("Kode pemilik salah."); return; }
  store.set("owner", true); toast("Mode pemilik aktif di perangkat ini — JURNAL & TRACK tampil."); renderNav();
}

function renderNav() {
  $("#nav").innerHTML = views().map(([id, k, code, lab]) =>
    `<button data-view="${id}" class="${S.view === id ? "on" : ""}" title="${lab} (${k})"><span class="k">${k}</span>${code}</button>`).join("");
}
function route() {
  const h = location.hash.replace("#", "");
  if (h.startsWith("t-")) {
    const [t, tab] = h.slice(2).toUpperCase().split(".");
    if (stock(t)) { if (!$("#view").innerHTML) renderView(); const tb = (tab || "").toLowerCase() === "mc" ? "qm" : (tab || "").toLowerCase(); openDetail(t, false, DTABS.some((x) => x[0] === tb) ? tb : "gp"); return; }
  }
  closeDetail(false);
  if (PRIV_VIEWS.includes(h) && !isOwner()) { history.replaceState(null, "", "#mkt"); S.view = "mkt"; renderView(); return; }
  S.view = views().some((v) => v[0] === h) ? h : PRIV_VIEWS.includes(S.view) && !isOwner() ? "mkt" : S.view || "mkt";
  renderView();
}
function go(view) { location.hash = view; }
function renderView(keep) {
  const y = window.scrollY;
  disposeCharts(S.charts);
  $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
  const v = { mkt: vMkt, rating: vRating, porto: vPorto, news: vNews, makro: vMakro, help: vHelp, map: vMap, jrnl: vJrnl, trk: vTrk, evts: vEvts, upd: vUpd }[S.view];
  p3Purge($("#view")); $("#view").innerHTML = "";
  v($("#view"));
  window.scrollTo(0, keep ? y : 0);
  if (S.refocus) { S.refocus = false; const q = $("#q"); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
}
/* saham yang ditampilkan di tabel: default hanya yang likuid; pencarian menjangkau semua saham */
function pool(all) {
  const q = S.q.trim().toUpperCase();
  if (q) return S.d.stocks.filter((s) => s.ticker.includes(q) || s.name.toUpperCase().includes(q));
  return S.liq && !all ? S.d.stocks.filter((s) => s.signal !== "AVOID") : S.d.stocks;
}
function scopeBar() {
  const liq = S.d.stocks.filter((s) => s.signal !== "AVOID").length;
  return `<button data-liq="1" class="${S.liq ? "on" : ""}">Likuid saja ${liq}</button><button data-liq="0" class="${!S.liq ? "on" : ""}">Semua saham ${S.d.stocks.length}</button>
    <input id="q" placeholder="Cari kode / nama" value="${esc(S.q)}" autocomplete="off" spellcheck="false">`;
}
function disposeCharts(arr) { while (arr.length) { try { arr.pop().remove(); } catch { /* sudah dihapus */ } } }

/* ---------------- chart helpers ---------------- */
function mkChart(el, arr, opts = {}) {
  const c = LWC.createChart(el, Object.assign({
    autoSize: true,
    layout: { background: { type: "solid", color: "#0A0A0A" }, textColor: COL.text, fontFamily: "JetBrains Mono, monospace", fontSize: 11 },
    watermark: { visible: true, text: "DUMBPAMINE", color: "rgba(242,242,242,0.035)", fontSize: 30, fontFamily: "JetBrains Mono, monospace", fontStyle: "bold", horzAlign: "center", vertAlign: "center" },
    grid: { vertLines: { color: COL.grid }, horzLines: { color: COL.grid } },
    rightPriceScale: { borderColor: COL.line },
    timeScale: { borderColor: COL.line, rightOffset: 3 },
    crosshair: { mode: 0 },
    localization: { priceFormatter: (p) => num(p, Math.abs(p) < 100 ? 2 : 0) },
  }, opts));
  c.applyOptions({ layout: { attributionLogo: false } });
  arr.push(c);
  return c;
}
const ser = (dates, vals) => dates.map((t, i) => (vals[i] == null ? { time: t } : { time: t, value: vals[i] }));

/* ================= F1 MKT ================= */
function vMkt(root) {
  const d = S.d, m = d.market, ih = m.ihsg, rg = m.regime;
  const by = Object.fromEntries(d.stocks.map((s) => [s.ticker, s]));
  const maxSec = Math.max(...m.sectors.map((s) => Math.abs(s.nf5 || 0)), 1);
  const sc = m.signal_count;
  root.innerHTML = `
  <div class="grid g3">
    <div class="stack">
      <div class="panel"><h3>IHSG · Komposit <span class="fn">^JKSE</span></h3><div class="pb">
        <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap">
          <span class="big">${num(ih.last, 2)}</span>
          <span class="mid ${cls(ih.chg)}">${ih.chg > 0 ? "+" : ""}${num(ih.chg, 2)} (${pct(ih.chg_pct, 2)})</span>
          <span class="mut">1B ${pct(ih.ret21)}</span></div>
        <div class="chart" id="c-ihsg"><div class="legend" id="lg-ihsg"></div></div>
        <div class="note">Strip bawah: skor rezim harian (hijau = risk-on, merah = risk-off).</div>
      </div></div>
      <div class="panel"><h3>Rezim Pasar <span class="fn">eksposur maks ${Math.round(rg.exposure * 100)}%</span></h3><div class="pb">
        <div class="regime"><span class="lab ${rg.label}">${rg.label}</span><span class="mut">skor ${rg.score > 0 ? "+" : ""}${rg.score} dari 6 faktor</span></div>
        ${rg.components.map((c) => `<div class="comp-row"><span class="${c.s > 0 ? "up" : c.s < 0 ? "down" : "neu"}">${c.s > 0 ? "▲" : c.s < 0 ? "▼" : "•"}</span><span class="mut">${esc(c.k)}</span><span>${esc(c.v)}</span></div>`).join("")}
        <div class="tiles" style="margin-top:8px">
          <div class="tile"><div class="l">Naik / Turun</div><div class="v"><span class="up">${m.breadth.adv}</span> / <span class="down">${m.breadth.dec}</span></div></div>
          <div class="tile"><div class="l">% &gt; MA200</div><div class="v">${pct(m.breadth.above_ma200, 0).replace("+", "")}</div></div>
          <div class="tile"><div class="l">Saham dipantau</div><div class="v">${d.stocks.length}<span class="mut small"> · ${d.stocks.filter((x) => x.signal !== "AVOID").length} likuid</span></div></div>
        </div>
      </div></div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Rotasi Sektor · Net Flow 5H <span class="fn">estimasi Rp</span></h3><div class="pb">${flowNote()}
        <div class="heat">${m.sectors.map((s) => {
          const a = Math.min(1, Math.abs(s.nf5) / maxSec);
          const bg = s.nf5 >= 0 ? `rgba(30,150,80,${0.15 + a * 0.6})` : `rgba(210,50,60,${0.15 + a * 0.6})`;
          return `<div class="cell" style="background:${bg}" data-fsec="${esc(s.sector)}" title="Klik: buka heatmap">
            <div class="s">${esc(s.sector)}</div><div class="v">${rp(s.nf5)}</div>
            <div class="m">20H ${rp(s.nf20)} · 5H ${pct(s.ret5)} · Akum ${s.acc}/${s.n}</div></div>`;
        }).join("")}</div></div></div>
      <div class="grid g2">
        <div class="panel"><h3>Top Inflow 5H</h3><div class="pb list">${m.top_inflow.map((t) => { const s = by[t]; return `<span class="tk" data-t="${t}">${t}</span><span class="up">${rp(s.flow.nf5)}</span><span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span>`; }).join("")}</div></div>
        <div class="panel"><h3>Top Outflow 5H</h3><div class="pb list">${m.top_outflow.map((t) => { const s = by[t]; return `<span class="tk" data-t="${t}">${t}</span><span class="down">${rp(s.flow.nf5)}</span><span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span>`; }).join("")}</div></div>
        <div class="panel"><h3>Top Gainers</h3><div class="pb list">${m.gainers.slice(0, 6).map((t) => { const s = by[t]; return `<span class="tk" data-t="${t}">${t}</span><span>${num(s.last)}</span><span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span>`; }).join("")}</div></div>
        <div class="panel"><h3>Top Losers</h3><div class="pb list">${m.losers.slice(0, 6).map((t) => { const s = by[t]; return `<span class="tk" data-t="${t}">${t}</span><span>${num(s.last)}</span><span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span>`; }).join("")}</div></div>
      </div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Event Terdekat <span class="fn" data-view="evts" style="cursor:pointer">KALENDER ▸</span></h3><div class="pb" id="mkt-evts"><span class="mut">Memuat…</span></div></div>
      <div class="panel"><h3>Makro & Global</h3><div class="pb macro">${m.macro.map((x) =>
        `<span class="amb">${esc(x.name)}</span><span class="r">${num(x.last, x.last < 100 ? 2 : 0)}</span>${spark(x.spark)}<span class="${cls(x.chg_pct)} r">${pct(x.chg_pct, 2)}</span>`).join("")}</div></div>
      <div class="panel"><h3>Sentimen Pasar <span class="fn">${esc(S.d.sentiment.method || "")}</span></h3><div class="pb">
        ${gauge(m.sentiment.score)}
        <div class="mut small">${m.sentiment.n} berita · <span class="up">${m.sentiment.pos} positif</span> · <span class="down">${m.sentiment.neg} negatif</span></div>
        ${d.news.slice(0, 4).map(newsItem).join("")}
      </div></div>
    </div>
  </div>${mktQuantPanel()}${sec3Panel()}`;
  p3Lazy($("#sec3d"), sec3Draw);
  // IHSG chart
  const n = ih.series.length, dates = d.dates.slice(-n);
  const el = $("#c-ihsg");
  const c = mkChart(el, S.charts);
  const a = c.addAreaSeries({ lineColor: "#e6e6e6", topColor: "rgba(230,230,230,.12)", bottomColor: "rgba(230,230,230,0)", lineWidth: 2, priceLineVisible: false });
  a.setData(ser(dates, ih.series));
  const rs = c.addHistogramSeries({ priceScaleId: "rg", priceLineVisible: false, lastValueVisible: false });
  c.priceScale("rg").applyOptions({ scaleMargins: { top: 0.93, bottom: 0 }, visible: false });
  rs.setData(dates.map((t, i) => ({ time: t, value: 1, color: ih.regime[i] >= 2 ? COL.up : ih.regime[i] >= 0 ? "#444" : COL.down })));
  c.timeScale().fitContent();
  const lg = $("#lg-ihsg");
  const setLg = (i) => { lg.innerHTML = `<span class="mut">${dates[i]}</span> IHSG <b>${num(ih.series[i], 2)}</b>`; };
  setLg(n - 1);
  c.subscribeCrosshairMove((p) => { const i = p && p.time ? dates.indexOf(p.time) : -1; setLg(i >= 0 ? i : n - 1); });
  loadFund().then((F0) => { const box = $("#mkt-evts"); if (!box || S.view !== "mkt") return; box.innerHTML = mktEvents((F0 && F0.items) || {}); });
  mktQuant();
}
/* ---- grafik pendukung (data & kuantitatif) ---- */
const rollVol = (c, w = 60) => { const r = c.map((v, i) => (i > 0 && v > 0 && c[i - 1] > 0 ? Math.log(v / c[i - 1]) : null)), out = new Array(c.length).fill(null);
  for (let i = w; i < c.length; i++) { const x = r.slice(i - w + 1, i + 1).filter((v) => v != null); if (x.length < w * 0.7) continue; const m = x.reduce((a, b) => a + b, 0) / x.length;
    out[i] = Math.sqrt(x.reduce((a, b) => a + (b - m) * (b - m), 0) / (x.length - 1) * 252) * 100; } return out; };
const ddSeries = (c) => { let pk = null; return c.map((v) => { if (!(v > 0)) return null; pk = pk == null ? v : Math.max(pk, v); return (v / pk - 1) * 100; }); };
const lineOpt = (color, o = {}) => ({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: true, ...o });
const pctFmt = { localization: { priceFormatter: (x) => num(x, 1) + "%" } };
function qChart(el, arr, opts = {}) { if (!el) return null; const c = mkChart(el, arr, { ...pctFmt, ...opts }); return c; }
const ddArea = (c, vals, dates) => c.addBaselineSeries({ baseValue: { type: "price", price: 0 }, topLineColor: COL.down, bottomLineColor: COL.down, topFillColor1: "rgba(0,0,0,0)", topFillColor2: "rgba(0,0,0,0)",
  bottomFillColor1: "rgba(240,71,79,.08)", bottomFillColor2: "rgba(240,71,79,.38)", lineWidth: 1, priceLineVisible: false }).setData(ser(dates, vals));
async function mktQuant() {
  const sx = (S.d.market.sentx || {}).hist;
  if (sx && sx.d && $("#m-q3")) {
    const c = qChart($("#m-q3"), S.charts, { localization: { priceFormatter: (x) => num(x, 0) } });
    c.addBaselineSeries({ baseValue: { type: "price", price: 50 }, topLineColor: COL.up, bottomLineColor: COL.down, topFillColor1: "rgba(46,189,107,.22)", topFillColor2: "rgba(46,189,107,0)",
      bottomFillColor1: "rgba(240,71,79,0)", bottomFillColor2: "rgba(240,71,79,.22)", lineWidth: 2, priceLineVisible: false }).setData(ser(sx.d, sx.s));
    c.timeScale().fitContent();
  }
  let ix; try { ix = await pxGet("_ix"); } catch { return; }
  if (S.view !== "mkt" || !$("#m-q1")) return;
  const d = ix.d, c = ix.ihsg;
  const c1 = qChart($("#m-q1"), S.charts); ddArea(c1, ddSeries(c), d); c1.timeScale().fitContent();
  const c2 = qChart($("#m-q2"), S.charts); c2.addLineSeries(lineOpt("#e6e6e6")).setData(ser(d, rollVol(c, 60))); c2.timeScale().fitContent();
}
function mktQuantPanel() {
  return `<div class="grid g3" style="margin-top:10px">
    <div class="panel"><h3>IHSG · Drawdown <span class="fn">% di bawah puncak sebelumnya · 5 tahun</span></h3><div class="pb"><div class="chart sm" id="m-q1"></div>
      <div class="note">Seberapa dalam IHSG sedang turun dari titik tertingginya. 0% = sedang di puncak.</div></div></div>
    <div class="panel"><h3>IHSG · Volatilitas 60 Hari <span class="fn">% per tahun</span></h3><div class="pb"><div class="chart sm" id="m-q2"></div>
      <div class="note">Naik tajam = pasar sedang bergejolak; turun = pasar tenang.</div></div></div>
    <div class="panel"><h3>Indeks Sentimen BEI <span class="fn">0–100 · 2 tahun · 50 = netral</span></h3><div class="pb"><div class="chart sm" id="m-q3"></div>
      <div class="note">Gabungan momentum, lebar pasar, puncak vs dasar 52 minggu, volatilitas, aliran dana & rupiah (persentil 1 tahun).</div></div></div>
  </div>`;
}
function mktEvents(items) {     // 14 hari ke depan: ex-dividen & perkiraan rilis laporan
  const td = todayStr(), end = addD(td, 14), ev = [];
  Object.entries(items).forEach(([t, f]) => { const s = stock(t); if (!s) return; const c = f.cal || {};
    const x = [c.exdiv, f.exdiv].filter((d) => d && d >= td && d <= end).sort()[0]; if (x) ev.push([x, s, "ex-dividen"]);
    (c.earn || []).filter((d) => d >= td && d <= end).slice(0, 1).forEach((d) => ev.push([d, s, "rilis laporan"])); });
  ev.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (b[1].flow.avg_val20 || 0) - (a[1].flow.avg_val20 || 0)));
  return ev.length ? `<table><tbody>${ev.slice(0, 9).map(([d, s, k]) => `<tr data-t="${s.ticker}"><td class="mut" style="white-space:nowrap">${fmtD(d)}</td><td class="tk">${s.ticker}</td><td>${k}</td></tr>`).join("")}</tbody></table>`
    : `<span class="mut">Tidak ada ex-dividen / rilis laporan 14 hari ke depan di data Yahoo.</span>`;
}
function spark(vals) {
  const v = (vals || []).filter((x) => x != null);
  if (v.length < 2) return "<span></span>";
  const mn = Math.min(...v), mx = Math.max(...v), w = 90, h = 26;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - 2 - ((x - mn) / (mx - mn || 1)) * (h - 4)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="#9a9a9a" stroke-width="1.5" points="${pts}"/><circle cx="${w}" cy="${pts.split(" ").pop().split(",")[1]}" r="2" fill="${v[v.length - 1] >= v[0] ? COL.up : COL.down}"/></svg>`;
}
function gauge(score) {
  const lab = score >= 60 ? "POSITIF" : score <= 40 ? "NEGATIF" : "NETRAL";
  return `<div style="display:flex;justify-content:space-between"><span class="mid">${num(score)}<span class="mut small"> /100</span></span><span class="b ${score >= 60 ? "up" : score <= 40 ? "down" : "neu"}">${lab}</span></div>
  <div class="gauge"><b style="left:calc(${score}% - 1px)"></b></div><div class="mut small" style="display:flex;justify-content:space-between"><span>negatif</span><span>netral</span><span>positif</span></div>`;
}
function newsItem(n) {
  const col = n.score > 0.15 ? COL.up : n.score < -0.15 ? COL.down : "#777";
  const title = n.link ? `<a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a>` : esc(n.title);
  return `<div class="news-item"><span class="d" style="background:${col}" title="skor ${num(n.score, 2)}"></span><div>${title}
    <div class="meta">${esc(n.source)} · ${ago(n.ts)} lalu · skor <span class="${cls(n.score)}">${n.score > 0 ? "+" : ""}${num(n.score, 2)}</span> ${n.tickers.map((t) => `<span class="chip" data-t="${t}" style="cursor:pointer">${t}</span>`).join("")}</div></div></div>`;
}

/* ================= UPD · Riwayat update ================= */
const UPDK = { fitur: ["Fitur", "#ffa028"], model: ["Model", "#2e8fd0"], riset: ["Riset", "#b07ee8"], perbaikan: ["Perbaikan", "#8c8c8c"] };
let CHLOG = null;
async function vUpd(root) {
  if (!CHLOG) {
    root.innerHTML = `<div class="panel"><h3>Riwayat Update</h3><div class="pb mut">Memuat…</div></div>`;
    try { const r = await fetch(`changelog.json?v=${encodeURIComponent(S.d.meta.version || "")}`); CHLOG = await r.json(); } catch { CHLOG = { items: [] }; }
    if (S.view !== "upd") return;
  }
  const f = S.updk || "all", it = CHLOG.items.filter((x) => f === "all" || x.k === f);
  const cnt = (k) => CHLOG.items.filter((x) => x.k === k).length;
  const byDay = []; it.forEach((x) => { const g = byDay[byDay.length - 1]; if (g && g.d === x.d) g.xs.push(x); else byDay.push({ d: x.d, xs: [x] }); });
  const tgl = (d) => new Date(d + "T00:00:00").toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  root.innerHTML = `<div class="panel"><h3>Riwayat Update <span class="fn">versi terpasang v${esc(S.d.meta.version || "")} · data ${esc((S.d.meta.generated_at || "").slice(0, 16).replace("T", " "))}</span></h3><div class="pb">
    <div class="filters"><button data-updk="all" class="${f === "all" ? "on" : ""}">Semua ${CHLOG.items.length}</button>${Object.entries(UPDK).map(([k, [l]]) => `<button data-updk="${k}" class="${f === k ? "on" : ""}">${l} ${cnt(k)}</button>`).join("")}</div>
    <div class="updl">${byDay.map((g) => `<div class="updday"><div class="updd">${tgl(g.d)}</div>${g.xs.map((x) => `<div class="upde">
        <div class="updh">${x.v ? `<b class="updv">v${esc(x.v)}</b>` : ""}<span class="updk" style="color:${UPDK[x.k][1]};border-color:${UPDK[x.k][1]}">${UPDK[x.k][0]}</span><b>${esc(x.t)}</b></div>
        <ul>${x.x.map((y) => `<li>${esc(y)}</li>`).join("")}</ul></div>`).join("")}</div>`).join("")}</div>
    <div class="small mut" style="margin-top:8px">${esc(CHLOG.note || "")} Detail teknis & hasil riset lengkap ada di README repo.</div>
  </div></div>`;
}
function portDefaults() {
  const p = S.d.config.portfolio;
  return { equity: p.equity, risk: p.risk_per_trade * 100, maxpos: p.max_positions, maxw: p.max_weight * 100, maxsec: p.max_sector * 100,
    feeb: S.d.rules.fee_buy * 100, regime: true, entry: "last", buyFactor: 75, dd: 0 };
}
/* ================= CAPM per saham: beta, biaya ekuitas, alfa Jensen, WACC indikatif ================= */
const CAPM_ERP = 6.69;          // premi risiko ekuitas Indonesia, Damodaran (Januari 2026)
const capmCfg = () => Object.assign({ rf: null, erp: CAPM_ERP, win: 2, freq: "w", spread: 2.0 }, store.get("capm", {}));
function toWeekly(dates, a) {     // penutupan terakhir tiap minggu (Senin–Minggu)
  const d = [], v = []; let key = null;
  for (let i = 0; i < dates.length; i++) {
    if (a[i] == null) continue;
    const k = Math.floor((Date.parse(dates[i] + "T00:00:00Z") / 864e5 + 3) / 7);
    if (k !== key) { d.push(dates[i]); v.push(a[i]); key = k; } else { d[d.length - 1] = dates[i]; v[v.length - 1] = a[i]; }
  }
  return { d, v };
}
function ols(x, y) {
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0; for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const b = sxy / sxx, a = my - b * mx, s2 = Math.max(0, (syy - b * sxy) / (n - 2));
  return { n, a, b, r2: syy > 0 ? (b * sxy) / syy : 0, seb: Math.sqrt(s2 / sxx), sea: Math.sqrt(s2 * (1 / n + (mx * mx) / sxx)), sres: Math.sqrt(s2), mx, my, sdx: Math.sqrt(sxx / (n - 1)), sdy: Math.sqrt(syy / (n - 1)) };
}
function capmCalc(px, ix, years, freq, rf) {     // px & ix: closes sejajar ix.d
  const D = ix.d.length, f0 = px.findIndex((v) => v != null);
  if (f0 < 0) return null;
  let last = null; const c = px.map((v, i) => (i < f0 ? null : v != null ? (last = v) : last));
  let lm = null; const m = ix.ihsg.map((v) => (v != null ? (lm = v) : lm));
  const nd = Math.min(D - f0, Math.round(years * 252) + 1), i0 = D - nd;
  const dts = ix.d.slice(i0), cs = c.slice(i0), ms = m.slice(i0);
  const ser = freq === "w" ? [toWeekly(dts, cs), toWeekly(dts, ms)] : [{ d: dts, v: cs }, { d: dts, v: ms }];
  const ppy = freq === "w" ? 52 : 252, rfp = rf / ppy;
  const ri = [], rm = [];
  for (let k = 1; k < ser[0].v.length; k++) { const a = ser[0].v[k - 1], b = ser[0].v[k], p = ser[1].v[k - 1], q = ser[1].v[k]; if (a > 0 && b > 0 && p > 0 && q > 0) { ri.push(b / a - 1); rm.push(q / p - 1); } }
  if (ri.length < (freq === "w" ? 40 : 120)) return null;
  const xi = ri.map((v) => v - rfp), xm = rm.map((v) => v - rfp), R = ols(xm, xi);
  const dn = xm.map((v, k) => [v, xi[k]]).filter(([v]) => v < 0), up = xm.map((v, k) => [v, xi[k]]).filter(([v]) => v > 0);
  const yrs = (Date.parse(dts[dts.length - 1]) - Date.parse(dts[0])) / (365.25 * 864e5);
  const cg = (a) => Math.pow(a[a.length - 1] / a[0], 1 / yrs) - 1;
  return { ...R, ppy, yrs, xi, xm, start: dts[0], end: dts[dts.length - 1], badj: 0.67 * R.b + 0.33,
    bdn: dn.length > 10 ? ols(dn.map((x) => x[0]), dn.map((x) => x[1])).b : null, bup: up.length > 10 ? ols(up.map((x) => x[0]), up.map((x) => x[1])).b : null,
    alpha: R.a * ppy, talpha: R.sea > 0 ? R.a / R.sea : null, tb: R.seb > 0 ? R.b / R.seb : null,
    vol: R.sdy * Math.sqrt(ppy), volm: R.sdx * Math.sqrt(ppy), volsys: Math.abs(R.b) * R.sdx * Math.sqrt(ppy), volid: R.sres * Math.sqrt(ppy),
    cagr: cg(cs.filter((v) => v != null)), cagrm: cg(ms.filter((v) => v != null)) };
}
async function tabCapm(s) {
  const cfg = capmCfg();
  let ix, P, M = null;
  try { [ix, P] = await Promise.all([pxGet("_ix"), pxGet(s.ticker)]); } catch (e) { return `<div class="callout red">Histori harga ${s.ticker} belum tersedia (${esc(e.message)}).</div>`; }
  try { M = await makroLoad(); } catch { M = null; }
  const biRate = M && M.rates && M.rates.bi ? M.rates.bi.now : null, sbn = M && M.sbn && M.sbn.now != null ? M.sbn : null;
  const rfSrc = cfg.rf != null ? null : sbn ? `SBN 10 th, ${sbn.asof}` : biRate != null ? "BI Rate" : null;
  const rfPct = cfg.rf ?? (sbn ? sbn.now : null) ?? biRate ?? 6.0, rf = rfPct / 100, erp = cfg.erp / 100;
  const C = capmCalc(P.tr || P.c, ix, cfg.win, cfg.freq, rf);
  if (!C) return `<div class="callout">Data harga ${s.ticker} terlalu pendek untuk periode ${cfg.win} tahun. Coba periode lebih pendek.</div>${capmForm(cfg, rfPct, rfSrc)}`;
  const req = rf + C.badj * erp, reqRaw = rf + C.b * erp;
  const rows = [1, 2, 3, 5].map((y) => [y, capmCalc(P.tr || P.c, ix, y, cfg.freq, rf)]);
  const f = ((await loadFund()).items || {})[s.ticker], fx = f ? fxOf(f.cur) : null;
  const E = f && f.mcap > 0 ? f.mcap : null, Dt = f && f.debt != null && fx ? f.debt * fx : null;
  const kd = rf + cfg.spread / 100, wE = E && Dt != null ? E / (E + Dt) : null, wacc = wE != null ? wE * req + (1 - wE) * kd * (1 - 0.22) : null;
  const ov = { coe: (store.get("valcoe", {}) || {})[s.ticker], w: (store.get("valw", {}) || {})[s.ticker] };
  const thin = s.flow && s.flow.avg_val20 != null && s.flow.avg_val20 < 1;     // < Rp1 M/hari
  const sig = (t) => (t == null ? "" : Math.abs(t) >= 2 ? `<span class="up">signifikan</span>` : `<span class="mut">tidak signifikan</span>`);
  const T = (l, v, cl = "", sub = "") => `<div class="tile"><div class="l">${l}</div><div class="v ${cl}">${v}</div>${sub ? `<div class="small mut">${sub}</div>` : ""}</div>`;
  S.capm = { t: s.ticker, req, wacc };
  const ca = s.ca, CM = (S.d.market || {}).capm || {}, manual = cfg.rf != null || cfg.erp !== CAPM_ERP || cfg.win !== 2 || cfg.freq !== "w";
  const auto = ca ? `<div class="callout${ca.l === "+" ? " up" : ca.l === "-" ? " red" : ""}" style="margin-bottom:10px"><b>Label otomatis:</b> ${caChip(s, true)} — alfa ${ca.a > 0 ? "+" : ""}${num(ca.a, 1)}%/thn (t = ${num(ca.t, 2)}), beta ${num(ca.b, 2)}.
    ${ca.l === "+" ? "Kinerja <b>di atas</b> yang pantas untuk risikonya, dan cukup kuat untuk tidak dianggap kebetulan." : ca.l === "-" ? "Kinerja <b>di bawah</b> yang pantas untuk risikonya, dan cukup kuat untuk tidak dianggap kebetulan." : "Belum berbeda nyata dari nol — belum bisa disebut unggul atau tertinggal."}
    <span class="mut">Dihitung ulang otomatis tiap pembaruan data: 2 tahun mingguan, termasuk dividen, rf ${num(CM.rf, 2)}% (${esc(CM.rf_src || "")}).${manual ? " Angka di bawah memakai asumsimu sendiri, jadi bisa beda — klik <b>Reset</b> untuk kembali ke otomatis." : ""}</span></div>` : "";
  return `${auto}<div class="grid g21"><div class="stack">
    <div class="panel"><h3>CAPM · Imbal Hasil yang Dituntut <span class="fn">${esc(C.start)} – ${esc(C.end)} · ${C.n} data ${cfg.freq === "w" ? "mingguan" : "harian"} vs IHSG</span></h3><div class="pb">
      <div class="tiles" style="grid-template-columns:repeat(4,1fr)">
        ${T("Beta", num(C.b, 2), "", `±${num(C.seb, 2)} · t ${num(C.tb, 1)}`)}
        ${T("Beta disesuaikan", num(C.badj, 2), "", "Blume: 0,67β + 0,33")}
        ${T("Biaya ekuitas (CAPM)", pct(req, 2).replace("+", ""), "amb", `pakai beta mentah: ${pct(reqRaw, 2).replace("+", "")}`)}
        ${T("Alfa Jensen / th", pct(C.alpha, 1), cls(C.alpha), `t ${num(C.talpha, 1)} · ${sig(C.talpha)}`)}
      </div>
      <div class="callout" style="margin-top:8px">E(R) = rf ${num(rfPct, 2)}% + β ${num(C.badj, 2)} × premi risiko ${num(cfg.erp, 2)}% = <b>${num(req * 100, 2)}%</b> per tahun. Artinya investor wajar menuntut imbal hasil ±${num(req * 100, 1)}%/th dari ${s.ticker} karena risiko pasarnya; di bawah itu, harga dianggap terlalu mahal untuk risikonya.</div>
      ${capmForm(cfg, rfPct, rfSrc)}
      ${thin ? `<div class="callout red" style="margin-top:6px">Saham ini jarang diperdagangkan (nilai transaksi &lt; Rp1 M/hari). Beta dari harga cenderung terlalu rendah karena harga tidak bergerak setiap hari — anggap biaya ekuitasnya batas bawah.</div>` : ""}
    </div></div>
    <div class="panel"><h3>Regresi Return ${s.ticker} vs IHSG <span class="fn">kelebihan return di atas rf · kemiringan garis = beta</span></h3><div class="pb">${capmScatter(C)}
      <div class="note">R² ${num(C.r2 * 100)}%: porsi naik-turun ${s.ticker} yang dijelaskan pergerakan pasar. Sisanya (${num((1 - C.r2) * 100)}%) risiko khusus perusahaan yang bisa dikurangi dengan diversifikasi.</div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Beta per Periode</h3><div class="pb"><table class="small"><thead><tr><th>Periode</th><th class="r">Beta</th><th class="r">Beta adj.</th><th class="r">R²</th><th class="r">Biaya ekuitas</th><th class="r">Alfa/th</th></tr></thead><tbody>
      ${rows.map(([y, r]) => r ? `<tr class="${y === cfg.win ? "hl" : ""}"><td>${y} th</td><td class="r">${num(r.b, 2)}</td><td class="r">${num(r.badj, 2)}</td><td class="r">${num(r.r2 * 100)}%</td><td class="r">${num((rf + r.badj * erp) * 100, 1)}%</td><td class="r ${cls(r.alpha)}">${pct(r.alpha, 1)}</td></tr>` : `<tr><td>${y} th</td><td class="r mut" colspan="5">data kurang</td></tr>`).join("")}</tbody></table>
      <div class="note">Beta yang berubah-ubah antarperiode berarti risiko pasarnya tidak stabil; pakai dengan hati-hati.</div></div></div>
    <div class="panel"><h3>Risiko</h3><div class="pb"><dl class="kv small">
      <dt>Volatilitas total / th</dt><dd>${num(C.vol * 100, 1)}% <span class="mut">(IHSG ${num(C.volm * 100, 1)}%)</span></dd>
      <dt>Risiko pasar (sistematis)</dt><dd>${num(C.volsys * 100, 1)}%</dd><dt>Risiko khusus perusahaan</dt><dd>${num(C.volid * 100, 1)}%</dd>
      <dt>Beta saat IHSG turun / naik</dt><dd>${num(C.bdn, 2)} / ${num(C.bup, 2)}</dd>
      <dt>Korelasi dengan IHSG</dt><dd>${num(Math.sign(C.b) * Math.sqrt(C.r2), 2)}</dd>
      <dt>CAGR ${s.ticker} / IHSG</dt><dd><span class="${cls(C.cagr)}">${pct(C.cagr, 1)}</span> / <span class="${cls(C.cagrm)}">${pct(C.cagrm, 1)}</span></dd>
      <dt>Treynor ratio</dt><dd>${C.b > 0.05 ? num((C.cagr - rf) / C.b, 3) : "–"}</dd></dl>
      <div class="note">Beta turun &gt; beta naik = ikut jatuh lebih dalam saat pasar turun daripada ikut naik saat pasar naik.</div></div></div>
    <div class="panel"><h3>WACC Indikatif & DCF</h3><div class="pb">
      ${wacc != null ? `<dl class="kv small"><dt>Ekuitas (kapitalisasi)</dt><dd>${big(E)} · ${num(wE * 100)}%</dd><dt>Utang</dt><dd>${big(Dt)} · ${num((1 - wE) * 100)}%</dd>
        <dt>Biaya utang sebelum pajak</dt><dd>${num(kd * 100, 2)}% <span class="mut">(rf + ${num(cfg.spread, 1)}%)</span></dd><dt>Pajak</dt><dd>22%</dd><dt><b>WACC</b></dt><dd><b>${num(wacc * 100, 2)}%</b></dd></dl>` : `<span class="mut">Struktur modal ${s.ticker} tidak lengkap; hanya biaya ekuitas yang bisa dipakai.</span>`}
      <div class="filters" style="margin-top:8px"><button class="btn" data-capmuse="1">Pakai di DCF ${s.ticker}</button>${ov.coe != null || ov.w != null ? `<button data-capmclr="1">Lepas dari DCF</button><span class="small up">· DCF ${s.ticker} sedang memakai angka CAPM</span>` : ""}</div>
      <div class="note">Mengisi biaya ekuitas${wacc != null ? " & WACC" : ""} di tab DCF untuk saham ini saja. Bank & keuangan: DCF memakai biaya ekuitas (residual income, PBV-ROE).</div></div></div>
    <div class="panel"><h3>Catatan</h3><div class="pb small">CAPM mengukur risiko dari pergerakan harga masa lalu terhadap IHSG. Premi risiko ${num(CAPM_ERP, 2)}% dari Damodaran (Januari 2026, Indonesia: premi pasar matang + premi risiko negara). Suku bunga bebas risiko bawaan = imbal hasil SBN 10 tahun${sbn ? ` (${num(sbn.now, 2)}%, ${esc(sbn.asof)}, AsianBondsOnline/ADB)` : biRate != null ? ` — belum tersedia, sementara memakai BI Rate ${num(biRate, 2)}%` : ""}, sesuai praktik valuasi — ubah di atas bila perlu. Return saham sudah termasuk dividen; IHSG pembanding tanpa dividen.</div></div>
  </div></div>`;
}
function capmForm(cfg, rfPct, rfSrc) {
  return `<div class="filters" style="margin-top:8px"><span class="mut small">rf</span><input id="cp-rf" value="${num(rfPct, 2)}" style="width:56px" inputmode="decimal"><span class="mut small">%${rfSrc ? ` (${esc(rfSrc)})` : ""}</span>
    <span class="mut small" style="margin-left:6px">Premi risiko</span><input id="cp-erp" value="${num(cfg.erp, 2)}" style="width:56px" inputmode="decimal"><span class="mut small">%</span>
    <span class="mut small" style="margin-left:6px">Spread utang</span><input id="cp-sp" value="${num(cfg.spread, 1)}" style="width:44px" inputmode="decimal"><span class="mut small">%</span>
    <span class="mut small" style="margin-left:6px">Periode</span>${[1, 2, 3, 5].map((y) => `<button data-cpw="${y}" class="${cfg.win === y ? "on" : ""}">${y} th</button>`).join("")}
    ${[["w", "Mingguan"], ["d", "Harian"]].map(([k, l]) => `<button data-cpf="${k}" class="${cfg.freq === k ? "on" : ""}">${l}</button>`).join("")}<button data-cpreset="1" title="rf = yield SBN 10 tahun (BI Rate bila belum ada), premi 6,69%, 2 tahun mingguan">Bawaan</button></div>`;
}
function capmScatter(C) {
  const W = 900, H = 330, p = 44, xs = C.xm, ys = C.xi;
  const q = (a, k) => { const s = a.slice().sort((u, v) => u - v); return s[Math.floor(k * (s.length - 1))]; };
  const xl = Math.min(q(xs, 0.005), -0.02), xh = Math.max(q(xs, 0.995), 0.02), yl = Math.min(q(ys, 0.005), -0.02), yh = Math.max(q(ys, 0.995), 0.02);
  const X = (v) => p + ((Math.max(xl, Math.min(xh, v)) - xl) / (xh - xl)) * (W - 2 * p), Y = (v) => H - p - ((Math.max(yl, Math.min(yh, v)) - yl) / (yh - yl)) * (H - 2 * p);
  const dots = xs.map((x, i) => `<circle cx="${X(x).toFixed(1)}" cy="${Y(ys[i]).toFixed(1)}" r="3" fill="rgba(242,242,242,.45)"/>`).join("");
  const ln = `<line x1="${X(xl)}" y1="${Y(C.a + C.b * xl)}" x2="${X(xh)}" y2="${Y(C.a + C.b * xh)}" stroke="#FF0B0B" stroke-width="2"/>`;
  const ax = `<line x1="${X(0)}" y1="${p}" x2="${X(0)}" y2="${H - p}" stroke="#1E1E1E"/><line x1="${p}" y1="${Y(0)}" x2="${W - p}" y2="${Y(0)}" stroke="#1E1E1E"/>`;
  const lab = `<text x="${W - p}" y="${H - 12}" fill="#8c8c8c" font-size="12" text-anchor="end">return IHSG →</text><text x="${p}" y="${p - 14}" fill="#8c8c8c" font-size="12">↑ return saham</text>
    <text x="${W - p}" y="${p - 14}" fill="#FF0B0B" font-size="13" text-anchor="end">β = ${num(C.b, 2)} · R² ${num(C.r2 * 100)}%</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;font-family:var(--mono)">${ax}${dots}${ln}${lab}</svg>`;
}
document.addEventListener("click", (e) => {
  if (S.dtab !== "capm" || !S.ticker) return;
  const re = () => { const y = $("#detail").scrollTop; openDetail(S.ticker, false, "capm").then(() => { $("#detail").scrollTop = y; }); };
  const w = e.target.closest("[data-cpw]"); if (w) { store.set("capm", { ...store.get("capm", {}), win: +w.dataset.cpw }); re(); return; }
  const f = e.target.closest("[data-cpf]"); if (f) { store.set("capm", { ...store.get("capm", {}), freq: f.dataset.cpf }); re(); return; }
  if (e.target.closest("[data-cpreset]")) { store.set("capm", {}); re(); return; }
  if (e.target.closest("[data-capmuse]") && S.capm && S.capm.t === S.ticker) {
    const t = S.ticker; store.set("valcoe", { ...store.get("valcoe", {}), [t]: Math.round(S.capm.req * 1000) / 1000 });
    if (S.capm.wacc != null) store.set("valw", { ...store.get("valw", {}), [t]: Math.round(S.capm.wacc * 1000) / 1000 });
    toast(`DCF ${t} memakai biaya ekuitas ${num(S.capm.req * 100, 1)}%` + (S.capm.wacc != null ? ` & WACC ${num(S.capm.wacc * 100, 1)}%` : "")); re(); return;
  }
  if (e.target.closest("[data-capmclr]")) { const a = store.get("valcoe", {}), b = store.get("valw", {}); delete a[S.ticker]; delete b[S.ticker]; store.set("valcoe", a); store.set("valw", b); re(); }
});
document.addEventListener("change", (e) => {
  if (S.dtab !== "capm" || !S.ticker) return;
  const m = { "cp-rf": "rf", "cp-erp": "erp", "cp-sp": "spread" }[e.target.id]; if (!m) return;
  const v = parseFloat(String(e.target.value).replace(",", ".")); if (!(v >= 0 && v < 40)) return;
  store.set("capm", { ...store.get("capm", {}), [m]: v });
  const y = $("#detail").scrollTop; openDetail(S.ticker, false, "capm").then(() => { $("#detail").scrollTop = y; });
});
/* catatan sumber data flow: ditampilkan di panel inflow/outflow, bukan di banner atas */
const flowNote = () => { const w = ((S.d && S.d.meta && S.d.meta.warnings) || []).find((x) => /foreign flow/i.test(x));
  return w ? `<div class="flownote">⚠ Data beli/jual asing BEI tidak bisa diakses — inflow/outflow di sini <b>estimasi dari harga & volume (OHLCV)</b>, bukan data broker.</div>` : ""; };

/* ================= Grafik 3D (Plotly gl3d, baru diunduh saat grafik 3D pertama dibuka) ================= */
let PLOTLY_P = null;
function loadPlotly() {
  if (window.Plotly) return Promise.resolve(window.Plotly);
  if (!PLOTLY_P) PLOTLY_P = new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "vendor/plotly-gl3d.min.js?v=4.3.1"; sc.async = true;
    sc.onload = () => (window.Plotly ? ok(window.Plotly) : no(new Error("Pustaka 3D tidak termuat")));
    sc.onerror = () => { PLOTLY_P = null; sc.remove(); no(new Error("Gagal mengunduh pustaka grafik 3D — cek koneksi lalu buka ulang.")); };
    document.head.appendChild(sc);
  });
  return PLOTLY_P;
}
let GL_OK;
const hasGL = () => GL_OK ?? (GL_OK = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl") || c.getContext("experimental-webgl")); } catch { return false; } })());
function p3Purge(root) { if (!window.Plotly || !root) return; root.querySelectorAll(".p3d").forEach((el) => { try { Plotly.purge(el); } catch { /* sudah dihapus */ } }); }
const P3AX = (t, o = {}) => ({ title: { text: t, font: { size: 11, color: "#BDBDBD" } }, gridcolor: "#262626", zerolinecolor: "#5a5a5a", linecolor: "#333", tickfont: { size: 10, color: "#8c8c8c" },
  backgroundcolor: "#050505", showbackground: true, showspikes: false, ...o });
function p3Layout(ax, o = {}) {
  return { paper_bgcolor: "#0A0A0A", plot_bgcolor: "#0A0A0A", font: { family: "JetBrains Mono, ui-monospace, monospace", color: "#d0d0d0", size: 11 },
    margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: true, legend: { orientation: "h", x: 0, y: 1, bgcolor: "rgba(0,0,0,0)", font: { size: 11 }, itemsizing: "constant" },
    hoverlabel: { bgcolor: "#000", bordercolor: "#FF0B0B", font: { family: "JetBrains Mono, monospace", size: 11, color: "#F2F2F2" }, align: "left" },
    scene: { xaxis: P3AX(ax[0], ax[3]), yaxis: P3AX(ax[1], ax[4]), zaxis: P3AX(ax[2], ax[5]), aspectmode: "manual", aspectratio: { x: 1.15, y: 1.15, z: 0.85 }, camera: { eye: { x: 1.45, y: -1.45, z: 0.78 }, center: { x: 0, y: 0, z: -0.12 } } },
    annotations: [{ text: "DUMBPAMINE", xref: "paper", yref: "paper", x: 0.995, y: 0.01, xanchor: "right", yanchor: "bottom", showarrow: false, font: { size: 15, color: "rgba(242,242,242,0.07)" } }], ...o };
}
const P3CFG = { displaylogo: false, responsive: true, scrollZoom: true, modeBarButtonsToRemove: ["resetCameraLastSave3d", "hoverClosest3d"],
  toImageButtonOptions: { format: "png", filename: "dumbpamine-3d", scale: 2 } };
S.cam = S.cam || {};
/* gambar grafik 3D; posisi kamera disimpan per grafik supaya tidak balik ke awal setiap filter diganti */
async function p3Plot(el, traces, layout, key, onClick) {
  if (!el) return;
  if (!hasGL()) { el.style.height = "auto"; el.innerHTML = `<div class="callout">Perangkat/browser ini tidak mendukung WebGL, jadi grafik 3D tidak bisa ditampilkan.</div>`; return; }
  if (!window.Plotly) el.innerHTML = `<span class="mut small" style="display:block;padding:10px">Memuat grafik 3D…</span>`;
  try { await loadPlotly(); } catch (e) { el.innerHTML = `<div class="callout red">${esc(e.message)}</div>`; return; }
  if (!el.isConnected) return;
  try { Plotly.purge(el); } catch { /* belum ada plot */ }
  el.innerHTML = "";
  if (key && S.cam[key]) layout.scene.camera = S.cam[key];
  if (el.clientWidth < 560) traces.forEach((t) => { if (t.type === "surface") t.showscale = false; if (t.marker && t.marker.colorbar) t.marker.showscale = false; });   // HP: colorbar menutupi grafik
  await Plotly.newPlot(el, traces, layout, P3CFG);
  el.insertAdjacentHTML("beforeend", `<button class="p3fs" title="Layar penuh (Esc untuk keluar)">⤢ Layar penuh</button>`);
  if (key) el.on("plotly_relayout", (ev) => { if (ev && ev["scene.camera"]) S.cam[key] = ev["scene.camera"]; });
  if (onClick) el.on("plotly_click", (ev) => { const p = ev && ev.points && ev.points[0]; if (p) onClick(p); });
}
/* layar penuh untuk grafik 3D (CSS, jalan juga di iPhone yang tidak mendukung Fullscreen API untuk div) */
function p3Full(el, on) {
  if (!el) return;
  on = on ?? !el.classList.contains("p3full");
  el.classList.toggle("p3full", on); document.body.classList.toggle("p3lock", on);
  const b = el.querySelector(".p3fs"); if (b) b.textContent = on ? "✕ Tutup" : "⤢ Layar penuh";
  if (window.Plotly) setTimeout(() => { try { Plotly.Plots.resize(el); } catch { /* */ } }, 30);
}
document.addEventListener("click", (e) => { const b = e.target.closest(".p3fs"); if (b) { e.preventDefault(); e.stopPropagation(); p3Full(b.closest(".p3d")); } }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { const f = document.querySelector(".p3d.p3full"); if (f) p3Full(f, false); } });
/* tunda grafik 3D sampai panelnya hampir terlihat: pustaka 1,7 MB tidak diunduh kalau user tidak menggulir ke sana */
function p3Lazy(el, fn) {
  if (!el) return;
  if (window.Plotly || !("IntersectionObserver" in window)) { fn(); return; }
  if (!el.querySelector(".js-plotly-plot")) el.innerHTML = `<span class="mut small" style="display:block;padding:10px">Grafik 3D dimuat saat panel ini terlihat…</span>`;
  const io = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { io.disconnect(); if (el.isConnected) fn(); } }, { rootMargin: "250px" });
  io.observe(el);
}
const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const mlab = (d) => (d ? BLN[+d.slice(5, 7) - 1] + " " + d.slice(2, 4) : "");
const p3DateAx = (dates, idx, n = 6) => { const v = []; for (let k = 0; k < n; k++) v.push(idx[Math.round((k * (idx.length - 1)) / (n - 1))]); return { tickvals: v, ticktext: v.map((i) => mlab(dates[i])) }; };
const DIVCS = (lo, hi) => [[0, lo], [0.5, "#8a8a8a"], [1, hi]];
const p3q = (arr, q) => { const a = arr.slice().sort((x, y) => x - y); if (!a.length) return null; const i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.min(lo + 1, a.length - 1)] - a[lo]) * (i - lo); };

/* ---- F2: peta 3D saham (sumbu bisa dipilih) ---- */
const R3M = {
  profit: ["Profitabilitas (skor)", (x) => x.rt.p.profit, 0], neraca: ["Kesehatan neraca (skor)", (x) => x.rt.p.neraca, 0], growth: ["Pertumbuhan (skor)", (x) => x.rt.p.growth, 0],
  quality: ["Kualitas laba (skor)", (x) => x.rt.p.quality, 0], stab: ["Stabilitas (skor)", (x) => x.rt.p.stab, 0], s: ["Skor rating total", (x) => x.rt.s, 1],
  beta: ["Beta 12 bln vs IHSG", (x) => (x.s.rk ? x.s.rk.b : null), 2], vol: ["Volatilitas 12 bln (%)", (x) => (x.s.rk ? x.s.rk.v * 100 : null), 0],
  ret: ["Return 12 bln (%)", (x) => (x.s.rk ? x.s.rk.r * 100 : null), 0], dd: ["Max drawdown 12 bln (%)", (x) => (x.s.rk ? x.s.rk.dd * 100 : null), 0],
  roe: ["ROE (%)", (x) => (x.f.roe == null ? null : x.f.roe * 100), 1], pbv: ["PBV (x)", (x) => x.f.pbv, 2], pe: ["PER (x)", (x) => (x.f.pe > 0 ? x.f.pe : null), 1],
  up: ["Selisih ke harga wajar (%)", (x) => x.up, 0],
};
const R3P = [["q", "Kualitas", ["profit", "neraca", "growth"]], ["r", "Risiko & imbal hasil", ["vol", "beta", "ret"]], ["v", "Kualitas vs harga", ["s", "pbv", "roe"]], ["d", "Skor vs kejatuhan", ["s", "dd", "vol"]]];
const r3Cfg = () => { const c = store.get("rt3d", null); return c && R3M[c[0]] && R3M[c[1]] && R3M[c[2]] ? c : R3P[0][2]; };
function rt3Panel() {
  const ax = r3Cfg(), sel = (i) => `<select data-r3a="${i}">${Object.entries(R3M).map(([k, [l]]) => `<option value="${k}" ${ax[i] === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  return `<div class="panel"><h3>Peta Saham 3D <span class="fn">seret = putar · scroll = zoom · klik titik = rincian saham</span></h3><div class="pb">
    <div class="filters">${R3P.map(([k, l, a]) => `<button data-r3p="${k}" class="${a.join() === ax.join() ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="filters p3sel"><span class="mut small">X</span>${sel(0)}<span class="mut small">Y</span>${sel(1)}<span class="mut small">Z</span>${sel(2)}</div>
    <div id="rt3d" class="p3d"></div>
    <div class="note" id="rt3n"></div></div></div>`;
}
function rt3Draw() {
  const el = $("#rt3d"), rows = S.rtRows || []; if (!el) return;
  const ax = r3Cfg(), M = ax.map((k) => R3M[k]);
  const pts = rows.map((x) => ({ x, v: M.map((m) => m[1](x)) })).filter((p) => p.v.every((v) => v != null && isFinite(v)));
  const lim = M.map((m, i) => { const a = pts.map((p) => p.v[i]); const lo = p3q(a, 0.01), hi = p3q(a, 0.99), pad = (hi - lo) * 0.04 || 1; return [lo - pad, hi + pad]; });
  const cl = (v, i) => Math.max(lim[i][0], Math.min(lim[i][1], v));
  const cap = (x) => x.rt.m && x.rt.m.mcap ? x.rt.m.mcap : x.f.mcap;
  const lc = pts.map((p) => cap(p.x)).filter((v) => v > 0).map(Math.log10), lmin = Math.min(...lc), lmax = Math.max(...lc);
  const sz = (x) => { const c = cap(x); return c > 0 && lmax > lmin ? 3.5 + ((Math.log10(c) - lmin) / (lmax - lmin)) * 10 : 5; };
  const traces = RT_ORDER.map((g) => { const P = pts.filter((p) => p.x.rt.r === g); return !P.length ? null : {
    type: "scatter3d", mode: "markers", name: `${g} (${P.length})`, x: P.map((p) => cl(p.v[0], 0)), y: P.map((p) => cl(p.v[1], 1)), z: P.map((p) => cl(p.v[2], 2)),
    customdata: P.map((p) => [p.x.s.ticker, esc(String(p.x.s.name || "").slice(0, 34)), num(p.x.rt.s), ...p.v.map((v, i) => num(v, M[i][2]))]),
    marker: { color: RT_COL[g], size: P.map((p) => sz(p.x)), opacity: 0.9, line: { color: "#000", width: 0.6 } },
    hovertemplate: `<b>%{customdata[0]}</b> · ${g} skor %{customdata[2]}<br>%{customdata[1]}<br>${M[0][0]}: %{customdata[3]}<br>${M[1][0]}: %{customdata[4]}<br>${M[2][0]}: %{customdata[5]}<extra></extra>` }; }).filter(Boolean);
  const n = $("#rt3n"), miss = rows.length - pts.length;
  if (n) n.innerHTML = `${pts.length} saham digambar${miss ? ` (${miss} tidak punya data untuk salah satu sumbu)` : ""}. Warna = rating, besar titik = kapitalisasi pasar. Mengikuti filter rating/sektor/pencarian di atas — klik label rating di legenda untuk menyembunyikannya. Sumbu dipangkas di persentil 1–99 supaya pencilan tidak merusak skala; nilai asli tetap muncul saat kursor diarahkan.`;
  if (!pts.length) { p3Purge(el.parentElement); el.innerHTML = `<div class="callout">Tidak ada saham dengan data lengkap untuk ketiga sumbu ini.</div>`; return; }
  p3Plot(el, traces, p3Layout([M[0][0], M[1][0], M[2][0], { range: lim[0] }, { range: lim[1] }, { range: lim[2] }]), "rt",
    (p) => { const t = p.customdata && p.customdata[0]; if (t) openDetail(t, true, "fa"); });
}

/* ---- Halaman saham: tab 3D (beli & tahan, beta bergulir, struktur volatilitas) ---- */
const D3M = [["bh", "Beli & tahan"], ["beta", "Beta bergulir"], ["vol", "Volatilitas"]];
function d3Align(c, D) { const off = D - c.length, out = new Array(D).fill(null); let last = null, f0 = -1;
  for (let i = 0; i < c.length; i++) { const v = c[i] > 0 ? c[i] : null; if (v != null && f0 < 0) f0 = i + off; if (f0 >= 0) out[i + off] = v ?? last; if (v != null) last = v; }
  return { c: out, f0 }; }
async function tab3d(s) {
  let ix, P;
  try { [ix, P] = await Promise.all([pxGet("_ix"), pxGet(s.ticker)]); } catch (e) { return `<div class="callout red">Histori harga ${s.ticker} belum tersedia (${esc(e.message)}).</div>`; }
  const D = ix.d.length, A = d3Align(P.tr || P.c, D), M = d3Align(ix.ihsg, D);
  if (A.f0 < 0 || D - A.f0 < 130) return `<div class="callout">Histori harga ${s.ticker} kurang dari ±6 bulan — belum cukup untuk analisis 3D.</div>`;
  S.d3 = { t: s.ticker, d: ix.d, c: A.c, f0: A.f0, m: M.c };
  const m = store.get("d3m", "bh"), u = store.get("d3u", "t");
  return `<div class="panel"><h3>Analisis 3D <span class="fn">${s.ticker} · histori harga ±${num((D - A.f0) / 252, 1)} tahun · seret = putar · scroll = zoom</span></h3><div class="pb">
    <div class="filters">${D3M.map(([k, l]) => `<button data-d3m="${k}" class="${m === k ? "on" : ""}">${l}</button>`).join("")}
      ${m === "bh" ? `<span class="mut small" style="margin-left:10px">Sumbu tinggi</span><button data-d3u="t" class="${u === "t" ? "on" : ""}">Return total</button><button data-d3u="a" class="${u === "a" ? "on" : ""}">Per tahun</button>` : ""}</div>
    <div id="d3c" class="p3d"></div><div id="d3n"></div></div></div>`;
}
function d3Draw() {
  const el = $("#d3c"), nt = $("#d3n"), Q = S.d3; if (!el || !Q) return;
  const m = store.get("d3m", "bh"), u = store.get("d3u", "t"), { d, c, f0 } = Q, D = d.length;
  const step = D - f0 > 900 ? 5 : 3, idx = []; 
  if (m === "bh") {
    const H = [[3, 63], [6, 126], [12, 252], [18, 378], [24, 504], [36, 756]].filter(([, h]) => D - f0 > h + 20);
    for (let i = f0; i < D - H[0][1]; i += step) idx.push(i);
    const val = (i, h, arr = c) => { if (i + h >= D || !(arr[i] > 0) || !(arr[i + h] > 0)) return null; const g = arr[i + h] / arr[i]; return (u === "a" ? Math.pow(g, 252 / h) - 1 : g - 1) * 100; };
    const Zr = H.map(([, h]) => idx.map((i) => val(i, h))), flat = Zr.flat().filter((v) => v != null);
    const hi = Math.max(5, p3q(flat, 0.99)), lo = Math.max(-95, p3q(flat, 0.01)), ext = Math.max(Math.abs(p3q(flat, 0.05)), Math.abs(p3q(flat, 0.95)), 5);
    const Zc = Zr.map((r) => r.map((v) => (v == null ? null : Math.max(lo, Math.min(hi, v)))));
    const tr = [{ type: "surface", x: idx, y: H.map(([b]) => b), z: Zc, surfacecolor: Zc, cmin: -ext, cmax: ext, colorscale: DIVCS(COL.down, COL.up), connectgaps: false,
      colorbar: { title: { text: u === "a" ? "%/th" : "%", side: "right", font: { size: 10 } }, thickness: 10, len: 0.6, x: 0.94, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 },
      customdata: H.map(([b]) => idx.map((i) => `Beli ${d[i]} · tahan ${b} bln`)), hovertemplate: `%{customdata}<br>${u === "a" ? "Per tahun" : "Return total"}: %{z:+.1f}%<extra></extra>`,
      contours: { z: { show: true, start: 0, end: 0.001, size: 1, color: "#F2F2F2", width: 3 } }, lighting: { ambient: 0.85, diffuse: 0.5, specular: 0.08 } }];
    const L = p3Layout(["Tanggal beli", "Lama tahan (bulan)", u === "a" ? "Return per tahun (%)" : "Return total (%)", p3DateAx(d, idx), { tickvals: H.map(([b]) => b) }, {}], { showlegend: false });
    p3Plot(el, tr, L, "d3bh");
    const st = (arr, h) => { const r = []; for (let i = f0; i + h < D; i++) if (arr[i] > 0 && arr[i + h] > 0) r.push(arr[i + h] / arr[i] - 1); return r; };
    const mf0 = Q.m.findIndex((v) => v > 0);
    nt.innerHTML = `<div class="tw" style="margin-top:8px"><table class="small"><thead><tr><th>Tahan</th><th class="r">Jumlah tanggal beli</th><th class="r">Peluang untung</th><th class="r">Median</th><th class="r">Median /th</th><th class="r">Terburuk</th><th class="r">Terbaik</th><th class="r">IHSG peluang untung</th></tr></thead><tbody>
      ${H.map(([b, h]) => { const r = st(c, h).sort((x, y) => x - y); if (!r.length) return ""; const md = p3q(r, 0.5), pw = r.filter((x) => x > 0).length / r.length;
        const rm = st(Q.m.map((v, i) => (i >= Math.max(f0, mf0) ? v : null)), h), pm = rm.length ? rm.filter((x) => x > 0).length / rm.length : null;
        return `<tr><td>${b} bulan</td><td class="r">${num(r.length)}</td><td class="r ${pw >= 0.6 ? "up" : pw < 0.45 ? "down" : ""}"><b>${num(pw * 100, 0)}%</b></td><td class="r ${cls(md)}">${pct(md, 0)}</td>
          <td class="r ${cls(md)}">${pct(Math.pow(1 + md, 252 / h) - 1, 1)}</td><td class="r down">${pct(r[0], 0)}</td><td class="r up">${pct(r[r.length - 1], 0)}</td><td class="r mut">${pm == null ? "–" : num(pm * 100, 0) + "%"}</td></tr>`; }).join("")}</tbody></table></div>
      <div class="note">Tiap titik di permukaan = hasil kalau membeli ${Q.t} di tanggal itu (sumbu depan) lalu menahannya sekian bulan (sumbu samping). Garis putih = batas impas 0%. Tabel memakai <b>semua</b> tanggal beli harian. Untuk saham yang cocok disimpan lama, peluang untung biasanya naik dan sebaran hasilnya menyempit seiring lama tahan; kalau tidak, hasilnya lebih ditentukan kapan masuk daripada lama menahan.
      <span class="mut">Return saham <b>sudah termasuk dividen</b> (diinvestasikan ulang di tanggal ex); IHSG pembanding tanpa dividen, jadi selisihnya sedikit menguntungkan saham. Tanggal beli yang berdekatan saling tumpang tindih, jadi jumlah sampel bukan kejadian independen.</span></div>`;
    return;
  }
  const r = new Array(D).fill(null), rm = new Array(D).fill(null);
  for (let i = f0 + 1; i < D; i++) { if (c[i] > 0 && c[i - 1] > 0) r[i] = Math.log(c[i] / c[i - 1]); if (Q.m[i] > 0 && Q.m[i - 1] > 0) rm[i] = Math.log(Q.m[i] / Q.m[i - 1]); }
  if (m === "beta") {
    const W = [[3, 63], [6, 126], [12, 252], [24, 504]].filter(([, w]) => D - f0 > w + 30);
    const ps = [[0, 0, 0, 0, 0]];         // prefix: n, Σx, Σy, Σxy, Σxx (x = IHSG, y = saham)
    for (let i = 0; i < D; i++) { const p = ps[i], ok = r[i] != null && rm[i] != null, x = ok ? rm[i] : 0, y = ok ? r[i] : 0; ps.push([p[0] + (ok ? 1 : 0), p[1] + x, p[2] + y, p[3] + x * y, p[4] + x * x]); }
    const beta = (t, w) => { if (t - w < f0) return null; const a = ps[t + 1], b = ps[t + 1 - w], n = a[0] - b[0]; if (n < w * 0.7) return null;
      const sx = a[1] - b[1], sy = a[2] - b[2], sxy = a[3] - b[3], sxx = a[4] - b[4], vx = sxx - (sx * sx) / n; return vx > 0 ? (sxy - (sx * sy) / n) / vx : null; };
    for (let t = f0 + W[0][1]; t < D; t += step) idx.push(t); if (idx[idx.length - 1] !== D - 1) idx.push(D - 1);
    const Z = W.map(([, w]) => idx.map((t) => beta(t, w))), fl = Z.flat().filter((v) => v != null), e = Math.max(0.4, Math.abs(p3q(fl, 0.98) - 1), Math.abs(1 - p3q(fl, 0.02)));
    const tr = [{ type: "surface", x: idx, y: W.map(([b]) => b), z: Z, surfacecolor: Z, cmin: 1 - e, cmax: 1 + e, colorscale: DIVCS(COL.s2, COL.s1), connectgaps: false,
      colorbar: { title: { text: "beta", side: "right", font: { size: 10 } }, thickness: 10, len: 0.6, x: 0.94, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 },
      customdata: W.map(([b]) => idx.map((t) => `${d[t]} · jendela ${b} bln`)), hovertemplate: "%{customdata}<br>Beta %{z:.2f}<extra></extra>", lighting: { ambient: 0.85, diffuse: 0.5, specular: 0.08 } },
      { type: "surface", x: idx, y: W.map(([b]) => b), z: W.map(() => idx.map(() => 1)), showscale: false, opacity: 0.14, colorscale: [[0, "#F2F2F2"], [1, "#F2F2F2"]], hoverinfo: "skip" }];
    p3Plot(el, tr, p3Layout(["Tanggal", "Jendela (bulan)", "Beta vs IHSG", p3DateAx(d, idx), { tickvals: W.map(([b]) => b) }, {}], { showlegend: false }), "d3beta");
    nt.innerHTML = `<div class="tiles" style="margin-top:8px">${W.map(([b, w]) => { const now = beta(D - 1, w), h = idx.map((t) => beta(t, w)).filter((v) => v != null);
      return `<div class="tile"><div class="l">Beta ${b} bln</div><div class="v">${num(now, 2)}</div><div class="mut small">rentang ${num(Math.min(...h), 2)} – ${num(Math.max(...h), 2)}</div></div>`; }).join("")}</div>
      <div class="note">Beta = seberapa besar ${Q.t} ikut bergerak saat IHSG naik/turun 1% (return harian log, jendela bergulir). Bidang putih = beta 1. Permukaan yang <b>rata</b> berarti beta stabil dan biaya ekuitas CAPM bisa dipercaya; permukaan yang bergelombang berarti beta berubah-ubah — angka di tab CAPM sangat tergantung periode yang dipilih. Warna biru = lebih tenang dari pasar, oranye = lebih liar.</div>`;
    return;
  }
  const W = [[10, "2 mgg"], [21, "1 bln"], [63, "3 bln"], [126, "6 bln"], [252, "12 bln"]].filter(([w]) => D - f0 > w + 30);
  const ps = [[0, 0, 0]]; for (let i = 0; i < D; i++) { const p = ps[i], v = r[i]; ps.push([p[0] + (v != null ? 1 : 0), p[1] + (v || 0), p[2] + (v || 0) * (v || 0)]); }
  const pm = [[0, 0, 0]]; for (let i = 0; i < D; i++) { const p = pm[i], v = rm[i]; pm.push([p[0] + (v != null ? 1 : 0), p[1] + (v || 0), p[2] + (v || 0) * (v || 0)]); }
  const vol = (P, t, w) => { if (t - w < f0) return null; const a = P[t + 1], b = P[t + 1 - w], n = a[0] - b[0]; if (n < w * 0.7 || n < 5) return null; const mu = (a[1] - b[1]) / n, v = ((a[2] - b[2]) - n * mu * mu) / (n - 1); return v > 0 ? Math.sqrt(v * 252) * 100 : null; };
  for (let t = f0 + W[0][0]; t < D; t += step) idx.push(t); if (idx[idx.length - 1] !== D - 1) idx.push(D - 1);
  const Z = W.map(([w]) => idx.map((t) => vol(ps, t, w))), fl = Z.flat().filter((v) => v != null), top = p3q(fl, 0.99);
  const Zc = Z.map((rw) => rw.map((v) => (v == null ? null : Math.min(v, top))));
  const tr = [{ type: "surface", x: idx, y: W.map((_, k) => k), z: Zc, surfacecolor: Zc, cmin: p3q(fl, 0.02), cmax: top, colorscale: [[0, "#1d1408"], [0.5, "#9a5a12"], [1, "#ffc061"]], connectgaps: false,
    colorbar: { title: { text: "%/th", side: "right", font: { size: 10 } }, thickness: 10, len: 0.6, x: 0.94, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 },
    customdata: W.map(([, l]) => idx.map((t) => `${d[t]} · jendela ${l}`)), hovertemplate: "%{customdata}<br>Volatilitas %{z:.0f}%/th<extra></extra>", lighting: { ambient: 0.85, diffuse: 0.5, specular: 0.08 } }];
  p3Plot(el, tr, p3Layout(["Tanggal", "Jendela", "Volatilitas tahunan (%)", p3DateAx(d, idx), { tickvals: W.map((_, k) => k), ticktext: W.map(([, l]) => l) }, {}], { showlegend: false }), "d3vol");
  nt.innerHTML = `<div class="tw" style="margin-top:8px"><table class="small"><thead><tr><th>Jendela</th><th class="r">Sekarang</th><th class="r">Persentil vs histori</th><th class="r">IHSG</th><th class="r">Rasio vs IHSG</th></tr></thead><tbody>
    ${W.map(([w, l]) => { const now = vol(ps, D - 1, w), h = idx.map((t) => vol(ps, t, w)).filter((v) => v != null), pc = now == null ? null : h.filter((v) => v <= now).length / h.length, mi = vol(pm, D - 1, w);
      return `<tr><td>${l}</td><td class="r"><b>${num(now, 0)}%</b></td><td class="r ${pc > 0.8 ? "down" : pc < 0.2 ? "up" : ""}">${pc == null ? "–" : num(pc * 100, 0)}</td><td class="r mut">${num(mi, 0)}%</td><td class="r">${now && mi ? num(now / mi, 1) + "x" : "–"}</td></tr>`; }).join("")}</tbody></table></div>
    <div class="note">Volatilitas realisasi (simpangan baku return harian × √252) untuk jendela pendek sampai 1 tahun. Puncak tajam di sisi jendela pendek = guncangan sesaat; kalau sisi 12 bulan ikut naik, risikonya bertahan lama. Persentil &gt; 80 = sedang di zona paling bergejolak dalam histori saham ini.</div>`;
}
document.addEventListener("click", (e) => {
  if (S.dtab !== "d3" || !S.ticker) return;
  const a = e.target.closest("[data-d3m]"), b = e.target.closest("[data-d3u]"); if (!a && !b) return;
  if (a) store.set("d3m", a.dataset.d3m); if (b) store.set("d3u", b.dataset.d3u);
  const y = $("#detail").scrollTop; openDetail(S.ticker, false, "d3").then(() => { $("#detail").scrollTop = y; });
});

/* ---- F1 MKT: rotasi sektor 3D (indeks sektor dari engine/sectsent.py) ---- */
function sec3Panel() {
  const ss = S.d.market.sectsent; if (!ss || !ss.sectors || !ss.hd) return "";
  const m = store.get("sec3", "cum");
  return `<div class="panel" style="margin-top:10px"><h3>Rotasi Sektor 3D <span class="fn">tiap pita = satu sektor · tinggi = kekuatan relatif · seret = putar</span></h3><div class="pb">
    <div class="filters"><button data-sec3="cum" class="${m === "cum" ? "on" : ""}">Kumulatif ±2 tahun</button><button data-sec3="mom" class="${m === "mom" ? "on" : ""}">Momentum 3 bulan</button></div>
    <div id="sec3d" class="p3d"></div><div class="note" id="sec3n"></div></div></div>`;
}
function sec3Draw() {
  const el = $("#sec3d"), ss = S.d.market.sectsent; if (!el || !ss) return;
  const m = store.get("sec3", "cum"), hd = ss.hd, L = hd.length;
  const names = Object.keys(ss.sectors).filter((k) => (ss.sectors[k].px || []).filter((v) => v != null).length > 130);
  if (names.length < 3) { el.innerHTML = `<div class="callout">Data indeks sektor belum cukup.</div>`; return; }
  const PX = names.map((k) => { const a = ss.sectors[k].px, off = L - a.length, o = new Array(L).fill(null); let last = null; for (let i = 0; i < a.length; i++) { if (a[i] != null) last = a[i]; o[i + off] = last; } return o; });
  const t0 = Math.max(...PX.map((a) => a.findIndex((v) => v != null)));
  const avg = new Array(L).fill(null); avg[t0] = 1;
  for (let t = t0 + 1; t < L; t++) { const rs = PX.map((a) => (a[t] && a[t - 1] ? a[t] / a[t - 1] - 1 : null)).filter((v) => v != null); avg[t] = avg[t - 1] * (1 + (rs.length ? rs.reduce((x, y) => x + y, 0) / rs.length : 0)); }
  const lag = 63, start = m === "mom" ? t0 + lag : t0, idx = [];
  for (let t = start; t < L; t += 5) idx.push(t); if (idx[idx.length - 1] !== L - 1) idx.push(L - 1);
  const val = (a, t) => (m === "mom" ? (a[t] / a[t - lag] - avg[t] / avg[t - lag]) * 100 : ((a[t] / a[t0]) / (avg[t] / avg[t0]) - 1) * 100);
  const ser = names.map((k, j) => ({ k, z: idx.map((t) => val(PX[j], t)) })).sort((a, b) => a.z[a.z.length - 1] - b.z[b.z.length - 1]);
  const ext = Math.max(3, p3q(ser.flatMap((x) => x.z.map(Math.abs)), 0.97));
  const tr = ser.map((x, j) => ({ type: "surface", name: x.k, x: idx, y: [j - 0.36, j + 0.36], z: [x.z, x.z], surfacecolor: [x.z, x.z], cmin: -ext, cmax: ext, colorscale: DIVCS(COL.down, COL.up), showscale: j === 0,
    colorbar: { title: { text: "% vs rata²", side: "right", font: { size: 10 } }, thickness: 10, len: 0.6, x: 0.94, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 },
    customdata: [idx.map((t) => hd[t]), idx.map((t) => hd[t])], hovertemplate: `<b>${esc(x.k)}</b> · %{customdata}<br>vs rata-rata sektor: %{z:+.1f}%<extra></extra>`, lighting: { ambient: 0.9, diffuse: 0.45, specular: 0.05 } }));
  const L3 = p3Layout(["Tanggal", "", m === "mom" ? "Return 3 bln − rata² sektor (%)" : "Kinerja relatif kumulatif (%)", p3DateAx(hd, idx), { tickvals: ser.map((_, j) => j), ticktext: ser.map((x) => x.k), title: { text: "" } }, {}], { showlegend: false });
  L3.scene.camera = { eye: { x: 1.25, y: -1.55, z: 0.75 }, center: { x: 0, y: 0, z: -0.12 } };
  L3.scene.aspectratio = { x: 1.5, y: 1.1, z: 0.6 };
  p3Plot(el, tr, L3, "sec3" + m);
  const top = ser.slice(-3).reverse(), bot = ser.slice(0, 3), lab = (x) => `<b>${esc(x.k)}</b> <span class="${cls(x.z[x.z.length - 1])}">${x.z[x.z.length - 1] > 0 ? "+" : ""}${num(x.z[x.z.length - 1], 1)}%</span>`;
  $("#sec3n").innerHTML = `Terkuat: ${top.map(lab).join(" · ")} — terlemah: ${bot.map(lab).join(" · ")}. ${m === "mom" ? "Momentum = return 3 bulan sektor dikurangi rata-rata semua sektor; gelombang naik-turun memperlihatkan giliran sektor yang memimpin." : `Kinerja relatif sejak ${hd[t0]} dibanding rata-rata semua sektor (bobot sama).`} Indeks sektor = rata-rata return saham likuid di sektor itu (bobot sama), harga tanpa dividen. Pita paling belakang = pemimpin saat ini.`;
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-sec3]"); if (!b || S.view !== "mkt") return; store.set("sec3", b.dataset.sec3); $$("[data-sec3]").forEach((x) => x.classList.toggle("on", x === b)); sec3Draw(); });

/* ---- F6 MAP: peta pasar 3D (kotak per saham, tinggi & warna = metrik warna yang dipilih) ---- */
const MAPZ = { chg: "Perubahan hari ini (%)", w1: "Return 1 minggu (%)", m1: "Return 1 bulan (%)", m3: "Return 3 bulan (%)", flow: "Flow 5H vs normal (%)", skor: "Skor model − 50", rt: "Skor rating − 55" };
function map3Draw(el, secItems, cval, cscale, ctext, size) {
  const W = 1000, H = 620, X = [], Y = [], Zs = [], I = [], J = [], K = [], IN = [], TX = [], TK = [], lab = { x: [], y: [], z: [], t: [] };
  const F = [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const zmax = cscale * 150, box = (x0, y0, x1, y1, z1, it, tx, t) => { const b = X.length;
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([x, y]) => { X.push(x); Y.push(H - y); Zs.push(0); });
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([x, y]) => { X.push(x); Y.push(H - y); Zs.push(z1); });
    for (let q = 0; q < 8; q++) { IN.push(it); TX.push(tx); } F.forEach(([a, b2, c2]) => { I.push(b + a); J.push(b + b2); K.push(b + c2); }); TK.push(t); };
  squarify(secItems, 0, 0, W, H).forEach((r) => {
    const tiles = r.i.arr.map((s) => ({ s, v: size(s) })).sort((a, b) => b.v - a.v), pad = 5; let zt = 0;
    squarify(tiles, r.x + pad, r.y + pad, r.w - pad * 2, r.h - pad * 2).forEach((q) => {
      const s = q.i.s, v = cval(s), g = Math.min(1.2, Math.max(q.w, q.h) * 0.06);
      const z = v == null ? 0.02 * cscale * 100 : Math.max(-zmax, Math.min(zmax, v * 100)) || 0.02 * cscale * 100;
      if (z > zt) zt = z;
      box(q.x + g, q.y + g, q.x + q.w - g, q.y + q.h - g, z, v == null ? 0 : Math.max(-1, Math.min(1, v / cscale)), `<b>${s.ticker}</b> ${esc(String(s.name || "").slice(0, 28))}<br>${esc(s.sector)}<br>${ctext(s)} · harga ${num(s.last)}`, s.ticker);
    });
    if (r.w > 60 && r.h > 40) { lab.x.push(r.x + r.w / 2); lab.y.push(H - r.y - 10); lab.z.push(Math.max(zt, 0) + cscale * 12); lab.t.push(r.i.name); }
  });
  const tr = [{ type: "mesh3d", x: X, y: Y, z: Zs, i: I, j: J, k: K, intensity: IN, intensitymode: "vertex", cmin: -1, cmax: 1, showscale: false, flatshading: true,
      colorscale: [[0, "rgb(205,46,54)"], [0.5, "rgb(40,40,40)"], [1, "rgb(24,150,72)"]], text: TX, hovertemplate: "%{text}<extra></extra>",
      lighting: { ambient: 0.62, diffuse: 0.75, specular: 0.05, roughness: 0.95, fresnel: 0.05 }, lightposition: { x: 800, y: -1500, z: 3000 } },
    { type: "scatter3d", mode: "text", x: lab.x, y: lab.y, z: lab.z, text: lab.t, textfont: { size: 11, color: "#F2F2F2", family: "JetBrains Mono, monospace" }, hoverinfo: "skip" }];
  const hid = { visible: false, showbackground: false, showgrid: false, zeroline: false };
  const L = p3Layout(["", "", MAPZ[S.mapColor] || "", hid, hid, { title: { text: MAPZ[S.mapColor] || "", font: { size: 10, color: "#8c8c8c" } }, showbackground: false, gridcolor: "#1a1a1a" }], { showlegend: false });
  L.scene.aspectmode = "manual"; L.scene.aspectratio = { x: 1.6, y: (1.6 * H) / W, z: 0.45 };
  L.scene.camera = { eye: { x: 0.15, y: -1.45, z: 1.05 }, center: { x: 0, y: 0.05, z: -0.15 } };
  p3Plot(el, tr, L, "map", (p) => { const n = p.pointNumber; const t = n != null ? TK[Math.floor(n / 8)] : null; if (t) openDetail(t, true); });
}

/* ---- label alfa CAPM (dihitung mesin tiap run: 2 thn mingguan, total return, rf = yield SBN 10 th terbaru) ---- */
function caChip(s, full) {
  const c = s && s.ca; if (!c) return "";
  const C = (S.d.market || {}).capm || {}, tip = `Alfa Jensen CAPM ${c.a > 0 ? "+" : ""}${num(c.a, 1)}%/thn, t = ${num(c.t, 2)}, beta ${num(c.b, 2)} · ${C.win || "2 tahun mingguan"} · rf ${num(C.rf, 2)}% (${C.rf_src || ""}) · dihitung otomatis`;
  if (c.l === "+") return `<span class="ixb ain" title="${esc(tip)} — alfa positif nyata: kinerja di atas yang 'pantas' untuk risikonya">α+ ${num(c.a, 0)}%</span>`;
  if (c.l === "-") return `<span class="ixb aout" title="${esc(tip)} — alfa negatif nyata: kinerja di bawah yang 'pantas' untuk risikonya">α− ${num(Math.abs(c.a), 0)}%</span>`;
  return full ? `<span class="ixb" title="${esc(tip)} — belum berbeda nyata dari nol">α ${c.a > 0 ? "+" : ""}${num(c.a, 0)}%</span>` : "";
}

/* ---- label anggota indeks & kandidat (engine/indices.py) ---- */
const IXL = { IDX30: "IDX30", LQ45: "LQ45", IDX80: "IDX80", MSCI: "MSCI", MSCIS: "MSCI SC" };
const IXN = (k) => ((((S.d.market || {}).ix || {}).idx || {})[k] || {}).nama || IXL[k];
function ixChips(s, full) {
  const x = s && s.ix; if (!x) return "";
  const m = x.m || [], bei = ["IDX30", "LQ45", "IDX80"].find((k) => m.includes(k)), ms = m.includes("MSCI") ? "MSCI" : m.includes("MSCIS") ? "MSCIS" : null;
  const show = full ? m : [bei, ms].filter(Boolean);
  return show.map((k) => `<span class="ixb${k.startsWith("MSCI") ? " ms" : ""}" title="Anggota ${esc(IXN(k))}">${IXL[k]}</span>`).join("") + (full && x.hsc ? `<span class="ixb cout" title="Masuk daftar konsentrasi kepemilikan tinggi (HSC) BEI — dikecualikan dari IHSG & indeks BEI">HSC</span>` : "") +
    Object.entries(x.c || {}).filter(([k]) => full || k !== "IDX80" || !bei).map(([k, v]) => v === "in"
      ? `<span class="ixb cin" title="Perkiraan kandidat MASUK ${k} di evaluasi berikutnya (likuiditas 12 bulan & kapitalisasi free float) — bukan kepastian">+${k}?</span>`
      : `<span class="ixb cout" title="Perkiraan RAWAN KELUAR dari ${k}${x.ff != null ? ` — free float ±${num(x.ff, 1)}%` : ""} — bukan kepastian">−${k}?</span>`).join("");
}
function ixPanel() {
  const X = (S.d.market || {}).ix; if (!X) return "";
  const lk = (arr) => arr.length ? arr.map(([t]) => `<span class="tk" data-t="${t}" data-rtfa="1" style="cursor:pointer">${t}</span>`).join(" ") : `<span class="mut">–</span>`;
  return `<div class="panel"><h3>Indeks & Kandidat <span class="fn">perkiraan, bukan kepastian</span></h3><div class="pb small">
    <table><thead><tr><th>Indeks</th><th class="r">Anggota</th><th>Berlaku</th></tr></thead><tbody>
    ${Object.entries(X.idx).map(([k, v]) => `<tr><td><span class="ixb${k.startsWith("MSCI") ? " ms" : ""}">${IXL[k]}</span> ${esc(v.nama)}</td><td class="r">${v.jumlah}${v.sebagian ? `<span class="amb" title="${esc(v.catatan || "")}">/${v.n}*</span>` : v.jumlah !== v.n ? `<span class="amb" title="${esc(v.catatan || "")}">/${v.n}*</span>` : ""}</td><td class="mut">${esc(v.berlaku || "")}${v.sampai ? ` s/d ${esc(v.sampai)}` : ""}</td></tr>`).join("")}
    </tbody></table>
    ${["LQ45", "IDX30", "IDX80"].map((k) => X.cand[k] ? `<div style="margin-top:8px"><b>${k}</b> · <span class="up">kandidat masuk:</span> ${lk(X.cand[k].in.slice(0, 8))}<br><span class="down">rawan keluar:</span> ${lk(X.cand[k].out.slice(0, 8))}</div>` : "").join("")}
    <div class="note">Kandidat masuk = bukan anggota tapi masuk peringkat atas di <b>kedua</b> ukuran: rata-rata nilai transaksi 12 bulan & kapitalisasi free float (data Yahoo). Rawan keluar = anggota yang lemah di kedua ukuran, atau masuk daftar HSC. ${X.hsc ? `${X.hsc} saham HSC yang diketahui dikecualikan.` : ""} Daftar HSC resmi BEI lebih luas (300+ saham) dan tidak bisa diambil otomatis, jadi saham konglomerasi berkonsentrasi tinggi masih bisa muncul sebagai kandidat — cek dulu sebelum dipakai. ${esc((X.jadwal || {}).BEI || "")}.
    <br><b>MSCI:</b> ${esc((X.jadwal || {}).MSCI || "")} — karena itu tidak ada kandidat masuk MSCI. ${Object.values(X.idx).filter((v) => v.catatan).map((v) => "* " + esc(v.catatan)).join(" ")}</div></div></div>`;
}

/* ================= F2 RATING · peringkat kualitas semua saham ================= */
const RT_SORT = [["s", "Skor"], ["neraca", "Neraca"], ["profit", "Profitabilitas"], ["growth", "Pertumbuhan"], ["quality", "Kualitas laba"], ["stab", "Stabilitas"], ["scale", "Skala"], ["up", "Selisih harga wajar"]];
function vRating(root) {
  root.innerHTML = `<span class="mut">Memuat rating…</span>`;
  loadFund().then(() => { if (S.view === "rating") rtRender(root); });
}
function rtRender(root) {
  const F0 = (S.fund && S.fund.items) || {}, sum = S.fund && S.fund.rating;
  const st = (S.rtF = S.rtF || { g: "", sec: "", q: "", sort: "s", ig: false, ix: "", ca: "" });
  const ixOk = (s) => { const x = s.ix || {}; if (!st.ix) return true; if (st.ix === "in") return Object.values(x.c || {}).includes("in"); if (st.ix === "out") return Object.values(x.c || {}).includes("out");
    return st.ix === "MSCI" ? (x.m || []).some((k) => k.startsWith("MSCI")) : (x.m || []).includes(st.ix); };
  const all = S.d.stocks.filter((s) => F0[s.ticker] && F0[s.ticker].rt).map((s) => ({ s, f: F0[s.ticker], rt: F0[s.ticker].rt, up: upside(s) }));
  if (!all.length) { root.innerHTML = `<div class="callout">Rating belum tersedia. Tunggu update data berikutnya (rating dihitung dari laporan keuangan di tab FA).</div>`; return; }
  const secs = [...new Set(all.map((x) => x.s.sector))].sort();
  const q = st.q.trim().toUpperCase();
  let rows = all.filter((x) => (!st.g || x.rt.r === st.g) && (!st.sec || x.s.sector === st.sec) && (!st.ig || RT_ORDER.indexOf(x.rt.r) <= 3) && ixOk(x.s) && (!st.ca || (x.s.ca && x.s.ca.l === st.ca)) &&
    (!q || x.s.ticker.includes(q) || String(x.s.name || "").toUpperCase().includes(q)));
  const key = (x) => (st.sort === "s" ? x.rt.s : st.sort === "up" ? x.up : x.rt.p[st.sort]);
  rows.sort((a, b) => (key(b) ?? -1e9) - (key(a) ?? -1e9));
  const cnt = Object.fromEntries(RT_ORDER.map((g) => [g, all.filter((x) => x.rt.r === g).length]));
  const mx = Math.max(1, ...Object.values(cnt)), ig = all.filter((x) => RT_ORDER.indexOf(x.rt.r) <= 3).length;
  const bySec = secs.map((sc) => { const v = all.filter((x) => x.s.sector === sc); return [sc, v.reduce((a, x) => a + x.rt.s, 0) / v.length, v.length]; }).sort((a, b) => b[1] - a[1]);
  const pc = (v) => (v == null ? `<td class="r mut">–</td>` : `<td class="r" style="color:${RT_COL[rtGrade(v)]}">${num(v)}</td>`);
  S.rtRows = rows; p3Purge(root);
  root.innerHTML = `<div class="grid g21">
    <div class="stack">
      <div class="panel"><h3>Rating Kualitas Saham <span class="fn">${all.length} saham dinilai · rating internal Dumbpamine, bukan peringkat kredit</span></h3><div class="pb">
        <div class="filters"><button data-rtg="" class="${!st.g ? "on" : ""}">Semua ${all.length}</button>${RT_ORDER.map((g) => `<button data-rtg="${g}" class="${st.g === g ? "on" : ""}" style="${cnt[g] ? "" : "opacity:.45"}"><b style="color:${RT_COL[g]}">${g}</b> ${cnt[g]}</button>`).join("")}
          <button data-rtig="1" class="${st.ig ? "on" : ""}" title="AAA sampai BBB">Layak investasi (≥ BBB)</button></div>
        ${(S.d.market || {}).ix ? `<div class="filters"><span class="mut small">Indeks</span>${[["", "Semua"], ["IDX30", "IDX30"], ["LQ45", "LQ45"], ["IDX80", "IDX80"], ["MSCI", "MSCI"], ["in", "Kandidat masuk"], ["out", "Rawan keluar"]]
          .map(([k, l]) => `<button data-rtix="${k}" class="${st.ix === k ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
        ${(S.d.market || {}).capm ? `<div class="filters"><span class="mut small">Alfa CAPM</span>${[["", "Semua"], ["+", "α+ nyata"], ["-", "α− nyata"]]
          .map(([k, l]) => `<button data-rtca="${k}" class="${(st.ca || "") === k ? "on" : ""}">${l}</button>`).join("")}<span class="mut small" style="margin-left:8px">rf ${num(S.d.market.capm.rf, 2)}% · ${esc(S.d.market.capm.rf_src || "")}</span></div>` : ""}
        <div class="filters"><select id="rt-sec"><option value="">Semua sektor</option>${secs.map((x) => `<option ${st.sec === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
          <input id="rt-q" value="${esc(st.q)}" placeholder="Cari kode / nama" autocomplete="off" spellcheck="false" style="width:150px">
          <span class="mut small" style="margin-left:6px">Urut</span>${RT_SORT.map(([k, l]) => `<button data-rts="${k}" class="${st.sort === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="tw" style="max-height:640px;overflow:auto"><table><thead><tr><th>Saham</th><th>Nama</th><th>Indeks</th><th class="r" title="Alfa Jensen CAPM per tahun (2 thn mingguan, termasuk dividen); tebal = nyata (|t| ≥ 2)">Alfa</th><th>Rating</th><th class="r">Skor</th>
          ${Object.keys(RT_PIL).map((k) => `<th class="r" title="${RT_PIL[k]}">${{ neraca: "Neraca", profit: "Profit", growth: "Tumbuh", quality: "Kual. laba", stab: "Stabil", scale: "Skala" }[k]}</th>`).join("")}
          <th class="r">PER</th><th class="r">PBV</th><th class="r">ROE</th><th class="r">Yield</th><th class="r" title="Selisih harga sekarang ke perkiraan harga wajar (DCF)">vs wajar</th><th></th></tr></thead><tbody>
          ${rows.slice(0, 400).map((x) => `<tr data-t="${x.s.ticker}" data-rtfa="1" style="cursor:pointer"><td class="tk">${x.s.ticker}</td><td class="small" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.s.name || "")}</td>
            <td class="nw">${ixChips(x.s, false)}</td><td class="r ${x.s.ca ? cls(x.s.ca.a) : ""}${x.s.ca && x.s.ca.l ? " b" : " mut"}" title="${x.s.ca ? `t = ${num(x.s.ca.t, 2)} · beta ${num(x.s.ca.b, 2)}` : ""}">${x.s.ca ? (x.s.ca.a > 0 ? "+" : "") + num(x.s.ca.a, 0) + "%" : "–"}</td><td>${rtBadge(x.rt)}</td><td class="r b">${num(x.rt.s)}</td>${Object.keys(RT_PIL).map((k) => pc(x.rt.p[k])).join("")}
            <td class="r">${xr(x.f.pe)}</td><td class="r">${xr(x.f.pbv, 2)}</td><td class="r">${pr(x.f.roe)}</td><td class="r">${pr(dyield(x.s, x.f))}</td>
            <td class="r ${cls(x.up)}">${x.up == null ? "–" : (x.up > 0 ? "+" : "") + num(x.up, 0) + "%"}</td>
            <td class="small down" title="${esc((x.rt.cap || []).join(" · "))}">${x.rt.cap && x.rt.cap.length ? "rem" : ""}${x.rt.fin ? `<span class="mut" title="Bank/keuangan: dinilai dengan ukuran khusus"> keu</span>` : ""}</td></tr>`).join("")}
          </tbody></table></div>
        <div class="note">${rows.length} saham sesuai filter. Klik saham untuk rincian rating di tab FA. "rem" = rating dibatasi aturan mutlak (arahkan kursor untuk alasannya). "keu" = bank/keuangan, dinilai tanpa rasio utang & arus kas. Rating menilai <b>kualitas usaha</b>, bukan murah/mahal — kolom "vs wajar" dari tab DCF.</div></div></div>
      ${rt3Panel()}
    </div>
    <div class="stack">
      ${ixPanel()}
      <div class="panel"><h3>Sebaran Rating</h3><div class="pb">
        <div class="tiles" style="grid-template-columns:repeat(3,1fr);margin-bottom:8px">
          <div class="tile"><div class="l">Dinilai</div><div class="v">${all.length}</div></div>
          <div class="tile"><div class="l">Layak investasi</div><div class="v">${num((ig / all.length) * 100)}%</div><div class="small mut">${ig} saham ≥ BBB</div></div>
          <div class="tile"><div class="l">Skor median</div><div class="v" style="color:${RT_COL[rtGrade(median(all.map((x) => x.rt.s)))]}">${num(median(all.map((x) => x.rt.s)))}</div></div></div>
        ${RT_ORDER.map((g) => `<div class="rtdist" data-rtg="${g}" style="cursor:pointer"><b style="color:${RT_COL[g]}">${g}</b><div class="bar"><span style="width:${(cnt[g] / mx) * 100}%;background:${RT_COL[g]}"></span></div><span class="r">${cnt[g]}</span></div>`).join("")}
      </div></div>
      ${sum && sum.risk ? `<div class="panel"><h3>Rating vs Risiko 12 Bulan <span class="fn">median, deskriptif</span></h3><div class="pb">
        <table class="small"><thead><tr><th>Rating</th><th class="r">Saham</th><th class="r">Volatilitas</th><th class="r">Max drawdown</th></tr></thead><tbody>
        ${RT_ORDER.filter((g) => sum.risk[g] && sum.risk[g].n).map((g) => `<tr><td><b style="color:${RT_COL[g]}">${g}</b></td><td class="r">${sum.risk[g].n}</td><td class="r">${sum.risk[g].vol == null ? "–" : num(sum.risk[g].vol * 100, 0) + "%"}</td><td class="r down">${sum.risk[g].mdd == null ? "–" : pct(sum.risk[g].mdd, 0)}</td></tr>`).join("")}</tbody></table>
        <div class="note">Cek kewajaran: rating yang lebih tinggi semestinya punya gejolak harga lebih kecil. Ini gambaran 12 bulan terakhir, bukan uji prediksi — data laporan Yahoo baru ±4–5 tahun.</div></div></div>` : ""}
      <div class="panel"><h3>Rata-rata Skor per Sektor</h3><div class="pb">
        ${bySec.map(([sc, v, n]) => `<div class="rtdist" data-rtsec="${esc(sc)}" style="cursor:pointer;grid-template-columns:minmax(0,1fr) 90px 110px"><span class="small">${esc(sc)}</span><div class="bar"><span style="width:${v}%;background:${RT_COL[rtGrade(v)]}"></span></div><span class="r small" style="white-space:nowrap">${num(v)} · ${rtGrade(v)} <span class="mut">(${n})</span></span></div>`).join("")}
      </div></div>
      <div class="panel"><h3>Cara Hitung</h3><div class="pb small">Skor 0–100 dari 6 pilar: kesehatan neraca 25%, profitabilitas 25%, pertumbuhan (CAGR pendapatan & laba 3–4 th) 15%, kualitas laba 15%, stabilitas 10%, skala & likuiditas 10%. AAA ≥ 85 · AA ≥ 75 · A ≥ 65 · BBB ≥ 55 · BB ≥ 45 · B ≥ 35 · CCC &lt; 35. Rem mutlak: ekuitas negatif → CCC, rugi 2 tahun → maks B, rugi tahun terakhir → maks BB, utang/ekuitas &gt; 3x → maks BB, FCF negatif 3 tahun → maks BBB, laporan &lt; 3 tahun → maks A. Rincian lengkap di <b data-view="help" style="cursor:pointer">HELP</b>.
        <div class="note">Rating internal Dumbpamine untuk riset, bukan peringkat kredit dan bukan rekomendasi beli/jual.</div></div></div>
    </div></div>`;
  p3Lazy($("#rt3d"), rt3Draw);
}
document.addEventListener("click", (e) => {
  if (S.view !== "rating") return;
  const g = e.target.closest("[data-rtg]"); if (g) { S.rtF.g = S.rtF.g === g.dataset.rtg && g.dataset.rtg ? "" : g.dataset.rtg; rtRender($("#view")); return; }
  if (e.target.closest("[data-rtig]")) { S.rtF.ig = !S.rtF.ig; rtRender($("#view")); return; }
  const so = e.target.closest("[data-rts]"); if (so) { S.rtF.sort = so.dataset.rts; rtRender($("#view")); return; }
  const sc = e.target.closest("[data-rtsec]"); if (sc) { S.rtF.sec = S.rtF.sec === sc.dataset.rtsec ? "" : sc.dataset.rtsec; rtRender($("#view")); return; }
  const rx = e.target.closest("[data-rtix]"); if (rx) { S.rtF.ix = rx.dataset.rtix; rtRender($("#view")); return; }
  const rc = e.target.closest("[data-rtca]"); if (rc) { S.rtF.ca = rc.dataset.rtca; rtRender($("#view")); return; }
  const r3 = e.target.closest("[data-r3p]"); if (r3) { const p = R3P.find((x) => x[0] === r3.dataset.r3p); if (p) { store.set("rt3d", p[2]); $$("[data-r3p]").forEach((b) => b.classList.toggle("on", b === r3)); $$("[data-r3a]").forEach((x, i) => { x.value = p[2][i]; }); rt3Draw(); } return; }
  const tr = e.target.closest("[data-rtfa]"); if (tr && tr.dataset.t) { e.stopPropagation(); openDetail(tr.dataset.t, true, "fa"); }
}, true);
document.addEventListener("change", (e) => {
  if (S.view !== "rating") return;
  if (e.target.id === "rt-sec") { S.rtF.sec = e.target.value; rtRender($("#view")); return; }
  if (e.target.dataset.r3a != null) {
    const ax = r3Cfg().slice(); ax[+e.target.dataset.r3a] = e.target.value; store.set("rt3d", ax);
    $$("[data-r3p]").forEach((b) => b.classList.toggle("on", (R3P.find((x) => x[0] === b.dataset.r3p) || [])[2].join() === ax.join())); rt3Draw();
  }
});
document.addEventListener("keydown", (e) => { if (S.view === "rating" && e.target.id === "rt-q" && e.key === "Enter") { S.rtF.q = e.target.value; rtRender($("#view")); } });
/* ================= F3 PORT · simulasi portofolio & risiko ================= */
const pfCfg = () => Object.assign({ items: [], equity: 100000000, win: 3, rf: 5 }, store.get("pf2", {}));
const pfSet = (c) => store.set("pf2", c);
function pfAdd(t) {          // saham baru: ambil sisa porsi; kalau sudah 100%, porsi lama diperkecil proporsional
  const c = pfCfg();
  if (c.items.some((x) => x.t === t)) { toast(t + " sudah ada di portofolio"); return; }
  const sum = c.items.reduce((a, x) => a + (+x.w || 0), 0), n = c.items.length + 1;
  if (sum < 99.5) c.items.push({ t, w: Math.round((100 - sum) * 10) / 10 });
  else { c.items = c.items.map((x) => ({ t: x.t, w: Math.round(x.w * (1 - 1 / n) * 10) / 10 })); c.items.push({ t, w: Math.round((100 / n) * 10) / 10 }); }
  pfSet(c); toast(t + " masuk portofolio");
}
const PX = {};
async function pxGet(t) {
  if (PX[t]) return PX[t];
  const r = await fetch(`data/px/${t}.json?v=${encodeURIComponent(S.d.meta.generated_at)}`);
  if (!r.ok) throw new Error(t + " HTTP " + r.status);
  let j = await r.json();
  if (j.enc) j = await decryptEnv(j, S.key);
  if (j.c) j.tr = trIndex(j.c, j.dv);
  return (PX[t] = j);
}
/* indeks total return: dividen tunai diinvestasikan ulang di harga penutupan tanggal ex (tr_i = tr_{i-1} × (c_i + d_i) / c_{i-1}) */
function trIndex(c, dv) {
  const d = {}; (dv || []).forEach(([i, v]) => { d[i] = (d[i] || 0) + v; });
  const tr = new Array(c.length).fill(null); let pi = -1;
  for (let i = 0; i < c.length; i++) {
    if (!(c[i] > 0)) continue;
    tr[i] = pi < 0 ? c[i] : tr[pi] * (c[i] + (d[i] || 0)) / c[pi]; pi = i;
  }
  return tr;
}
/* imbal hasil dividen 12 bulan terakhir dari kejadian dividen di file harga */
const dvYield12 = (P) => { if (!P || !P.c) return null; const n = P.c.length, last = P.c[n - 1]; if (!(last > 0)) return null;
  const sm = (P.dv || []).filter(([i]) => i > n - 253).reduce((a, [, v]) => a + v, 0); return sm / last; };
function eqStats(eq, rf, ppy = 252) {
  const r = []; for (let i = 1; i < eq.length; i++) r.push(eq[i] / eq[i - 1] - 1);
  const n = r.length, yrs = n / ppy, mu = r.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, n - 1));
  const dn = Math.sqrt(r.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / n);
  let pk = eq[0], mdd = 0;
  const dd = eq.map((v) => { pk = Math.max(pk, v); const d = v / pk - 1; mdd = Math.min(mdd, d); return d; });
  const cagr = Math.pow(eq[eq.length - 1] / eq[0], 1 / yrs) - 1, vol = sd * Math.sqrt(ppy);
  const srt = r.slice().sort((a, b) => a - b);
  return { cagr, vol, mdd, dd, r, n, yrs, sharpe: vol > 0 ? (mu * ppy - rf) / vol : null, sortino: dn > 0 ? (mu * ppy - rf) / (dn * Math.sqrt(ppy)) : null,
    calmar: mdd < 0 ? cagr / -mdd : null, var95: -srt[Math.floor(0.05 * n)] };
}
const ratioCls = (v, g, b) => (v == null ? "" : v >= g ? "up" : v < b ? "down" : "");
function vPorto(root) {
  const c = pfCfg();
  root.innerHTML = `<div class="grid g21">
    <div class="stack">
      <div class="panel"><h3>Susun Portofolio <span class="fn">pilih saham & porsinya · sisa porsi = kas</span></h3><div class="pb">
        <div class="filters"><input id="pf-add" list="tickers" placeholder="Kode saham, mis. BBCA" autocomplete="off" spellcheck="false" style="width:170px"><button id="pf-addbtn">+ Tambah</button>
          <span class="mut small" style="margin-left:8px">Modal Rp</span><input id="pf-eq" value="${num(c.equity)}" style="width:130px" inputmode="numeric">
          <span class="mut small" style="margin-left:8px">Periode</span>${[1, 3, 5].map((y) => `<button data-pfwin="${y}" class="${c.win === y ? "on" : ""}">${y} th</button>`).join("")}
          <span class="mut small" style="margin-left:8px" title="Dipakai untuk Sharpe & Sortino">Bunga bebas risiko</span><input id="pf-rf" value="${num(c.rf, 2)}" style="width:52px" inputmode="decimal"><span class="mut small">%/th</span></div>
        <div id="pf-tbl"><span class="mut">Memuat…</span></div>
        <div class="filters" style="margin-top:8px"><button data-pfw="eq">Bobot sama</button><button data-pfw="rp" title="Porsi dibagi menurut kebalikan volatilitas: saham yang lebih liar dapat porsi lebih kecil">Risk parity (1/volatilitas)</button><button data-pfw="clr">Kosongkan</button></div>
      </div></div>
      <div class="panel"><h3>Nilai Portofolio vs IHSG <span class="fn">awal = 100 · bobot dijaga tetap · saham termasuk dividen</span></h3><div class="pb"><div class="chart" id="pf-c1"><div class="legend" id="pf-lg"></div></div></div></div>
      <div class="panel"><h3>Drawdown <span class="fn">jarak dari nilai tertinggi sebelumnya</span></h3><div class="pb"><div class="chart sm" id="pf-c2"></div></div></div>
      <div class="panel" id="pf-3dp"><h3>Ruang Portofolio 3D <span class="fn">simulasi Monte Carlo · ribuan kombinasi porsi dari saham yang sama</span></h3><div class="pb">
        <div id="pf-3d" class="p3d"><span class="mut small">Menunggu data…</span></div><div id="pf-mc"></div></div></div>
    </div>
    <div class="stack" id="pf-side"></div></div>`;
  pfRender();
}
async function pfRender() {
  const c = pfCfg(), tbl = $("#pf-tbl"), side = $("#pf-side");
  if (!tbl) return;
  S.pfc = S.pfc || []; disposeCharts(S.pfc);
  const p3el = $("#pf-3d"), mcel = $("#pf-mc");
  const p3msg = (m) => { p3Purge($("#pf-3dp")); if (p3el) { p3el.classList.add("empty"); p3el.innerHTML = `<div class="callout">${m}</div>`; } if (mcel) mcel.innerHTML = ""; };
  if (!c.items.length) {
    p3msg("Tambahkan minimal 2 saham untuk melihat ruang portofolio 3D.");
    tbl.innerHTML = `<div class="callout">Belum ada saham. Ketik kodenya di atas, atau buka halaman saham lalu klik <b>+ Portofolio</b>.</div>`;
    side.innerHTML = `<div class="panel"><h3>Cara Pakai</h3><div class="pb small">${pfHelp()}</div></div>`; return;
  }
  let ix, P = {};
  try { ix = await pxGet("_ix"); } catch (e) { p3msg("Histori harga belum tersedia."); tbl.innerHTML = `<div class="callout red">Histori harga belum tersedia (${esc(e.message)}). Tunggu update data berikutnya.</div>`; return; }
  await Promise.all(c.items.map((x) => pxGet(x.t).then((j) => { P[x.t] = j.tr || j.c; }).catch(() => { P[x.t] = null; })));
  if (S.view !== "porto") return;
  const D = ix.d.length, win = { 1: 252, 3: 756, 5: 1259 }[c.win] || 756, rf = (c.rf || 0) / 100;
  const ok = c.items.filter((x) => P[x.t]);
  let i0 = Math.max(0, D - 1 - win);
  ok.forEach((x) => { const a = P[x.t], f = a.findIndex((v) => v != null); i0 = Math.max(i0, f); });
  const N = D - i0, short = N < 250;
  const sumW = c.items.reduce((a, x) => a + Math.max(0, +x.w || 0), 0), scale = sumW > 100 ? 100 / sumW : 1;
  const W = Object.fromEntries(ok.map((x) => [x.t, (Math.max(0, +x.w || 0) * scale) / 100]));
  const cash = Math.max(0, 1 - ok.reduce((a, x) => a + W[x.t], 0));
  const ffill = (a) => { let last = null; return a.slice(i0).map((v) => (v != null ? (last = v) : last)); };
  const PXw = Object.fromEntries(ok.map((x) => [x.t, ffill(P[x.t])])), IH = ffill(ix.ihsg), dates = ix.d.slice(i0);
  const R = Object.fromEntries(ok.map((x) => [x.t, PXw[x.t].slice(1).map((v, i) => (PXw[x.t][i] ? v / PXw[x.t][i] - 1 : 0))]));
  const eq = [1]; for (let k = 0; k < N - 1; k++) eq.push(eq[k] * (1 + ok.reduce((a, x) => a + W[x.t] * R[x.t][k], 0)));
  const ihq = IH.map((v) => v / IH[0]);
  const Sp = eqStats(eq, rf), Si = eqStats(ihq, rf), St = Object.fromEntries(ok.map((x) => [x.t, eqStats(PXw[x.t].map((v) => v / PXw[x.t][0]), rf)]));
  const m = Si.r, mm = m.reduce((a, b) => a + b, 0) / m.length;
  const cov = (a, b) => { const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length; return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / (a.length - 1); };
  const beta = cov(Sp.r, m) / cov(m, m), vp = cov(Sp.r, Sp.r);
  const RC = Object.fromEntries(ok.map((x) => [x.t, (W[x.t] * ok.reduce((a, y) => a + W[y.t] * cov(R[x.t], R[y.t]), 0)) / vp]));
  const corr = (a, b) => cov(a, b) / Math.sqrt(cov(a, a) * cov(b, b));
  const pairs = []; ok.forEach((x, i) => ok.slice(i + 1).forEach((y) => pairs.push(corr(R[x.t], R[y.t]))));
  const avgC = pairs.length ? pairs.reduce((a, b) => a + b, 0) / pairs.length : null;
  const effN = 1 / ok.reduce((a, x) => a + (W[x.t] / (1 - cash || 1)) ** 2, 0);
  S.pfVol = Object.fromEntries(ok.map((x) => [x.t, St[x.t].vol]));
  const eqRp = c.equity;
  tbl.innerHTML = `<div class="tw"><table><thead><tr><th>Saham</th><th>Rating</th><th class="r">Porsi %</th><th class="r">Nilai</th><th class="r">Lot</th><th class="r">CAGR</th><th class="r">Volatilitas</th><th class="r">Sharpe</th><th class="r">Max DD</th><th class="r" title="Berapa persen risiko (varians) portofolio datang dari saham ini">Porsi risiko</th><th></th></tr></thead><tbody>
    ${c.items.map((x, i) => { const s = stock(x.t), st = St[x.t], w = (Math.max(0, +x.w || 0) * scale) / 100, lot = s && s.last ? Math.floor((eqRp * w) / (s.last * 100)) : null;
      return `<tr><td class="tk" data-t="${x.t}" style="cursor:pointer">${x.t}</td><td>${s && s.rt ? rtBadge(s.rt) : `<span class="mut">–</span>`}</td><td class="r"><input data-pfwi="${i}" value="${num(+x.w || 0, 1)}" style="width:58px;text-align:right" inputmode="decimal"></td>
        <td class="r">${rupiah(eqRp * w)}</td><td class="r">${lot == null ? "–" : num(lot)}</td>
        ${st ? `<td class="r ${cls(st.cagr)}">${pct(st.cagr)}</td><td class="r">${pct(st.vol, 0).replace("+", "")}</td><td class="r ${ratioCls(st.sharpe, 1, 0)}">${num(st.sharpe, 2)}</td><td class="r down">${pct(st.mdd, 0)}</td>
        <td class="r ${RC[x.t] > 0.4 ? "down b" : ""}">${num(RC[x.t] * 100, 0)}%</td>` : `<td colspan="5" class="mut">histori harga tidak tersedia</td>`}
        <td><button class="btn sm" data-pfdel="${i}" title="Hapus">✕</button></td></tr>`; }).join("")}
    <tr class="mut"><td>Kas</td><td></td><td class="r">${num(cash * 100, 1)}</td><td class="r">${rupiah(eqRp * cash)}</td><td colspan="7" class="small">${sumW > 100.5 ? `<span class="down">Total porsi ${num(sumW, 1)}% &gt; 100% — dihitung ulang proporsional ke 100%.</span>` : "kas dianggap tanpa bunga"}</td></tr>
    </tbody></table></div>
    <div class="note">Periode bersama: ${fmtD(dates[0])} – ${fmtD(dates[dates.length - 1])} (${num(N / 252, 1)} th)${short ? ` · <span class="down">kurang dari 1 tahun — angka tahunan belum bisa dipercaya</span>` : ""}. Lot = modal × porsi ÷ (harga terakhir × 100), dibulatkan ke bawah.</div>`;
  const warn = [];
  ok.forEach((x) => { if (RC[x.t] > 0.4 && ok.length > 1) warn.push(`<b>${x.t}</b> menyumbang ${num(RC[x.t] * 100, 0)}% risiko portofolio padahal porsinya ${num(W[x.t] * 100, 0)}%.`); });
  ok.forEach((x) => { if (W[x.t] > 0.3) warn.push(`Porsi <b>${x.t}</b> ${num(W[x.t] * 100, 0)}% — satu saham di atas 30% membuat portofolio sangat bergantung pada nasib saham itu.`); });
  if (avgC != null && avgC > 0.5) warn.push(`Rata-rata korelasi antarsaham ${num(avgC, 2)} — saham-sahamnya cenderung naik-turun bersamaan, diversifikasinya lemah.`);
  if (Sp.mdd < -0.3) warn.push(`Max drawdown ${pct(Sp.mdd, 0)}: dengan modal ${rupiah(eqRp)}, nilai portofolio pernah turun ±${rupiah(-Sp.mdd * eqRp)} dari puncaknya.`);
  const T = (l, v, cl = "", sub = "") => `<div class="tile"><div class="l">${l}</div><div class="v ${cl}">${v}</div>${sub ? `<div class="small mut">${sub}</div>` : ""}</div>`;
  side.innerHTML = `<div class="panel"><h3>Risiko & Imbal Hasil <span class="fn">${c.win} th · vs IHSG</span></h3><div class="pb">
      <div class="tiles" style="grid-template-columns:repeat(2,1fr)">
        ${T("CAGR", pct(Sp.cagr), cls(Sp.cagr), `IHSG ${pct(Si.cagr)}`)}${T("Volatilitas / th", pct(Sp.vol, 0).replace("+", ""), "", `IHSG ${pct(Si.vol, 0).replace("+", "")}`)}
        ${T("Sharpe ratio", num(Sp.sharpe, 2), ratioCls(Sp.sharpe, 1, 0), `IHSG ${num(Si.sharpe, 2)}`)}${T("Calmar ratio", num(Sp.calmar, 2), ratioCls(Sp.calmar, 0.5, 0.2), `IHSG ${num(Si.calmar, 2)}`)}
        ${T("Max drawdown", pct(Sp.mdd, 0), "down", `IHSG ${pct(Si.mdd, 0)}`)}${T("Sortino ratio", num(Sp.sortino, 2), ratioCls(Sp.sortino, 1.2, 0), `IHSG ${num(Si.sortino, 2)}`)}
        ${T("VaR 95% · 1 hari", rupiah(Sp.var95 * eqRp), "down", `${pct(-Sp.var95, 1)} — 1 dari 20 hari rugi lebih dari ini`)}${T("Beta vs IHSG", num(beta, 2), "", beta > 1.2 ? "lebih liar dari pasar" : beta < 0.8 ? "lebih tenang dari pasar" : "mirip pasar")}
        ${(() => { const rr = ok.filter((x) => stock(x.t) && stock(x.t).rt), ww = rr.reduce((a, x) => a + W[x.t], 0); if (!rr.length || !ww) return ""; const sc = rr.reduce((a, x) => a + W[x.t] * stock(x.t).rt.s, 0) / ww, g = rtGrade(sc);
          return T("Rating kualitas rata-rata", `<span style="color:${RT_COL[g]}">${g}</span>`, "", `skor ${num(sc)} · tertimbang porsi · ${rr.length}/${ok.length} saham punya rating`); })()}
      </div>
      ${warn.length ? warn.map((w) => `<div class="callout red" style="margin-top:6px">${w}</div>`).join("") : `<div class="callout" style="margin-top:8px">Tidak ada konsentrasi risiko yang mencolok.</div>`}</div></div>
    <div class="panel"><h3>Diversifikasi</h3><div class="pb">
      <dl class="kv small"><dt>Jumlah saham efektif</dt><dd>${num(effN, 1)} dari ${ok.length}</dd><dt>Rata-rata korelasi antarsaham</dt><dd>${avgC == null ? "–" : num(avgC, 2)}</dd></dl>
      ${ok.length > 1 && ok.length <= 10 ? `<div class="tw" style="margin-top:6px"><table class="small"><thead><tr><th></th>${ok.map((x) => `<th class="r">${x.t}</th>`).join("")}</tr></thead><tbody>
        ${ok.map((x) => `<tr><td class="tk">${x.t}</td>${ok.map((y) => { const v = x.t === y.t ? 1 : corr(R[x.t], R[y.t]); return `<td class="r" style="background:rgba(${v > 0 ? "207,125,14" : "46,143,208"},${Math.min(0.75, Math.abs(v) * 0.75)})">${num(v, 2)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>` : ""}
      <div class="note">Jumlah saham efektif = 1 ÷ Σ porsi². Korelasi dari return harian: makin rendah, makin baik saling menutupi saat ada yang turun.</div></div></div>
    <div class="panel"><h3>Cara Baca</h3><div class="pb small">${pfHelp()}</div></div>`;
  const c1 = mkChart($("#pf-c1"), S.pfc), c2 = mkChart($("#pf-c2"), S.pfc);
  c1.addLineSeries({ color: COL.s1, lineWidth: 2, priceLineVisible: false }).setData(ser(dates, eq.map((v) => v * 100)));
  c1.addLineSeries({ color: "#888", lineWidth: 1, priceLineVisible: false }).setData(ser(dates, ihq.map((v) => v * 100)));
  c1.timeScale().fitContent();
  const lg = $("#pf-lg"); if (lg) lg.innerHTML = `<i style="background:${COL.s1}"></i>Portofolio ${num(eq[eq.length - 1] * 100, 0)} <i style="background:#888"></i>IHSG ${num(ihq[ihq.length - 1] * 100, 0)}`;
  c2.addBaselineSeries({ baseValue: { type: "price", price: 0 }, bottomLineColor: COL.down, bottomFillColor1: "rgba(240,71,79,0)", bottomFillColor2: "rgba(240,71,79,.3)", topLineColor: COL.down,
    lineWidth: 1, priceLineVisible: false, priceFormat: { type: "percent" } }).setData(ser(dates, Sp.dd.map((v) => v * 100)));
  c2.timeScale().fitContent();
  if (ok.length < 2) { p3msg("Tambahkan minimal 2 saham (dengan histori harga) untuk melihat ruang portofolio 3D."); return; }
  if (short) { p3msg("Periode bersama kurang dari 1 tahun — simulasi 3D baru ditampilkan kalau histori harga semua saham minimal 1 tahun."); return; }
  if (p3el) p3el.classList.remove("empty");
  pfMC3d(c, ok, R, W, cash, rf);
}
/* Monte Carlo: ribuan portofolio dengan porsi acak (selalu 100% saham), dihitung dengan data harian yang sama seperti portofolio kamu */
function pfMCsim(ok, R, rf) {
  const k = ok.length, T = R[ok[0].t].length, RM = ok.map((x) => Float64Array.from(R[x.t]));
  const M = Math.max(600, Math.min(2500, Math.round(3.5e7 / (T * k))));
  let seed = 20261208; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sim = (w) => { let eq = 1, pk = 1, mdd = 0, s1 = 0, s2 = 0;
    for (let d = 0; d < T; d++) { let r = 0; for (let j = 0; j < k; j++) r += w[j] * RM[j][d]; s1 += r; s2 += r * r; eq *= 1 + r; if (eq > pk) pk = eq; else if (eq / pk - 1 < mdd) mdd = eq / pk - 1; }
    const mu = s1 / T, vol = Math.sqrt(Math.max(0, (s2 - T * mu * mu) / (T - 1))) * Math.sqrt(252), cagr = eq > 0 ? Math.pow(eq, 252 / T) - 1 : -1;
    return { w, cagr, vol, mdd, sharpe: vol > 0 ? (mu * 252 - rf) / vol : -9, calmar: mdd < 0 ? cagr / -mdd : 0 }; };
  const one = ok.map((_, j) => sim(ok.map((__, i) => (i === j ? 1 : 0))));
  const eqw = sim(ok.map(() => 1 / k)), cloud = [];
  for (let i = 0; i < M; i++) {     // setengah Dirichlet(1) (tersebar rata), setengah lebih "ekstrem" supaya pinggiran ruang ikut terisi
    const pw = i % 2 ? 1 : 2.5, g = ok.map(() => Math.pow(-Math.log(1 - rnd()), pw)), sm = g.reduce((a, b) => a + b, 0);
    cloud.push(sim(g.map((v) => v / sm)));
  }
  const all = cloud.concat(one, [eqw]), best = (f) => all.reduce((a, b) => (f(b) > f(a) ? b : a));
  return { cloud, one, eqw, M, T, sim, sh: best((p) => p.sharpe), cal: best((p) => p.calmar), mv: best((p) => -p.vol) };
}
function pfMC3d(c, ok, R, W, cash, rf) {
  const el = $("#pf-3d"), box = $("#pf-mc"); if (!el) return;
  const key = ok.map((x) => x.t).join() + "|" + R[ok[0].t].length + "|" + rf + "|" + S.d.meta.generated_at;
  if (!S.pfMCc || S.pfMCc.key !== key) S.pfMCc = { key, Z: pfMCsim(ok, R, rf) };
  const Z = { ...S.pfMCc.Z }; Z.cur = Z.sim(ok.map((x) => W[x.t]));
  const tk = ok.map((x) => x.t), top = (w) => w.map((v, i) => [tk[i], v]).filter((a) => a[1] >= 0.005).sort((a, b) => b[1] - a[1]);
  const wtxt = (w, n = 4) => { const t = top(w); return t.slice(0, n).map(([a, v]) => `${a} ${num(v * 100, 0)}%`).join(" · ") + (t.length > n ? ` · +${t.length - n} lain` : ""); };
  const P = (p) => [p.vol * 100, p.cagr * 100, p.mdd * 100], xyz = (arr) => ({ x: arr.map((p) => P(p)[0]), y: arr.map((p) => P(p)[1]), z: arr.map((p) => P(p)[2]) });
  const cd = (p) => [num(p.cagr * 100, 1), num(p.vol * 100, 1), num(p.mdd * 100, 1), num(p.sharpe, 2), num(p.calmar, 2), wtxt(p.w)];
  const HT = "CAGR %{customdata[0]}% · Volatilitas %{customdata[1]}%<br>Max DD %{customdata[2]}% · Sharpe %{customdata[3]} · Calmar %{customdata[4]}<br>%{customdata[5]}";
  const shs = Z.cloud.map((p) => p.sharpe), lo = p3q(shs, 0.02), hi = p3q(shs, 0.98);
  const pin = (p, name, col, sym = "diamond", sz = 9) => ({ type: "scatter3d", mode: "markers", name, ...xyz([p]), customdata: [cd(p)],
    marker: { color: col, size: sz, symbol: sym, line: { color: "#000", width: 1 } }, hovertemplate: `<b>${name}</b><br>${HT}<extra></extra>` });
  const traces = [
    { type: "scatter3d", mode: "markers", name: `${num(Z.M)} kombinasi acak`, ...xyz(Z.cloud), customdata: Z.cloud.map(cd),
      marker: { size: 2.6, color: shs, cmin: lo, cmax: hi, colorscale: [[0, "#1a2a40"], [0.5, "#2f6fa6"], [1, "#b5e0ff"]], opacity: 0.8,
        colorbar: { title: { text: "Sharpe", side: "right", font: { size: 10 } }, thickness: 10, len: 0.55, x: 1, y: 0.45, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 } },
      hovertemplate: `${HT}<extra></extra>` },
    { type: "scatter3d", mode: "markers+text", name: "100% satu saham", ...xyz(Z.one), text: tk, textposition: "top center", textfont: { size: 10, color: "#BDBDBD" }, customdata: Z.one.map(cd),
      marker: { size: 4, color: "#8c8c8c", symbol: "square" }, hovertemplate: `<b>100% %{text}</b><br>${HT}<extra></extra>` },
    pin(Z.mv, "Volatilitas terendah", COL.s2), pin(Z.cal, "Calmar tertinggi", COL.s1), pin(Z.sh, "Sharpe tertinggi", "#F2F2F2"),
    pin(Z.cur, "Portofolio kamu", COL.brand, "diamond", 11),
  ];
  // batas efisien: urut volatilitas naik, simpan titik yang CAGR-nya mengalahkan semua titik lebih tenang
  const fr = []; let mx = -Infinity;
  Z.cloud.concat(Z.one, [Z.eqw]).slice().sort((a, b) => a.vol - b.vol).forEach((p) => { if (p.cagr > mx + 1e-4) { mx = p.cagr; fr.push(p); } });
  if (fr.length >= 3) traces.splice(2, 0, { type: "scatter3d", mode: "lines", name: "Batas efisien", ...xyz(fr), customdata: fr.map(cd),
    line: { color: "#F2F2F2", width: 5 }, hovertemplate: `<b>Batas efisien</b><br>${HT}<extra></extra>` });
  p3Lazy(el, () => p3Plot(el, traces, p3Layout(["Volatilitas / th (%)", "CAGR (%)", "Max drawdown (%)"]), "pf"));
  S.pfMC = { tk, sh: Z.sh.w, cal: Z.cal.w, mv: Z.mv.w, eq: Z.eqw.w };
  const row = (lab, p, key, col) => `<tr><td><b style="color:${col}">◆</b> ${lab}</td><td class="r ${cls(p.cagr)}">${pct(p.cagr)}</td><td class="r">${pct(p.vol, 0).replace("+", "")}</td><td class="r down">${pct(p.mdd, 0)}</td>
    <td class="r ${ratioCls(p.sharpe, 1, 0)}">${num(p.sharpe, 2)}</td><td class="r ${ratioCls(p.calmar, 0.5, 0.2)}">${num(p.calmar, 2)}</td><td class="small">${wtxt(p.w, 6)}${key === "cur" && cash > 0.005 ? ` · kas ${num(cash * 100, 0)}%` : ""}</td>
    <td>${key !== "cur" ? `<button class="btn sm" data-pfmc="${key}" title="Ganti porsi portofolio dengan bobot ini">Pakai</button>` : ""}</td></tr>`;
  box.innerHTML = `<div class="tw" style="margin-top:8px"><table class="small"><thead><tr><th>Titik</th><th class="r">CAGR</th><th class="r">Vol</th><th class="r">Max DD</th><th class="r">Sharpe</th><th class="r">Calmar</th><th>Porsi</th><th></th></tr></thead><tbody>
    ${row("Portofolio kamu", Z.cur, "cur", COL.brand)}${row("Sharpe tertinggi", Z.sh, "sh", "#F2F2F2")}${row("Calmar tertinggi", Z.cal, "cal", COL.s1)}${row("Volatilitas terendah", Z.mv, "mv", COL.s2)}${row("Bobot sama", Z.eqw, "eq", "#8c8c8c")}</tbody></table></div>
    <div class="note">Tiap titik biru = satu kombinasi porsi acak dari ${ok.length} saham ini (selalu 100% saham, tanpa kas), dihitung ulang dengan return harian ${num(Z.T / 252, 1)} tahun yang sama — makin terang makin tinggi Sharpe-nya. Kotak abu = 100% di satu saham. Garis putih = <b>batas efisien</b>: untuk tiap tingkat volatilitas, kombinasi dengan CAGR tertinggi (titik di bawah garis itu punya pilihan lain yang lebih baik dengan risiko sama). Yang dicari: titik di <b>atas</b> (CAGR tinggi), <b>kiri</b> (volatilitas rendah) dan <b>dangkal</b> (drawdown kecil).
    <span class="down">Titik "terbaik" dipilih dari data masa lalu, jadi hampir pasti terlihat lebih bagus daripada hasilnya nanti</span> — pakai untuk melihat trade-off risiko, bukan resep porsi. ${num(Z.M + ok.length + 1)} simulasi.</div>`;
}
/* DCF: permukaan harga wajar 3D (WACC × pertumbuhan 5 tahun) + bidang harga sekarang */
function dcf3d(s, f) {
  const el = $("#dcf3d"); if (!el) return;
  const a = valAssump(s, f), V = valuation(s, f, a), D = V.dcfD, px = s.last; if (!D) { el.remove(); return; }
  const ws = [], gs = [];
  for (let i = -8; i <= 8; i++) { const w = a.w + i * 0.0025 * 2; if (w - a.tg >= 0.02) ws.push(w); }
  for (let i = -6; i <= 6; i++) { const g = a.g + i * 0.01; if (g >= -0.1) gs.push(g); }
  const raw = gs.map((g) => ws.map((w) => { const r = V.dcf(w, g, a.tg); return r && r.v > 0 ? r.v : 0; }));
  const flat = raw.flat().filter((v) => v > 0), cap = Math.max(px * 3, (D.v > 0 ? D.v : px) * 1.6, p3q(flat, 0.9) || px);
  const Zs = raw.map((r) => r.map((v) => Math.min(v, cap))), rel = raw.map((r) => r.map((v) => (v > 0 ? v / px - 1 : -1)));
  const ext = Math.min(1, Math.max(0.15, ...rel.flat().map(Math.abs)));
  const X = ws.map((w) => w * 100), Y = gs.map((g) => g * 100);
  const traces = [
    { type: "surface", name: "Harga wajar DCF", x: X, y: Y, z: Zs, surfacecolor: rel, cmin: -ext, cmax: ext, cmid: 0,
      colorscale: [[0, COL.down], [0.5, "#9a9a9a"], [1, COL.up]], showscale: true,
      colorbar: { title: { text: "vs harga", side: "right", font: { size: 10 } }, tickformat: "+.0%", thickness: 10, len: 0.6, x: 0.94, tickfont: { size: 9, color: "#8c8c8c" }, outlinewidth: 0 },
      contours: { z: { show: true, start: px, end: px + 1, size: Math.max(2, px), color: "#F2F2F2", width: 4 } },
      customdata: raw.map((r) => r.map((v) => (v > 0 ? num(v) : "negatif") + " · " + (v > 0 ? pct(v / px - 1, 0) : "–"))),
      hovertemplate: "WACC %{x:.1f}% · tumbuh %{y:.0f}%<br>Harga wajar %{customdata}<extra></extra>", lighting: { ambient: 0.85, diffuse: 0.5, specular: 0.1 } },
    { type: "surface", name: "Harga sekarang", x: X, y: Y, z: gs.map(() => ws.map(() => px)), showscale: false, opacity: 0.16, colorscale: [[0, "#F2F2F2"], [1, "#F2F2F2"]], hoverinfo: "skip" },
    { type: "scatter3d", mode: "markers", name: "Asumsi kamu", x: [a.w * 100], y: [a.g * 100], z: [Math.min(Math.max(D.v, 0), cap)],
      marker: { size: 7, color: COL.brand, symbol: "diamond", line: { color: "#000", width: 1 } }, hovertemplate: `Asumsi kamu<br>WACC ${num(a.w * 100, 1)}% · tumbuh ${num(a.g * 100, 1)}%<br>Harga wajar ${D.v > 0 ? num(D.v) : "negatif"}<extra></extra>` },
  ];
  const L = p3Layout(["WACC (%)", "Pertumbuhan 5 th (%)", "Harga wajar (Rp)", {}, {}, { range: [0, cap * 1.03] }], { showlegend: false });
  L.scene.camera = { eye: { x: 1.5, y: -1.45, z: 0.8 }, center: { x: 0, y: 0, z: -0.12 } };
  p3Lazy(el, () => p3Plot(el, traces, L, "dcf"));
}
function pfHelp() {
  return `<dl class="kv"><dt>Sharpe ratio</dt><dd>imbal hasil di atas bunga bebas risiko per satuan volatilitas. &gt; 1 bagus, 0,5–1 cukup, &lt; 0 kalah dari deposito.</dd>
    <dt>Calmar ratio</dt><dd>CAGR ÷ |max drawdown|. Berapa tahun imbal hasil untuk menebus kejatuhan terdalam. &gt; 0,5 cukup, &gt; 1 bagus.</dd>
    <dt>Sortino ratio</dt><dd>seperti Sharpe, tapi hanya menghitung gejolak saat turun.</dd>
    <dt>Max drawdown</dt><dd>penurunan terdalam dari puncak ke dasar dalam periode ini.</dd>
    <dt>Porsi risiko</dt><dd>bagian risiko portofolio dari tiap saham. Kalau satu saham porsi risikonya jauh di atas porsi modalnya, saham itu yang paling menentukan naik-turun portofolio.</dd></dl>
    <div class="note">Hitungan memakai harga penutupan harian ±5 tahun terakhir (Yahoo Finance) <b>ditambah dividen tunai yang diinvestasikan ulang</b> (total return; IHSG pembanding tanpa dividen), bobot dijaga tetap setiap hari, tanpa biaya transaksi. Hasil masa lalu tidak menjamin hasil ke depan.</div>`;
}
document.addEventListener("click", (e) => {
  if (S.view !== "porto") return;
  const mc = e.target.closest("[data-pfmc]");
  if (mc && S.pfMC && S.pfMC[mc.dataset.pfmc]) {
    const c = pfCfg(), w = S.pfMC[mc.dataset.pfmc], tk = S.pfMC.tk;
    const other = c.items.filter((x) => !tk.includes(x.t)).reduce((a, x) => a + Math.max(0, +x.w || 0), 0), room = Math.max(0, 100 - other);
    c.items = c.items.map((x) => { const i = tk.indexOf(x.t); return i < 0 ? x : { t: x.t, w: Math.round(w[i] * room * 10) / 10 }; });
    pfSet(c); toast("Porsi diganti: " + mc.closest("tr").cells[0].textContent.replace("◆", "").trim()); pfRender(); return;
  }
  if (e.target.closest("#pf-addbtn")) { const t = ($("#pf-add").value || "").trim().toUpperCase(); if (!stock(t)) { toast("Ticker tidak ditemukan: " + t); return; } pfAdd(t); $("#pf-add").value = ""; pfRender(); return; }
  const w = e.target.closest("[data-pfwin]"); if (w) { const c = pfCfg(); c.win = +w.dataset.pfwin; pfSet(c); renderView(true); return; }
  const d = e.target.closest("[data-pfdel]"); if (d) { const c = pfCfg(); c.items.splice(+d.dataset.pfdel, 1); pfSet(c); pfRender(); return; }
  const b = e.target.closest("[data-pfw]"); if (b) { const c = pfCfg(), k = b.dataset.pfw;
    if (k === "clr") c.items = [];
    else if (k === "eq") c.items = c.items.map((x) => ({ t: x.t, w: Math.round((1000 / c.items.length)) / 10 }));
    else { const iv = c.items.map((x) => (S.pfVol && S.pfVol[x.t] > 0 ? 1 / S.pfVol[x.t] : 0)), tot = iv.reduce((a, v) => a + v, 0) || 1; c.items = c.items.map((x, i) => ({ t: x.t, w: Math.round((iv[i] / tot) * 1000) / 10 })); }
    pfSet(c); pfRender(); }
});
document.addEventListener("change", (e) => {
  if (S.view !== "porto") return;
  const id = e.target.id, c = pfCfg(), raw = String(e.target.value).trim(), val = parseFloat(raw.replace(",", "."));
  if (id === "pf-eq") { const eq = parseFloat(raw.replace(/[.,\s]/g, "")); if (eq > 0) { c.equity = eq; pfSet(c); } pfRender(); return; }
  if (id === "pf-rf") { if (val >= 0 && val < 30) { c.rf = val; pfSet(c); } pfRender(); return; }
  if (e.target.dataset && e.target.dataset.pfwi != null) { const i = +e.target.dataset.pfwi; if (c.items[i] && val >= 0) { c.items[i].w = val; pfSet(c); } pfRender(); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "pf-add") $("#pf-addbtn").click(); });
const ICC = (o) => (!o || o.ic == null ? "<td class=r>–</td>" : `<td class="r ${o.pass ? (o.ic > 0 ? "up" : "down") : "mut"}">${num(o.ic, 3)}</td>`);
const PASS = (o) => (o && o.pass ? `<span class="qmv ${o.ic > 0 ? "pos" : "neg"}" style="display:inline-block;padding:0 6px">lolos ${o.ic > 0 ? "+" : "−"}</span>` : `<span class="mut small">tidak</span>`);
function sentHistPanels(s) {
  const S2 = S.d.market.sent2, h = s.series && s.series.snt; if (!S2 || !h) return "";
  const EV = S2.labels.ev || {}, all = S2.ev_all || {}, ev = h.ev || {};
  const cell = (o, k) => { const v = o && o[k]; return v == null ? `<td class="r mut">–</td>` : `<td class="r ${v > 0.005 ? "up" : v < -0.005 ? "down" : ""}">${pct(v, 1)}</td>`; };
  const rows = Object.keys(EV).map((k) => { const o = ev[k], a = all[k] || {};
    return `<tr><td>${esc(EV[k])}</td><td class="r">${o ? num(o.ep) : 0}${o && o.ep < 5 ? ' <span class="amb small">sedikit</span>' : ""}</td><td class="r mut">${o ? num(o.n) : 0}</td>${cell(o, "x20")}<td class="r mut">${o && o.p20 != null ? Math.round(o.p20 * 100) + "%" : "–"}</td>${cell(o, "x60")}<td class="r mut">${o && o.p60 != null ? Math.round(o.p60 * 100) + "%" : "–"}</td>${cell(a, "x60")}</tr>`; }).join("");
  return `<div class="panel"><h3>Riwayat Sentimen ${s.ticker} <span class="fn">${(s.series.c || []).length} hari bursa · persentil lintas saham (walk-forward) · garis putih = harga</span></h3><div class="pb"><div id="qm-snt" style="height:240px"></div>
    <div class="small mut" style="margin-top:4px">Celah = hari ketika ${s.ticker} tidak termasuk saham likuid.</div></div></div>
  <div class="panel"><h3>Kejadian Historis ${s.ticker} <span class="fn">sejak ${esc(S2.ev_start)} · return dikurangi rata-rata saham likuid di hari yang sama</span></h3><div class="pb">
    <div class="tw"><table><thead><tr><th>Kondisi</th><th class="r">Episode</th><th class="r">Hari</th><th class="r">Excess 20H</th><th class="r">&gt;0</th><th class="r">Excess 60H</th><th class="r">&gt;0</th><th class="r">Semua saham 60H</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="small mut" style="margin-top:6px">Excess = return saham ini dikurangi rata-rata saham likuid pada periode yang sama (hijau = lebih baik dari pasar). Episode = berapa kali kondisi itu dimulai; hari berurutan dalam satu episode saling tumpang tindih, jadi episode &lt; 5 (amber) terlalu sedikit untuk disimpulkan. Kolom terakhir = semua saham dalam kondisi yang sama, sebagai pembanding.</div>
  </div></div>`;
}
function qmSent(s) {
  const S2 = S.d.market.sent2, sx = s.sx;
  if (!S2) return `<div class="callout">Data sentimen v2 belum tersedia.</div>`;
  if (!sx) return `<div class="callout">${s.ticker} tidak termasuk saham likuid hari ini, jadi skor sentimen per saham tidak dihitung.</div>`;
  const L = S2.labels.stk, M = S2.stock_metrics, w = (S2.stock_w || {}).pca || {};
  const zb = (z) => { const v = Math.max(-2.5, Math.min(2.5, z || 0)); return `<div class="zb"><i></i><span style="${v >= 0 ? `left:50%;width:${(v / 2.5) * 50}%` : `left:${50 + (v / 2.5) * 50}%;width:${(-v / 2.5) * 50}%`};background:${v >= 0 ? "#ffa028" : "#4aa3e8"}"></span></div>`; };
  const ns = s.sent || {};
  return `${rambuStk(s)}<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Sentimen ${s.ticker} <span class="fn">dibanding saham likuid lain hari ini · panas = oranye, dingin = biru</span></h3><div class="pb">
      <div class="tiles">${tl("Skor sentimen (PCA)", `${num(sx.sc, 0)}/100`, sx.sc >= 80 ? "sangat panas" : sx.sc >= 60 ? "panas" : sx.sc <= 20 ? "sangat dingin" : sx.sc <= 40 ? "dingin" : "sedang")}${tl("Skor lotre", `${num(sx.lot, 0)}/100`, (sx.lot || 0) >= 80 ? "seperti saham lotre" : "MAX · IVOL · skew · lonjakan")}${tl("Ridge (walk-forward)", `${num(sx.rdg, 0)}/100`, "peringkat prediksi return 20H")}${tl("Rata-rata sederhana", `${num(sx.ew, 0)}/100`, sx.q1 ? "kuintil terdingin" : "")}${tl("Lonjakan ekstrem 20H", num(sx.ext, 0), `persentil ${num(sx.extp, 0)}`, (sx.extp || 0) >= 90 ? "down" : "")}${tl("Sentimen berita", ns.n ? num(ns.score, 0) : "–", ns.n ? `${ns.n} berita` : "tidak ada berita")}</div>
      <div class="tw" style="margin-top:8px"><table><thead><tr><th>Proxy</th><th style="width:38%">Posisi vs saham lain (z)</th><th class="r">z</th><th class="r">Bobot PCA</th><th class="r">IC 60H</th><th class="r">Uji</th></tr></thead><tbody>
        ${Object.keys(sx.z).map((k) => `<tr><td>${esc(L[k] || k)}</td><td>${zb(sx.z[k])}</td><td class="r">${num(sx.z[k], 2)}</td><td class="r mut">${num(w[k], 2)}</td>${ICC((M[k] || {})["60"])}<td class="r">${PASS((M[k] || {})["60"])}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="small mut" style="margin-top:6px">z = posisi saham ini dibanding semua saham likuid hari ini (0 = tengah). Skor PCA = gabungan proxy dengan bobot komponen utama (menggambarkan "panas/dingin", bukan prediksi). IC 60H = korelasi peringkat proxy dengan return 60 hari ke depan, rata-rata harian sejak ${esc(S2.stock_start)}; "lolos" = arah sama di dua paruh dan |t| ≥ 1,96.</div>
    </div></div>
    ${sentHistPanels(s)}
  </div><div class="stack">
    <div class="panel"><h3>Uji Skor Sentimen Saham <span class="fn">IC lintas saham harian · t Fama-MacBeth (Newey-West)</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Skor</th><th class="r">IC 5H</th><th class="r">IC 20H</th><th class="r">IC 60H</th><th class="r">t 60H</th><th class="r">Q5−Q1 20H</th><th class="r">Lolos</th></tr></thead><tbody>
        ${[["pca", "PCA"], ["pls", "PLS"], ["ridge", "Ridge"], ["lot", "Lotre"], ["ew", "Rata-rata"]].map(([k, l]) => { const m = M[k] || {}, u = m["60"] || {}; return `<tr><td class="b">${l}</td>${ICC(m["5"])}${ICC(m["20"])}${ICC(m["60"])}<td class="r">${num(u.t, 1)}</td><td class="r">${pct((m["20"] || {}).spread, 2)}</td><td class="r">${u.pass ? `<b class="${u.ic > 0 ? "up" : "down"}">✓</b>` : `<span class="mut">✗</span>`}</td></tr>`; }).join("")}
      </tbody></table></div>
      <div class="small mut" style="margin-top:6px">${(() => { const q = (M.ew || {})["20"] || {}, a = [];
        const ps = Object.keys(L).filter((k) => ((M[k] || {})["60"] || {}).pass).map((k) => `<b>${esc(L[k])}</b> (${M[k]["60"].ic > 0 ? "searah: makin tinggi, return 60H makin baik" : "kontrarian: makin tinggi, return 60H makin buruk"})`);
        a.push(ps.length ? `Proxy yang lolos uji 60 hari: ${ps.join("; ")}.` : "Belum ada proxy yang lolos uji 60 hari.");
        if ((q.t_spread || 0) >= 1.96 && q.q) a.push(`Kuintil terdingin tertinggal: return 20 hari Q1 ${pct(q.q[0], 2)} vs Q5 ${pct(q.q[4], 2)}.`);
        const sc = ["pca", "pls", "ridge", "lot", "ew"].filter((k) => ((M[k] || {})["60"] || {}).pass);
        a.push(sc.length ? `Skor yang lolos: ${sc.join(", ").toUpperCase()}.` : "Skor gabungan belum terbukti memprediksi return — dipakai sebagai gambaran, bukan sinyal.");
        return a.join(" "); })()}</div>
    </div></div>
  </div></div>`;
}
function rambu(title, sub, goods, bads, foot) {
  const it = (x, g) => { const on = x.on && x.ok !== false; return `<div class="rit ${x.ok === false ? "off" : ""}"><span class="rdot ${on ? (g ? "up" : "down") : "mut"}">${on ? "●" : "○"}</span><div><div>${x.t}${on ? ` <b class="${g ? "up" : "down"}">AKTIF</b>` : ""}${x.ok === false ? ` <span class="mut small">(belum lolos uji — abaikan)</span>` : ""}</div>${x.ev ? `<div class="small mut">${x.ev}</div>` : ""}</div></div>`; };
  const ng = goods.filter((x) => x.on && x.ok !== false).length, nb = bads.filter((x) => x.on && x.ok !== false).length;
  const v = ng > nb ? `<b class="up">condong GOOD WAY</b>` : nb > ng ? `<b class="down">condong BAD WAY</b>` : `<b>seimbang / netral</b>`;
  return `<div class="panel"><h3>${title} <span class="fn">${sub}</span></h3><div class="pb">
    <div class="callout" style="margin-bottom:8px">Sekarang: <b class="up">${ng} tanda bagus</b> · <b class="down">${nb} tanda buruk</b> aktif → ${v}</div>
    <div class="rmb"><div><div class="rh up">▲ GOOD WAY</div>${goods.map((x) => it(x, 1)).join("")}</div><div><div class="rh down">▼ BAD WAY</div>${bads.map((x) => it(x, 0)).join("")}</div></div>
    <div class="small mut" style="margin-top:8px">● = kondisi itu terjadi sekarang. ${foot}</div></div></div>`;
}
function rambuStk(s) {
  const S2 = S.d.market.sent2, sx = s.sx; if (!S2 || !sx) return "";
  const M = S2.stock_metrics || {}, all = S2.ev_all || {}, own = ((s.series || {}).snt || {}).ev || {};
  const m60 = (k) => (M[k] || {})["60"] || {}, neg = (k) => !!(m60(k).pass && m60(k).ic < 0), posi = (k) => !!(m60(k).pass && m60(k).ic > 0);
  const ev = (k) => { const a = all[k], o = own[k]; const t = [];
    if (a && a.x60 != null) t.push(`semua saham: return 60H ${pct(a.x60, 1)} vs pasar`);
    if (o && o.x60 != null && o.ep >= 5) t.push(`${s.ticker} sendiri: ${pct(o.x60, 1)} (${num(o.ep)} episode)`);
    return t.join(" · "); };
  const ic = (k) => (m60(k).ic != null ? `IC 60H ${num(m60(k).ic, 3)}` : "");
  const z = sx.z || {}, zi = z.ivol, spike = (sx.extp || 0) >= 90 && (sx.ext || 0) >= 2;
  const goods = [
    { t: `Ridge ≥ 80 — sekarang <b>${num(sx.rdg, 0)}</b>`, on: (sx.rdg || 0) >= 80, ok: posi("ridge"), ev: [ev("rdg_hi"), `Q5−Q1 20H ${pct(((M.ridge || {})["20"] || {}).spread, 2)}`].filter(Boolean).join(" · ") },
    { t: `Skor lotre rendah (≤ 20) — sekarang <b>${num(sx.lot, 0)}</b>`, on: (sx.lot || 100) <= 20, ok: neg("lot"), ev: `${ic("lot")} — makin "lotre", makin tertinggal; kebalikannya lebih baik` },
    { t: `Volatilitas khas (IVOL) rendah — z <b>${num(zi, 2)}</b>`, on: zi != null && zi <= -0.84, ok: neg("ivol"), ev: `${ic("ivol")} · 20% saham paling tenang (z ≤ −0,84) historis lebih baik` },
  ];
  const bads = [
    { t: `⚡ Sering melonjak ekstrem — ${num(sx.ext, 0)} hari/20H, persentil ${num(sx.extp, 0)}`, on: spike, ok: neg("ext20"), ev: ev("spike") },
    { t: `Skor lotre tinggi (≥ 80)`, on: (sx.lot || 0) >= 80, ok: neg("lot"), ev: ev("lot") },
    { t: `IVOL tinggi (z ≥ 0,84)`, on: zi != null && zi >= 0.84, ok: neg("ivol"), ev: ic("ivol") },
    { t: `Ridge ≤ 20`, on: sx.rdg != null && sx.rdg <= 20, ok: posi("ridge"), ev: ev("rdg_lo") },
    { t: `Skor sentimen panas (PCA ≥ 80) — sekarang ${num(sx.sc, 0)}`, on: (sx.sc || 0) >= 80, ok: neg("pca"), ev: ev("hot") },
    { t: `Kuintil terdingin (paling ditinggalkan)`, on: !!sx.q1, ok: !!(((M.ew || {})["20"] || {}).t_spread >= 1.96), ev: ev("cold") },
  ];
  return rambu(`Rambu Sentimen ${s.ticker} · Good way vs Bad way`, "hanya tanda yang lolos uji lintas saham · status hari ini", goods, bads,
    "Backtest 10 tahun (v0.23): dipakai sebagai <b>filter beli</b>, tanda-tanda ini tidak memperbaiki hasil. Pakai untuk <b>memilih di antara kandidat BUY</b> (dahulukan yang tanda buruknya paling sedikit) dan untuk waspada — bukan sinyal beli/jual sendiri.");
}
// ---- Sentimen tiap sektor BEI (engine/sectsent.py) ----
const WZC = { "Takut ekstrem": "#f0474f", Takut: "#e0803a", Netral: "#9a9a9a", Serakah: "#7fc97f", "Serakah ekstrem": "#2ebd6b" };
/* ================= F4 MAKRO · suku bunga, inflasi, rupiah & tekanan politik ================= */
const MK = { data: undefined };
async function makroLoad() {
  if (MK.data !== undefined && MK.at === S.d.meta.generated_at) return MK.data;
  try { const r = await fetch(`data/makro.json?v=${encodeURIComponent(S.d.meta.generated_at)}`); if (!r.ok) throw 0; let j = await r.json(); if (j.enc) j = await decryptEnv(j, S.key); MK.data = j; }
  catch { MK.data = null; }
  MK.at = S.d.meta.generated_at;
  return MK.data;
}
const ym1 = (ym) => (ym.length === 7 ? ym + "-01" : ym);
const LBL = { TURUN: ["amb", "▼"], NAIK: ["amb", "▲"], TETAP: ["amb", "▬"] };
function vMakro(root) {
  root.innerHTML = `<span class="mut">Memuat data makro…</span>`;
  makroLoad().then((M) => { if (S.view !== "makro") return; if (!M) { root.innerHTML = `<div class="callout red">Data makro belum tersedia. Tunggu update data berikutnya.</div>`; return; } makroRender(root, M); });
}
function makroRender(root, M) {
  const R = M.rates || {}, bi = R.bi || {}, fed = R.fed || {}, inf = M.infl || {}, O = M.outlook, P = M.press, oe = M.oecd || {}, mk = M.mkt || {};
  const T = (l, v, cl = "", sub = "") => `<div class="tile"><div class="l">${l}</div><div class="v ${cl}">${v}</div>${sub ? `<div class="small mut">${sub}</div>` : ""}</div>`;
  const pp = (v, d = 2) => (v == null ? "–" : num(v, d) + "%");
  const inBand = inf.now != null && inf.now >= (inf.target || [1.5])[0] && inf.now <= (inf.target || [0, 3.5])[1];
  const [oc, oa] = O ? LBL[O.label] : ["neu", ""];
  const bt = O && O.bt;
  const press = P && P.now != null;
  const pcol = !press ? "neu" : P.now >= 70 ? "down" : P.now <= 30 ? "up" : "amb";
  const mrow = (k, lab, d, unit = "") => { const x = mk[k]; if (!x) return ""; return `<span class="amb">${lab}</span><span class="r">${num(x.now, d)}${unit}</span>${spark((x.hist || []).slice(-52).map((h) => h[1]))}<span class="${cls(k === "usdidr" ? -x.chg1m : x.chg1m)} r" title="1 bulan">${pct(x.chg1m)}</span><span class="${cls(k === "usdidr" ? -x.chg1y : x.chg1y)} r" title="1 tahun">${pct(x.chg1y, 0)}</span>`; };
  root.innerHTML = `<div class="grid g2">
    <div class="stack">
      <div class="panel"><h3>Suku Bunga & Inflasi <span class="fn">${esc((M.src || {}).rates || "")}</span></h3><div class="pb">
        <div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(118px,1fr))">
          ${T("BI Rate", pp(bi.now), "", bi.since ? `sejak ${fmtD(bi.since)}${bi.prev != null ? ` (dari ${pp(bi.prev)})` : ""}` : "")}
          ${T("Fed funds (AS)", pp(fed.now), "", fed.since ? `sejak ${fmtD(fed.since)}` : "")}
          ${T("Selisih BI − Fed", R.spread == null ? "–" : num(R.spread, 2) + " poin", R.spread < 1.5 ? "down" : "", R.spread < 1.5 ? "tipis: rupiah rawan" : "penyangga rupiah")}
          ${T("Inflasi tahunan", pp(inf.now), inBand ? "up" : "down", `${esc(inf.ym || "")} · sasaran ${num((inf.target || [1.5])[0], 1)}–${num((inf.target || [0, 3.5])[1], 1)}%`)}
          ${T("Yield SBN 10 th", M.sbn ? pp(M.sbn.now) : "–", "", M.sbn ? `${esc(M.sbn.asof)}${M.sbn.y2 != null ? ` · 2 th ${pp(M.sbn.y2)}` : ""}${M.sbn.stale ? " · belum diperbarui" : ""} · dipakai CAPM` : "belum tersedia")}
        </div>
        <div class="chart" id="mk-c1" style="margin-top:8px"><div class="legend"><i style="background:${COL.s1}"></i>BI Rate <i style="background:${COL.s2}"></i>Fed funds <i class="dash" style="color:${COL.s3}"></i>Inflasi Indonesia</div></div></div></div>
      <div class="panel"><h3>Arah BI Rate 3 Bulan ke Depan <span class="fn">model aturan 5 pendorong · diuji sejak ${esc((bt && bt.start) || "2008")}</span></h3><div class="pb">
        ${O ? `<div style="display:flex;gap:14px;align-items:baseline;flex-wrap:wrap"><span class="big ${oc}">${oa} CENDERUNG ${O.label}</span><span class="mut">skor ${O.score > 0 ? "+" : ""}${O.score} (≤ −2 turun · ≥ +2 naik) · data s/d ${esc(O.asof.slice(0, 7))}</span></div>
          <table style="margin-top:6px"><thead><tr><th>Pendorong</th><th class="r">Nilai</th><th class="r">Dorongan</th><th>Artinya</th></tr></thead><tbody>
          ${O.drivers.map((x) => `<tr><td>${esc(x.k)}</td><td class="r">${x.v == null ? "–" : num(x.v, 2) + (/Rupiah/.test(x.k) || /Inflasi/.test(x.k) ? "%" : " poin")}</td><td class="r ${x.s < 0 ? "up" : x.s > 0 ? "down" : "mut"}">${x.s < 0 ? "▼ turun" : x.s > 0 ? "▲ naik" : "•"}</td><td class="small" style="white-space:normal">${esc(x.txt)}</td></tr>`).join("")}</tbody></table>
          ${bt && bt.n ? `<div class="callout" style="margin-top:8px">Uji mundur ${num(bt.n)} bulan: arah tebakan tepat <b>${num(bt.acc * 100)}%</b>, sedangkan selalu menebak "tetap" tepat ${num(bt.base * 100)}%. ${["TURUN", "TETAP", "NAIK"].map((k) => { const c = bt.conf[k]; return c && c.n ? `Saat model bilang <b>${k.toLowerCase()}</b> (${c.n}×): benar ${num(c.hit * 100)}%` : ""; }).filter(Boolean).join(" · ")}. Anggap sebagai gambaran tekanan, bukan kepastian.</div>` : ""}
          <div class="note">Arah Fed memakai ${esc(O.fed_src)}. Inflasi dipakai dengan jeda 1 bulan (sesuai jadwal rilis BPS).</div>` : `<span class="mut">Belum tersedia.</span>`}
      </div></div>
      <div class="panel"><h3>Proyeksi Lembaga & Pasar <span class="fn">${esc(oe.edition || "OECD")}</span></h3><div class="pb">
        <div class="grid g2">
          <div><div class="small mut" style="margin-bottom:4px">OECD: suku bunga BI per kuartal</div><table class="small"><tbody>${(oe.ircb || []).map(([q, v]) => `<tr><td>${esc(q)}</td><td class="r">${pp(v)}</td></tr>`).join("") || `<tr><td class="mut">–</td></tr>`}</tbody></table></div>
          <div><div class="small mut" style="margin-bottom:4px">Pasar: suku bunga Fed tersirat (futures)</div><table class="small"><tbody>${(M.fed_path || []).filter((_, i) => i % 2 === 0).map(([m, v]) => `<tr><td>${esc(m)}</td><td class="r">${pp(v)}</td></tr>`).join("") || `<tr><td class="mut">–</td></tr>`}</tbody></table></div>
        </div>
        ${(oe.cpi || []).length ? `<table class="small" style="margin-top:8px"><thead><tr><th>OECD</th>${oe.cpi.map(([y]) => `<th class="r">${y}</th>`).join("")}</tr></thead><tbody>
          <tr><td>Inflasi</td>${oe.cpi.map(([, v]) => `<td class="r">${pp(v, 1)}</td>`).join("")}</tr>
          <tr><td>Pertumbuhan PDB</td>${(oe.gdp || []).map(([, v]) => `<td class="r">${pp(v, 1)}</td>`).join("")}</tr></tbody></table>` : ""}
        <div class="note">Proyeksi OECD diterbitkan 2× setahun, bisa sudah tertinggal dari kondisi terbaru. Futures Fed funds = ekspektasi pasar AS saat ini.</div></div></div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Tekanan Politik & Pasar <span class="fn">0 = tenang · 100 = tertekan</span></h3><div class="pb">
        ${press ? `<div style="display:flex;justify-content:space-between;align-items:baseline"><span class="big ${pcol}">${num(P.now)} <span class="mid">${esc(P.label)}</span></span><span class="mut">${P.chg20 == null ? "" : `20 hari ${P.chg20 > 0 ? "+" : ""}${num(P.chg20)} poin · `}lebih tinggi dari ${num(P.pctl)}% hari dalam 5 th</span></div>
          <div class="gauge rev" style="margin:6px 0"><b style="left:calc(${P.now}% - 1px)"></b></div>
          <div class="comp-bars" style="margin-top:8px;grid-template-columns:minmax(0,1fr) 110px 30px">${(P.comp || []).map((c) => `<span class="mut small" style="white-space:normal">${esc(c.lab)}</span><div class="bar"><span style="width:${Math.max(2, c.pct || 0)}%;background:${c.pct >= 70 ? COL.down : c.pct <= 30 ? COL.up : "#777"}"></span></div><b class="r">${c.pct == null ? "–" : num(c.pct)}</b>`).join("")}</div>
          <div class="chart sm" id="mk-c2" style="margin-top:8px"></div>
          <div class="note">Indeks = rata-rata persentil komponen (rupiah, kinerja saham Indonesia vs pasar berkembang, volatilitas IHSG${P.news_start ? `, dan sejak ${fmtD(P.news_start)} nada & ketidakpastian berita politik` : ""}). Angka 80 = lebih tertekan dari 80% hari pembanding. Ini ukuran suasana, bukan ramalan.</div>
          ${(P.heads || []).length ? `<div class="small mut" style="margin:8px 0 2px">Berita politik yang paling menekan (terbaru)</div>${P.heads.map((n) => newsItem({ ...n, tickers: [] })).join("")}` : ""}` : `<span class="mut">Belum tersedia.</span>`}
      </div></div>
      <div class="panel"><h3>Rupiah, Yield AS & Komoditas <span class="fn">1 bulan · 1 tahun</span></h3><div class="pb macro" style="grid-template-columns:auto auto 90px auto auto">
        ${mrow("usdidr", "USD/IDR", 0)}${mrow("us10y", "Yield AS 10 th", 2, "%")}${mrow("oil", "Minyak", 2)}${mrow("gold", "Emas", 0)}</div>
        <div class="note">USD/IDR naik = rupiah melemah (diwarnai merah).</div></div>
      <div class="panel"><h3>Sumber</h3><div class="pb small"><dl class="kv">${Object.entries(M.src || {}).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}<dt>Dibuat</dt><dd>${esc(M.asof || "")}</dd></dl>
        ${(M.warn || []).length ? `<div class="note down">${M.warn.map(esc).join(" · ")}</div>` : ""}</div></div>
    </div></div>`;
  if (bi.hist && bi.hist.length) {
    const c = mkChart($("#mk-c1"), S.charts, { localization: { priceFormatter: (x) => num(x, 2) + "%" } });
    c.addLineSeries({ color: COL.s1, lineWidth: 2, lineType: 1, priceLineVisible: false }).setData(bi.hist.map(([m, v]) => ({ time: ym1(m), value: v })));
    if (fed.hist) c.addLineSeries({ color: COL.s2, lineWidth: 2, lineType: 1, priceLineVisible: false }).setData(fed.hist.map(([m, v]) => ({ time: ym1(m), value: v })));
    if (inf.hist) c.addLineSeries({ color: COL.s3, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData(inf.hist.filter(([m]) => m >= bi.hist[0][0]).map(([m, v]) => ({ time: ym1(m), value: v })));
    c.timeScale().fitContent();
  }
  if (press && P.hist && P.hist.length) {
    const c2 = mkChart($("#mk-c2"), S.charts);
    c2.addBaselineSeries({ baseValue: { type: "price", price: 50 }, topLineColor: COL.down, bottomLineColor: COL.up, topFillColor1: "rgba(240,71,79,.25)", topFillColor2: "rgba(240,71,79,0)",
      bottomFillColor1: "rgba(46,189,107,0)", bottomFillColor2: "rgba(46,189,107,.2)", lineWidth: 2, priceLineVisible: false }).setData(P.hist.map(([d, v]) => ({ time: d, value: v })));
    c2.timeScale().fitContent();
  }
}
/* ================= F3 SENT · arah narasi berita ================= */
const TOPICS = [      // sama dengan engine/narasi.py
  ["bunga", "Suku bunga & inflasi", ["bi rate", "bi-rate", "suku bunga", "bunga acuan", "bank indonesia", "the fed", "fed ", "fomc", "inflasi", "inflation", "yield", "obligasi", "sbn", "srbi", "rate cut", "rate hike", "interest rate"]],
  ["rupiah", "Rupiah & dana asing", ["rupiah", "kurs", "dolar", "dollar", "valas", "asing", "foreign", "net sell", "net buy", "outflow", "inflow", "capital flight"]],
  ["politik", "Politik & kebijakan", ["presiden", "prabowo", "dpr", "menteri", "kabinet", "reshuffle", "kebijakan", "regulasi", "pemerintah", "pajak", "apbn", "danantara", "politik", "demo", "unjuk rasa", "ojk", "pilkada", "pemilu", "undang-undang", "ruu", "perpres", "korupsi", "kpk", "fiskal"]],
  ["komoditas", "Komoditas", ["batu bara", "batubara", "coal", "nikel", "nickel", "cpo", "sawit", "minyak", "crude", "emas", "gold", "timah", "tembaga", "komoditas", "harga gas"]],
  ["global", "Global & geopolitik", ["wall street", "china", "tiongkok", "amerika serikat", "global", "eropa", "trump", "perang", "geopolitik", "resesi", "tarif impor", "nasdaq", "dow jones"]],
  ["emiten", "Kinerja emiten", ["laba", "rugi", "kinerja", "dividen", "pendapatan", "penjualan", "ipo", "rights issue", "buyback", "akuisisi", "ekspansi", "kontrak"]],
];
const topicOf = (title) => { const t = " " + String(title || "").toLowerCase() + " "; return TOPICS.filter(([, , kw]) => kw.some((k) => t.includes(k))).map(([id]) => id); };
const NAR = { data: undefined };
async function narasiLoad() {
  if (NAR.data !== undefined) return NAR.data;
  try { const r = await fetch(`data/narasi.json?v=${encodeURIComponent(S.d.meta.generated_at)}`); if (!r.ok) throw 0; let j = await r.json(); if (j.enc) j = await decryptEnv(j, S.key); NAR.data = j; }
  catch { NAR.data = null; }
  return NAR.data;
}
function narasiFromNews() {      // cadangan bila histori belum ada: berita 14 hari di data terbaru
  const by = {};
  (S.d.news || []).forEach((n) => { const d = String(n.ts || "").slice(0, 10); if (!d) return; const b = (by[d] = by[d] || { d, n: 0, s: 0, t: {} });
    b.n++; b.s += n.score || 0; topicOf(n.title).forEach((k) => { const x = (b.t[k] = b.t[k] || [0, 0]); x[0]++; x[1] += n.score || 0; }); });
  const days = Object.values(by).sort((a, b) => (a.d < b.d ? -1 : 1)).map((b) => ({ d: b.d, n: b.n, s: b.s / b.n, t: Object.fromEntries(Object.entries(b.t).map(([k, [n, s]]) => [k, [n, s / n]])) }));
  return { days, items: (S.d.news || []).map((n) => ({ title: n.title, link: n.link, source: n.source, ts: n.ts, score: n.score, tp: topicOf(n.title), tickers: n.tickers })), src: "berita 14 hari di data terbaru" };
}
function narWindow(days, k, from, to) {     // rata-rata tertimbang jumlah berita
  let n = 0, s = 0; days.slice(from, to).forEach((x) => { const v = k ? x.t && x.t[k] : [x.n, x.s]; if (v && v[0]) { n += v[0]; s += v[0] * v[1]; } });
  return n ? { n, s: s / n } : { n: 0, s: null };
}
const narLab = (v) => (v == null ? ["–", "neu"] : v >= 0.08 ? ["POSITIF", "up"] : v <= -0.08 ? ["NEGATIF", "down"] : ["NETRAL", "neu"]);
const arrow = (a, b) => (a == null || b == null ? "" : a - b > 0.03 ? `<span class="up">▲ membaik</span>` : a - b < -0.03 ? `<span class="down">▼ memburuk</span>` : `<span class="mut">▬ stabil</span>`);
function vNews(root) {
  root.innerHTML = `<span class="mut">Memuat narasi…</span>`;
  narasiLoad().then((H) => { if (S.view === "news") newsRender(root, H && H.days && H.days.length >= 7 ? H : narasiFromNews()); });
}
function newsRender(root, H) {
  const days = H.days, L = days.length, w = Math.min(7, Math.max(1, Math.floor(L / 2)));
  const now = narWindow(days, null, L - w, L), prev = narWindow(days, null, L - 2 * w, L - w);
  const [lab, lc] = narLab(now.s);
  const rows = TOPICS.map(([k, name]) => { const a = narWindow(days, k, L - w, L), b = narWindow(days, k, L - 2 * w, L - w); return { k, name, a, b }; }).sort((x, y) => y.a.n - x.a.n);
  const tot = rows.reduce((a, r) => a + r.a.n, 0) || 1;
  const sel = S.ntopic || "";
  const items = (H.items || []).filter((x) => !sel || (x.tp || []).includes(sel)).slice(0, 40);
  root.innerHTML = `<div class="grid g21">
    <div class="stack">
      <div class="panel"><h3>Arah Narasi Berita Pasar <span class="fn">${esc(H.src || "")}</span></h3><div class="pb">
        <div style="display:flex;gap:14px;align-items:baseline;flex-wrap:wrap;margin-bottom:6px"><span class="big ${lc}">${lab}</span>
          <span class="mut">${w} hari terakhir: skor ${now.s == null ? "–" : (now.s > 0 ? "+" : "") + num(now.s, 2)} dari ${num(now.n)} berita · ${w} hari sebelumnya ${prev.s == null ? "–" : (prev.s > 0 ? "+" : "") + num(prev.s, 2)}</span>${arrow(now.s, prev.s)}</div>
        <div class="filters">${[["", "Semua berita"]].concat(TOPICS.map(([k, n]) => [k, n])).map(([k, n]) => `<button data-ntop="${k}" class="${sel === k ? "on" : ""}">${n}</button>`).join("")}</div>
        <div class="chart" id="n-c1"><div class="legend" id="n-lg"></div></div>
        <div class="note">Garis = rata-rata skor berita per hari (rata-rata 7 hari), di atas 0 = nada positif, di bawah 0 = negatif. Batang = jumlah berita. Skor dari kamus kata keuangan Indonesia/Inggris pada judul berita.</div></div></div>
      <div class="panel"><h3>Berita ${sel ? "· " + esc((TOPICS.find((x) => x[0] === sel) || [])[1] || "") : "Terbaru"}</h3><div class="pb">${items.map((n) => newsItem({ ...n, tickers: n.tickers || [] })).join("") || `<span class="mut">Belum ada berita untuk topik ini.</span>`}</div></div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Topik yang Dibicarakan <span class="fn">${w} hari terakhir vs sebelumnya</span></h3><div class="pb">
        <table><thead><tr><th>Topik</th><th class="r">Porsi</th><th class="r">Nada</th><th>Arah</th></tr></thead><tbody>
        ${rows.map((r) => { const [l, c] = narLab(r.a.s); return `<tr data-ntop="${r.k}" style="cursor:pointer" class="${sel === r.k ? "hl" : ""}"><td>${esc(r.name)}</td><td class="r">${num((r.a.n / tot) * 100)}%</td>
          <td class="r ${c}">${r.a.n ? l.toLowerCase() : "–"}</td><td class="small">${r.a.n && r.b.n ? arrow(r.a.s, r.b.s) : `<span class="mut">${r.a.n ? "baru muncul" : "sepi"}</span>`}</td></tr>`; }).join("")}</tbody></table>
        <div class="note">Klik topik untuk melihat grafik & beritanya. Satu berita bisa masuk lebih dari satu topik.</div></div></div>
      <div class="panel"><h3>Cara Baca</h3><div class="pb small">Grafik ini menunjukkan <b>ke mana nada pemberitaan bergerak</b>, bukan ramalan harga. Uji kita sebelumnya: sentimen berita <b>tidak</b> memprediksi IHSG; justru IHSG yang lebih dulu bergerak lalu berita mengikuti. Pakai untuk memahami suasana & risiko (mis. topik politik tiba-tiba ramai dan memburuk), bukan sebagai sinyal beli/jual.</div></div>
    </div></div>`;
  const ser1 = days.map((x) => { const v = sel ? x.t && x.t[sel] : [x.n, x.s]; return v && v[0] ? v : [0, null]; });
  const ma = ser1.map((_, i) => { let n = 0, s = 0; for (let j = Math.max(0, i - 6); j <= i; j++) if (ser1[j][1] != null) { n += ser1[j][0]; s += ser1[j][0] * ser1[j][1]; } return n ? s / n : null; });
  const dts = days.map((x) => x.d);
  const c = mkChart($("#n-c1"), S.charts);
  c.addHistogramSeries({ priceScaleId: "cnt", color: "rgba(140,140,140,.35)", priceLineVisible: false, lastValueVisible: false }).setData(dts.map((d, i) => ({ time: d, value: ser1[i][0] })));
  c.priceScale("cnt").applyOptions({ scaleMargins: { top: 0.75, bottom: 0 }, visible: false });
  const ln = c.addBaselineSeries({ baseValue: { type: "price", price: 0 }, topLineColor: COL.up, bottomLineColor: COL.down, topFillColor1: "rgba(46,189,107,.2)", topFillColor2: "rgba(46,189,107,0)",
    bottomFillColor1: "rgba(240,71,79,0)", bottomFillColor2: "rgba(240,71,79,.2)", lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } });
  ln.setData(dts.map((d, i) => (ma[i] == null ? { time: d } : { time: d, value: ma[i] })));
  c.timeScale().fitContent();
  const lg = $("#n-lg"); const set = (i) => { if (lg && i >= 0) lg.innerHTML = `<span class="mut">${dts[i]}</span> skor 7H <b class="${cls(ma[i])}">${ma[i] == null ? "–" : num(ma[i], 2)}</b> · ${num(ser1[i][0])} berita`; };
  set(dts.length - 1); c.subscribeCrosshairMove((q) => set(q && q.time ? dts.indexOf(q.time) : dts.length - 1));
}
document.addEventListener("click", (e) => { const t = e.target.closest("[data-ntop]"); if (t && S.view === "news") { S.ntopic = t.dataset.ntop; renderView(true); } });
function vHelp(root) {
  const d = S.d, r = d.rules;
  root.innerHTML = `<div class="grid g2 help">
  <div class="panel"><h3>Isi Terminal</h3><div class="pb">
    <div class="about"><svg viewBox="0 0 28 28" aria-hidden="true"><g fill="#FF0B0B"><rect width="8" height="8"/><rect x="10" width="8" height="8"/><rect y="10" width="8" height="8"/><rect x="20" y="10" width="8" height="8"/><rect x="10" y="20" width="8" height="8"/><rect x="20" y="20" width="8" height="8"/></g><g fill="#1E1E1E"><rect x="20" width="8" height="8"/><rect x="10" y="10" width="8" height="8"/><rect y="20" width="8" height="8"/></g></svg>
      <div><b>DUMBPAMINE · IDX TERMINAL</b><div class="mut small">Terminal saham BEI dari Dumbpamine, satu keluarga dengan <a href="https://dumbpamine.github.io/Macro-Terminal/">Macro Terminal</a> (makro global & lintas aset).</div></div></div>
    <h4>Label alfa CAPM</h4><p><b>α+</b> / <b>α−</b> = alfa Jensen CAPM yang nyata (|t| ≥ 2): kinerja di atas / di bawah yang pantas untuk risikonya (beta). Dihitung ulang otomatis tiap pembaruan data dari 2 tahun return mingguan termasuk dividen, dengan bunga bebas risiko = yield SBN 10 tahun terbaru. Filter "Alfa CAPM" ada di F2 RATING.</p>
    <h4>Label indeks, dividen, SBN & KSEI</h4><p>Lencana <b>IDX30 / LQ45 / IDX80 / MSCI</b> di halaman saham & F2 RATING (filter "Indeks"); <b>+LQ45?</b> = perkiraan kandidat masuk, <b>−LQ45?</b> = rawan keluar (perkiraan dari likuiditas 12 bulan & kapitalisasi free float, bukan kepastian). Return di PORT, CAPM & tab 3D sudah <b>termasuk dividen</b> (total return). Bunga bebas risiko CAPM bawaan = <b>yield SBN 10 tahun</b> (F5 MAKRO). Panel <b>Kepemilikan Lokal vs Asing</b> (data bulanan KSEI) ada di halaman saham di bawah Money Flow.</p>
    <h4>F1 · MKT — Pasar</h4><p>IHSG dengan MA50/MA200, rezim pasar (6 faktor: IHSG vs MA200, MA50 vs MA200, breadth, volatilitas, rupiah), rotasi sektor menurut estimasi aliran dana, saham paling naik/turun, event 14 hari ke depan, dan ringkasan sentimen. <b>Rotasi Sektor 3D</b>: kinerja relatif tiap sektor ±2 tahun (kumulatif atau momentum 3 bulan) sebagai pita 3D.</p>
    <h4>F2 · RATING — Rating kualitas saham</h4><p>Semua saham yang punya laporan keuangan, diberi Rating Kualitas Dumbpamine AAA–CCC; filter per rating, sektor & "layak investasi", urut per pilar, sebaran rating, rating vs risiko 12 bulan, rata-rata per sektor. Klik saham untuk rinciannya di tab FA. <b>Peta Saham 3D</b>: tiap saham jadi titik di ruang 3 sumbu yang bisa dipilih (preset kualitas, risiko & imbal hasil, kualitas vs harga, skor vs kejatuhan), warna = rating.</p>
    <h4>F3 · PORT — Portofolio & risiko</h4><p>Pilih saham dan porsinya, terminal menghitung dari harga harian ±5 tahun: CAGR, volatilitas, <b>Sharpe</b>, <b>Calmar</b>, Sortino, max drawdown, VaR 95%, beta vs IHSG, porsi risiko tiap saham, dan korelasi antarsaham. Tombol <i>risk parity</i> membagi porsi menurut kebalikan volatilitas. <b>Ruang Portofolio 3D</b>: ribuan kombinasi porsi acak dari saham yang sama (Monte Carlo) digambar di sumbu volatilitas × CAGR × max drawdown, lengkap dengan titik Sharpe & Calmar tertinggi dan volatilitas terendah.</p>
    <h4>F4 · SENT — Arah narasi</h4><p>Nada pemberitaan pasar per hari dan per topik (suku bunga, rupiah & asing, politik & kebijakan, komoditas, global, kinerja emiten). Skor dari kamus kata keuangan pada judul berita Google News & CNBC Indonesia. Gambaran suasana, bukan sinyal harga.</p>
    <h4>F5 · MAKRO — Suku bunga & tekanan politik</h4><p>BI Rate, Fed funds, selisihnya, inflasi vs sasaran (BIS); arah BI Rate 3 bulan dari 5 pendorong (inflasi, rupiah, arah Fed, selisih BI−Fed, arah BI) yang diuji mundur sejak 2008; proyeksi OECD & ekspektasi pasar untuk Fed; indeks tekanan politik & pasar 0–100 (rupiah, saham Indonesia vs pasar berkembang, volatilitas IHSG, nada & ketidakpastian berita politik).</p>
    <h4>Halaman saham (ketik kodenya, mis. BBCA)</h4><p><b>GP</b> chart + money flow · <b>DES</b> profil · <b>FA</b> fundamental & valuasi relatif vs sektor · <b>INF</b> modal rata-rata pemegang & serapan · <b>FS</b> laporan keuangan · <b>EE</b> proyeksi 3 tahun · <b>DCF</b> harga wajar (+ permukaan 3D WACC × pertumbuhan) · <b>3D</b> beli & tahan (peluang untung per lama tahan), beta bergulir, struktur volatilitas · <b>CAPM</b> beta, biaya ekuitas & WACC · <b>QM</b> model risiko kuantitatif · <b>DVD</b> dividen · <b>CN</b> berita.</p>
    <h4>Rating Kualitas Dumbpamine (AAA–CCC)</h4><p>Rating internal kualitas fundamental, <b>bukan peringkat kredit</b> dan bukan rekomendasi. Skor 0–100 dari 6 pilar: kesehatan neraca 25% (utang/ekuitas, utang bersih/EBITDA, current ratio, ekuitas/aset), profitabilitas 25% (ROE, ROA, margin), pertumbuhan 15% (CAGR pendapatan & laba 3–4 tahun, dibatasi ±30%/th), kualitas laba 15% (arus kas vs laba, FCF positif, akrual), stabilitas 10%, skala & likuiditas 10%. Bank/keuangan memakai ekuitas/aset & profitabilitas berbobot lebih besar. Rem: ekuitas negatif → CCC, rugi 2 tahun → maks B, rugi tahun terakhir → maks BB, utang/ekuitas &gt; 3 → maks BB, FCF negatif 3 tahun → maks BBB, data &lt; 3 tahun → maks A.</p>
    <h4>F6 · MAP — Heatmap</h4><p>Treemap per sektor (ukuran = nilai transaksi atau kapitalisasi, warna = perubahan/flow/skor/rating). Tombol <b>3D</b> mengubahnya jadi "kota" kotak: tinggi & warna = metrik warna yang dipilih, klik kotak untuk buka saham.</p>
    <h4>Grafik 3D</h4><p>Seret untuk memutar, scroll/cubit untuk zoom, tombol <b>⤢ Layar penuh</b> di pojok kiri atas (Esc untuk keluar). Pustaka 3D baru diunduh saat grafik 3D pertama terlihat.</p>
    <h4>Money flow</h4><p>Diestimasi dari harga & volume harian (posisi close dalam rentang harian × nilai transaksi), CMF-20, MFI-14, OBV. Status AKUMULASI bila CMF &gt; 0,05, net flow 20 hari &gt; 0 dan OBV naik; DISTRIBUSI kebalikannya. Bukan data broker summary.</p>
    ${isOwner() ? `<h4>JRNL · TRK · KALENDER</h4><p>Jurnal posisi riil kamu (disimpan di browser), track record live model momentum yang dicatat otomatis tiap hari, dan kalender ex-dividen / rilis laporan / stock split. Mode pemilik aktif di perangkat ini — ketik <b>PEMILIK OFF</b> untuk menyembunyikan JURNAL & TRACK lagi.</p>` : `<h4>KALENDER</h4><p>Kalender ex-dividen / rilis laporan / stock split.</p>`}
  </div></div>
  <div class="stack">
    <div class="panel"><h3>Aturan BEI yang Dipakai</h3><div class="pb">
      <table><thead><tr><th>Rentang harga</th><th class="r">Fraksi</th></tr></thead><tbody>${r.tick_table.map((x) => `<tr><td>${x.range}</td><td class="r">Rp${x.tick}</td></tr>`).join("")}</tbody></table>
      <table style="margin-top:8px"><thead><tr><th>Rentang harga</th><th class="r">ARA</th><th class="r">ARB</th></tr></thead><tbody>${r.auto_rejection.map((x) => `<tr><td>${x.range}</td><td class="r">${x.ara}</td><td class="r">${x.arb}</td></tr>`).join("")}</tbody></table>
      <p class="note">ARB asimetris berlaku s/d ${esc(r.arb_valid_until)} (update di config.yaml bila BEI mengubah). Lot ${r.lot_size} lembar · fee beli ${num(r.fee_buy * 100, 2)}% / jual ${num(r.fee_sell * 100, 2)}% · ${esc(r.settlement)} · ${esc(r.short_selling)}.</p>
      <p class="note">${esc(r.sessions)}</p></div></div>
    <div class="panel"><h3>Sumber Data & Update</h3><div class="pb"><dl class="kv">${Object.entries(d.meta.sources).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}
      ${d.meta.universe ? `<dt>Universe</dt><dd>${d.meta.universe.total} saham BEI · ${d.meta.universe.liquid} likuid (dinilai model)</dd><dt>Refresh harga</dt><dd>${esc(d.meta.universe.refresh || "")}</dd>` : ""}<dt>Dibuat</dt><dd>${esc(d.meta.generated_at)}</dd><dt>Versi</dt><dd>${esc(d.meta.version)}</dd><dt>Chart</dt><dd><a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a></dd></dl>
      <p class="note">Update otomatis via GitHub Actions tiap ±30 menit saat jam bursa + final setelah penutupan. Halaman mengecek data baru tiap 5 menit.</p></div></div>
    <div class="panel"><h3>Shortcut</h3><div class="pb small"><dl class="kv"><dt>F1 – F6</dt><dd>Pasar · Rating · Portofolio · Narasi · Makro · Heatmap</dd><dt>/</dt><dd>fokus command line</dd><dt>BBCA &lt;Enter&gt;</dt><dd>buka halaman saham (chart & money flow)</dd>
      <dt>BBCA FA · FS · EE · DCF · CAPM · DVD · INF · QM · CN</dt><dd>buka tab saham tertentu</dd><dt>RATING · PORT · SENT · MAKRO · MAP · ${isOwner() ? "JRNL · TRK · " : ""}EVTS · UPD</dt><dd>buka fungsi</dd><dt>Esc</dt><dd>tutup halaman saham</dd></dl>
      <p class="note">Gaya Bloomberg juga diterima: <b>BBCA &lt;Equity&gt; DES &lt;GO&gt;</b>. Portofolio${isOwner() ? " & jurnal" : ""} disimpan di browser ini saja.</p></div></div>
    <div class="callout red">Bukan rekomendasi investasi. Model kuantitatif bisa salah, terutama saat rezim berubah, saham digoreng, atau ada aksi korporasi. Selalu cek ulang sebelum order dan pakai manajemen risiko.</div>
  </div></div>`;
}

/* ================= F8 MAP (heatmap pasar) ================= */
function squarify(items, x, y, w, h) {
  const out = [], total = items.reduce((a, b) => a + b.v, 0);
  if (!total || w <= 0 || h <= 0) return out;
  const k = (w * h) / total, rest = items.map((i) => ({ i, a: i.v * k }));
  let row = [];
  const worst = (r, side) => { const s = r.reduce((a, b) => a + b.a, 0), mx = Math.max(...r.map((q) => q.a)), mn = Math.min(...r.map((q) => q.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const flush = () => {
    const s = row.reduce((a, b) => a + b.a, 0);
    if (w >= h) { const rw = s / h; let yy = y; row.forEach((r) => { const rh = r.a / rw; out.push({ i: r.i, x, y: yy, w: rw, h: rh }); yy += rh; }); x += rw; w -= rw; }
    else { const rh = s / w; let xx = x; row.forEach((r) => { const rw = r.a / rh; out.push({ i: r.i, x: xx, y, w: rw, h: rh }); xx += rw; }); y += rh; h -= rh; }
    row = [];
  };
  while (rest.length) {
    const side = Math.min(w, h);
    if (!row.length || worst(row.concat(rest[0]), side) <= worst(row, side)) row.push(rest.shift()); else flush();
  }
  if (row.length) flush();
  return out;
}
const heatCol = (t) => { t = Math.max(-1, Math.min(1, t || 0)); const a = Math.pow(Math.abs(t), 0.75), b = [40, 40, 40], to = t >= 0 ? [24, 150, 72] : [205, 46, 54];
  return `rgb(${b.map((v, i) => Math.round(v + (to[i] - v) * a)).join(",")})`; };
const MAPC = {
  chg: ["Hari ini", (s) => s.chg_pct, 0.04, (s) => pct(s.chg_pct)], w1: ["1 minggu", (s) => s.ind.ret5, 0.10, (s) => pct(s.ind.ret5)],
  m1: ["1 bulan", (s) => s.ind.ret21, 0.20, (s) => pct(s.ind.ret21, 0)], m3: ["3 bulan", (s) => s.ind.ret63, 0.40, (s) => pct(s.ind.ret63, 0)],
  flow: ["Flow 5H", (s) => (s.flow.avg_val20 ? s.flow.nf5 / (s.flow.avg_val20 * 5) : null), 0.25, (s) => rp(s.flow.nf5)],
  skor: ["Skor model", (s) => (s.scores.composite == null ? null : (s.scores.composite - 50) / 100), 0.30, (s) => num(s.scores.composite)],
  rt: ["Rating kualitas", (s) => (s.rt ? (s.rt.s - 55) / 100 : null), 0.30, (s) => (s.rt ? s.rt.r : "–")],
};
function vMap(root) {
  const d = S.d, [clab, cval, cscale, ctext] = MAPC[S.mapColor];
  const items = (S.fund && S.fund.items) || {};
  if (S.mapSize === "cap" && !S.fund) loadFund().then(() => { if (S.view === "map" && S.fund) renderView(true); });
  const size = (s) => (S.mapSize === "cap" && S.fund ? (items[s.ticker] || {}).mcap : s.flow.avg_val20) || 0;
  let list = pool().filter((s) => size(s) > 0);
  if (list.length > 350) list = list.sort((a, b) => size(b) - size(a)).slice(0, 350);
  const up = list.filter((s) => s.chg_pct > 0).length, dn = list.filter((s) => s.chg_pct < 0).length;
  const H = Math.max(380, Math.min(window.innerHeight - 250, 900)), map3 = !!store.get("map3d", false);
  root.innerHTML = `<div class="panel"><h3>Heatmap Pasar <span class="fn">ukuran kotak = ${S.mapSize === "cap" && S.fund ? "kapitalisasi pasar" : "nilai transaksi rata-rata 20 hari"} · klik kotak untuk buka saham</span></h3><div class="pb">
    <div class="filters">${scopeBar()}</div>
    <div class="filters"><span class="mut small">Warna</span>${Object.entries(MAPC).map(([k, v]) => `<button data-mapc="${k}" class="${S.mapColor === k ? "on" : ""}">${v[0]}</button>`).join("")}
      <span class="mut small" style="margin-left:10px">Ukuran</span><button data-maps="val" class="${S.mapSize === "val" ? "on" : ""}">Nilai transaksi</button><button data-maps="cap" class="${S.mapSize === "cap" ? "on" : ""}">Kapitalisasi</button>
      <span class="mut small" style="margin-left:10px">Tampilan</span><button data-map3="0" class="${!map3 ? "on" : ""}">2D</button><button data-map3="1" class="${map3 ? "on" : ""}">3D</button>
      <span class="heatlg">${[-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((t) => `<i style="background:${heatCol(t)}">${S.mapColor === "rt" ? rtGrade(55 + t * cscale * 100) : S.mapColor === "skor" ? num(50 + t * cscale * 100) : S.mapColor === "flow" ? (t > 0 ? "+" : "") + num(t * cscale * 100) + "%" : pct(t * cscale, 0)}</i>`).join("")}</span></div>
    ${map3 ? `<div id="heat3d" class="p3d" style="height:${Math.max(460, H)}px"></div>` : `<div class="heat" id="heat" style="height:${H}px"></div>`}
    <div class="note">${list.length} saham · hari ini naik <span class="up">${up}</span> · turun <span class="down">${dn}</span> · tetap ${list.length - up - dn}.${S.mapColor === "flow" ? " Flow 5H = net flow 5 hari dibanding nilai transaksi normal 5 hari." : ""}${S.mapSize === "cap" && S.fund ? ` Kapitalisasi tersedia untuk ${list.length} saham (sumber: ${esc(S.fund.source || "Yahoo Finance")}).` : ""}</div>
  </div></div><div id="maptip" hidden></div>`;
  const secs = {};
  list.forEach((s) => { (secs[s.sector] = secs[s.sector] || []).push(s); });
  const secItems = Object.entries(secs).map(([name, arr]) => ({ name, arr, v: arr.reduce((a, s) => a + size(s), 0) })).sort((a, b) => b.v - a.v);
  if (map3) { map3Draw($("#heat3d"), secItems, cval, cscale, ctext, size); return; }
  const el = $("#heat"), W = el.clientWidth;
  let html = "";
  squarify(secItems, 0, 0, W, H).forEach((r) => {
    const hd = r.w > 70 && r.h > 34 ? 14 : 0;
    html += `<div class="sec" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px">${hd ? `<div class="sh">${esc(r.i.name)}</div>` : ""}`;
    const tiles = r.i.arr.map((s) => ({ s, v: size(s) })).sort((a, b) => b.v - a.v);
    squarify(tiles, 0, hd, r.w - 2, r.h - hd - 2).forEach((q) => {
      const s = q.i.s, v = cval(s), fs = Math.max(9, Math.min(22, Math.sqrt(q.w * q.h) / 5.2));
      html += `<div class="t" data-t="${s.ticker}" style="left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;background:${v == null ? "#1c1c1c" : heatCol(v / cscale)};font-size:${fs}px">${q.w > 30 && q.h > 15 ? `<b>${s.ticker}</b>` : ""}${q.w > 44 && q.h > fs * 2.5 ? `<span>${ctext(s)}</span>` : ""}</div>`;
    });
    html += `</div>`;
  });
  el.innerHTML = html || `<span class="mut">Tidak ada saham yang cocok.</span>`;
  const tip = $("#maptip");
  el.addEventListener("mousemove", (e) => {
    const t = e.target.closest("[data-t]"); if (!t) { tip.hidden = true; return; }
    const s = stock(t.dataset.t), f = items[s.ticker];
    tip.innerHTML = `<b class="amb">${s.ticker}</b> ${esc(s.name)}<div class="mut">${esc(s.sector)}</div>
      <dl class="kv"><dt>Harga</dt><dd>${num(s.last)} <span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span></dd><dt>1 minggu / 1 bulan</dt><dd><span class="${cls(s.ind.ret5)}">${pct(s.ind.ret5)}</span> / <span class="${cls(s.ind.ret21)}">${pct(s.ind.ret21)}</span></dd>
      <dt>Nilai transaksi 20H</dt><dd>${rp(s.flow.avg_val20, false)}</dd><dt>Flow 5H</dt><dd class="${cls(s.flow.nf5)}">${rp(s.flow.nf5)}</dd>${f && f.mcap ? `<dt>Kapitalisasi</dt><dd>${big(f.mcap)}</dd>` : ""}
      <dt>Sinyal · komposit</dt><dd>${s.signal} · ${num(s.scores.composite)}</dd></dl>`;
    tip.hidden = false;
    const tw = tip.offsetWidth, thh = tip.offsetHeight;
    tip.style.left = Math.min(window.innerWidth - tw - 8, e.clientX + 14) + "px";
    tip.style.top = Math.min(window.innerHeight - thh - 8, e.clientY + 14) + "px";
  });
  el.addEventListener("mouseleave", () => { tip.hidden = true; });
}

/* ================= DES / FA / CN (tab di halaman saham) ================= */
/* Emiten yang melapor dalam USD: rasio per-saham dari Yahoo mencampur rupiah & dolar (PBV bisa ribuan kali).
   Hitung ulang PER, PBV, EPS, nilai buku dalam rupiah memakai kurs; tanpa kurs -> dikosongkan. */
function normFund(F) {
  Object.entries((F && F.items) || {}).forEach(([t, f]) => {
    if (f._n || !f.cur || f.cur === "IDR") return;
    f._n = 1;
    const m = f.cur === "USD" ? (S.d.market.macro || []).find((x) => x.name === "USDIDR") : null, fx = m && m.last > 1000 ? m.last : null, s = stock(t);
    f.pe = fx && f.mcap > 0 && f.ni > 0 ? f.mcap / (f.ni * fx) : null;
    f.bvps = fx && f.bvps > 0 ? f.bvps * fx : null;
    f.pbv = f.bvps && s && s.last > 0 ? s.last / f.bvps : null;
    f.eps = fx && f.ni != null && f.shares > 0 ? (f.ni * fx) / f.shares : null;
    f.ps = fx && f.mcap > 0 && f.rev > 0 ? f.mcap / (f.rev * fx) : null;
    f.fpe = null; f.ev_ebitda = null;
  });
  return F;
}
async function loadFund() {
  if (S.fund) return S.fund;
  if (!S.fundP) S.fundP = fetch(`data/fund.json?v=${encodeURIComponent(S.d.meta.generated_at.slice(0, 13))}`)
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(async (j) => (S.fund = normFund(j.enc ? await decryptEnv(j, S.key) : j)))
    .catch(() => { S.fundP = null; return { items: {}, n: 0, err: true }; });
  return S.fundP;
}
const big = (x, cur) => { if (x == null || isNaN(x)) return "–"; const a = Math.abs(x), p = !cur || cur === "IDR" ? "Rp" : cur + " ";
  return a >= 1e12 ? p + num(x / 1e12, 2) + " T" : a >= 1e9 ? p + num(x / 1e9, 1) + " M" : a >= 1e6 ? p + num(x / 1e6, 1) + " jt" : p + num(x); };
const xr = (v, d = 1) => (v == null || isNaN(v) ? "–" : v <= 0 ? "negatif" : num(v, d) + "x");
const pr = (v, d = 1) => (v == null || isNaN(v) ? "–" : NF(d).format(v * 100) + "%");
const dyield = (s, f) => { const y = f && f.dps && s.last ? f.dps / s.last : null; return y != null && y >= 0 && y < 0.5 ? y : null; };
const median = (a) => { const v = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
const noFund = (s) => `<div class="callout">Data fundamental belum tersedia untuk <b>${s.ticker}</b>. Sumbernya Yahoo Finance, hanya untuk saham dengan nilai transaksi ≥ Rp1 M/hari, diperbarui seminggu sekali — sebagian saham memang tidak punya datanya di Yahoo.</div>`;
const modelBox = (s) => `<div class="panel"><h3>Harga & Money Flow <span class="fn" data-dtab="gp" style="cursor:pointer">GP ▸</span></h3><div class="pb"><dl class="kv small">
  <dt>Harga</dt><dd>${num(s.last)} <span class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</span></dd>
  <dt>Return 1B / 3B / 12B</dt><dd><span class="${cls(s.ind.ret21)}">${pct(s.ind.ret21)}</span> / <span class="${cls(s.ind.ret63)}">${pct(s.ind.ret63)}</span> / <span class="${cls(s.ind.ret252)}">${pct(s.ind.ret252)}</span></dd>
  <dt>52W high / low</dt><dd>${num(s.ind.hi52)} / ${num(s.ind.lo52)}</dd>
  <dt>Status flow</dt><dd class="${s.flow.status === "AKUMULASI" ? "up" : s.flow.status === "DISTRIBUSI" ? "down" : ""}">${s.flow.status}</dd>
  <dt>Net flow 5H / 20H</dt><dd><span class="${cls(s.flow.nf5)}">${rp(s.flow.nf5)}</span> / <span class="${cls(s.flow.nf20)}">${rp(s.flow.nf20)}</span></dd></dl></div></div>`;
function tabDes(s, f) {
  const lo = s.ind.lo52, hi = s.ind.hi52, pos = hi > lo ? Math.max(0, Math.min(1, (s.last - lo) / (hi - lo))) : 0.5, y = dyield(s, f);
  const web = f && f.web && /^https?:\/\//.test(f.web) ? `<a href="${esc(f.web)}" target="_blank" rel="noopener">${esc(f.web.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</a>` : "–";
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Profil Perusahaan <span class="fn">${f ? "sumber: " + esc((S.fund && S.fund.source) || "Yahoo Finance") + " · deskripsi dalam bahasa Inggris" : ""}</span></h3><div class="pb">
      ${f ? `<p style="margin:0 0 10px;line-height:1.55">${esc(f.desc || "Deskripsi tidak tersedia.")}</p>` : noFund(s)}
      <dl class="kv small"><dt>Sektor (IDX-IC)</dt><dd>${esc(s.sector)}</dd>${f ? `<dt>Industri</dt><dd>${esc(f.industry || "–")}</dd><dt>Kantor pusat</dt><dd>${esc(f.city || "–")}</dd><dt>Situs</dt><dd>${web}</dd><dt>Karyawan</dt><dd>${f.emp ? num(f.emp) : "–"}</dd>` : ""}</dl></div></div>
    <div class="panel"><h3>Harga & Perdagangan</h3><div class="pb">
      <div class="rng"><span>${num(lo)}</span><div class="trk"><i style="left:${pos * 100}%"></i></div><span>${num(hi)}</span></div>
      <div class="note" style="margin:2px 0 8px">Posisi harga ${num(s.last)} di rentang 52 minggu (${num(pos * 100)}% dari low ke high)</div>
      <dl class="kv small"><dt>Return 1M / 1B / 3B / 12B</dt><dd><span class="${cls(s.ind.ret5)}">${pct(s.ind.ret5)}</span> / <span class="${cls(s.ind.ret21)}">${pct(s.ind.ret21)}</span> / <span class="${cls(s.ind.ret63)}">${pct(s.ind.ret63)}</span> / <span class="${cls(s.ind.ret252)}">${pct(s.ind.ret252)}</span></dd>
        <dt>Nilai transaksi hari ini / rata-rata 20H</dt><dd>${rp(s.flow.value, false)} / ${rp(s.flow.avg_val20, false)}</dd><dt>ATR-14 (gerak harian wajar)</dt><dd>${num(s.levels.atr)} (${pr(s.levels.atr_pct)})</dd>
        <dt>MA20 / MA50 / MA200</dt><dd>${num(s.ind.ma20)} / ${num(s.ind.ma50)} / ${num(s.ind.ma200)}</dd>${f && f.beta != null ? `<dt>Beta</dt><dd>${num(f.beta, 2)}</dd>` : ""}</dl></div></div>
  </div><div class="stack">
    ${f ? `<div class="panel"><h3>Ringkasan</h3><div class="pb"><div class="tiles">
      <div class="tile"><div class="l">Kapitalisasi</div><div class="v">${big(f.mcap)}</div></div><div class="tile"><div class="l">PER</div><div class="v">${xr(f.pe)}</div></div>
      <div class="tile"><div class="l">PBV</div><div class="v">${xr(f.pbv, 2)}</div></div><div class="tile"><div class="l">ROE</div><div class="v">${pr(f.roe)}</div></div>
      <div class="tile"><div class="l">Dividend yield</div><div class="v">${pr(y)}</div></div><div class="tile"><div class="l">EPS</div><div class="v">${f.eps == null ? "–" : num(f.eps, Math.abs(f.eps) < 100 ? 1 : 0)}</div></div></div>
      <dl class="kv small" style="margin-top:8px"><dt>Saham beredar</dt><dd>${f.shares ? num(f.shares / 1e9, 2) + " miliar lembar" : "–"}</dd><dt>Free float</dt><dd>${f.float && f.shares ? pr(f.float / f.shares, 0) : "–"}</dd><dt>Data per</dt><dd>${esc(f.t || "–")}</dd></dl>
      <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-dtab="fa">Fundamental lengkap (FA)</button><button class="btn" data-dtab="val">Harga wajar (DCF)</button></div></div></div>` : ""}
    ${modelBox(s)}
  </div></div>`;
}
function tabFa(s, f) {
  if (!f) return `<div class="grid g21"><div class="stack">${noFund(s)}</div><div class="stack">${modelBox(s)}</div></div>`;
  const items = (S.fund && S.fund.items) || {}, cur = f.cur || "IDR", y = dyield(s, f);
  const yrs = f.years || [], mxR = Math.max(1, ...yrs.map((q) => Math.abs(q.rev || 0))), mxN = Math.max(1, ...yrs.map((q) => Math.abs(q.ni || 0)));
  const g = (a, b) => (a != null && b != null && b > 0 ? a / b - 1 : null);
  const peers = S.d.stocks.filter((x) => x.sector === s.sector && items[x.ticker]);
  const rv = [["PER", f.pe, (x) => (x.pe > 0 ? x.pe : null), xr, -1], ["PBV", f.pbv, (x) => (x.pbv > 0 ? x.pbv : null), (v) => xr(v, 2), -1], ["ROE", f.roe, (x) => x.roe, pr, 1],
    ["Margin laba bersih", f.npm, (x) => x.npm, pr, 1], ["Dividend yield", y, null, pr, 1]];
  const rvRow = ([lab, val, get, fmt, dir]) => {
    const vals = peers.map((x) => (get ? get(items[x.ticker]) : dyield(x, items[x.ticker]))).filter((v) => v != null && isFinite(v));
    const med = median(vals), ok = val != null && isFinite(val) && (dir > 0 || val > 0) && vals.length >= 3;
    const rank = ok ? vals.filter((v) => v < val).length / vals.length : null;
    const good = ok ? (dir > 0 ? rank : 1 - rank) : null;
    return `<tr><td>${lab}</td><td class="r b">${fmt(val)}</td><td class="r mut">${fmt(med)}</td><td style="width:44%;white-space:normal">${ok ? `<div class="rvb"><i style="left:${rank * 100}%"></i></div>` : ""}
      <div class="small ${good == null ? "mut" : good >= 0.66 ? "up" : good <= 0.33 ? "down" : "mut"}" style="margin-top:6px">${!ok ? "–" : dir < 0 ? (rank <= 0.5 ? `lebih murah dari ${num((1 - rank) * 100)}% saham sektor` : `lebih mahal dari ${num(rank * 100)}% saham sektor`) : (rank >= 0.5 ? `lebih tinggi dari ${num(rank * 100)}% saham sektor` : `lebih rendah dari ${num((1 - rank) * 100)}% saham sektor`)}</div></td></tr>`;
  };
  const top = peers.slice().sort((a, b) => (items[b.ticker].mcap || 0) - (items[a.ticker].mcap || 0)).slice(0, 12);
  if (!top.some((x) => x.ticker === s.ticker)) top.push(s);
  return `<div class="grid g21"><div class="stack">
    ${rtPanel(s, f.rt)}
    <div class="panel"><h3>Laba Rugi Tahunan <span class="fn">${cur === "IDR" ? "rupiah" : "mata uang laporan: " + esc(cur)} · sumber: ${esc((S.fund && S.fund.source) || "Yahoo Finance")}</span></h3><div class="pb">
      ${yrs.length ? `<div class="tw"><table><thead><tr><th>Tahun</th><th class="r">Pendapatan</th><th style="width:16%"></th><th class="r">YoY</th><th class="r">Laba bersih</th><th style="width:16%"></th><th class="r">YoY</th><th class="r">Margin</th></tr></thead><tbody>
        ${yrs.map((q, i) => { const p = yrs[i - 1] || {}, gr = g(q.rev, p.rev), gn = g(q.ni, p.ni); return `<tr><td class="b">${q.y}</td><td class="r">${big(q.rev, cur)}</td><td><div class="ybar"><i style="width:${Math.abs(q.rev || 0) / mxR * 100}%;background:${COL.s2}"></i></div></td><td class="r ${cls(gr)}">${gr == null ? "–" : pct(gr, 0)}</td>
          <td class="r ${q.ni < 0 ? "down" : ""}">${big(q.ni, cur)}</td><td><div class="ybar"><i style="width:${Math.abs(q.ni || 0) / mxN * 100}%;background:${q.ni < 0 ? COL.down : COL.up}"></i></div></td><td class="r ${cls(gn)}">${gn == null ? "–" : pct(gn, 0)}</td><td class="r">${q.rev > 0 && q.ni != null ? pr(q.ni / q.rev) : "–"}</td></tr>`; }).join("")}</tbody></table></div>`
        : `<span class="mut">Laporan tahunan tidak tersedia di Yahoo untuk saham ini.</span>`}</div></div>
    <div class="grid g2">
      <div class="panel"><h3>Valuasi</h3><div class="pb"><dl class="kv small"><dt>Kapitalisasi pasar</dt><dd>${big(f.mcap)}</dd><dt>PER (12 bln terakhir)</dt><dd>${xr(f.pe)}</dd><dt>PER proyeksi</dt><dd>${xr(f.fpe)}</dd><dt>PBV</dt><dd>${xr(f.pbv, 2)}</dd>
        <dt>Harga / penjualan</dt><dd>${xr(f.ps, 2)}</dd><dt>EV / EBITDA</dt><dd>${xr(evEbitda(f) || f.ev_ebitda)}</dd><dt>EPS / nilai buku per saham</dt><dd>${f.eps == null ? "–" : num(f.eps, 1)} / ${f.bvps == null ? "–" : num(f.bvps, 1)}</dd></dl></div></div>
      <div class="panel"><h3>Profitabilitas</h3><div class="pb"><dl class="kv small"><dt>ROE</dt><dd>${pr(f.roe)}</dd><dt>ROA</dt><dd>${pr(f.roa)}</dd><dt>Margin kotor</dt><dd>${pr(f.gpm)}</dd><dt>Margin operasi</dt><dd>${pr(f.opm)}</dd><dt>Margin laba bersih</dt><dd>${pr(f.npm)}</dd>
        <dt>Pendapatan 12 bln</dt><dd>${big(f.rev, cur)}</dd><dt>Laba bersih 12 bln</dt><dd>${big(f.ni, cur)}</dd></dl></div></div>
      <div class="panel"><h3>Pertumbuhan & Neraca</h3><div class="pb"><dl class="kv small"><dt>Pertumbuhan pendapatan (YoY)</dt><dd class="${cls(f.rev_g)}">${f.rev_g == null ? "–" : pct(f.rev_g)}</dd><dt>Pertumbuhan laba (YoY)</dt><dd class="${cls(f.eps_g)}">${f.eps_g == null ? "–" : pct(f.eps_g)}</dd>
        <dt>Utang / ekuitas (DER)</dt><dd>${xr(f.der, 2)}</dd><dt>Rasio lancar</dt><dd>${xr(f.cr, 2)}</dd><dt>Beta</dt><dd>${f.beta == null ? "–" : num(f.beta, 2)}</dd></dl></div></div>
      <div class="panel"><h3>Dividen</h3><div class="pb"><dl class="kv small"><dt>Dividen per saham (setahun)</dt><dd>${f.dps ? "Rp" + num(f.dps, f.dps < 100 ? 1 : 0) : "–"}</dd><dt>Dividend yield</dt><dd>${pr(y)}</dd><dt>Payout ratio</dt><dd>${f.payout != null && f.payout >= 0 && f.payout < 3 ? pr(f.payout, 0) : "–"}</dd><dt>Ex-date terakhir</dt><dd>${esc(f.exdiv || "–")}</dd></dl></div></div>
    </div>
  </div><div class="stack">
    <div class="panel"><h3>Valuasi Relatif <span class="fn">vs ${peers.length} saham ${esc(s.sector)}</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Metrik</th><th class="r">${s.ticker}</th><th class="r">Median</th><th>Posisi di sektor</th></tr></thead><tbody>${rv.map(rvRow).join("")}</tbody></table></div>
      <div class="note">Titik = posisi ${s.ticker} di antara saham sektornya (kiri = paling rendah, garis tengah = median). Murah belum tentu bagus: bandingkan dengan ROE dan pertumbuhannya.</div></div></div>
    <div class="panel"><h3>Pembanding Sektor <span class="fn">12 kapitalisasi terbesar</span></h3><div class="pb"><div class="tw"><table><thead><tr><th>Ticker</th><th class="r">Kap.</th><th class="r">PER</th><th class="r">PBV</th><th class="r">ROE</th><th class="r">Yield</th><th class="r">Skor</th></tr></thead><tbody>
      ${top.map((x) => { const q = items[x.ticker] || {}; return `<tr data-t="${x.ticker}" class="${x.ticker === s.ticker ? "hl" : ""}"><td class="tk">${x.ticker}</td><td class="r">${big(q.mcap).replace("Rp", "")}</td><td class="r">${xr(q.pe)}</td><td class="r">${xr(q.pbv, 2)}</td><td class="r">${pr(q.roe)}</td><td class="r">${pr(dyield(x, q))}</td><td class="r" style="color:${scoreColor(x.scores.composite)}">${num(x.scores.composite)}</td></tr>`; }).join("")}</tbody></table></div></div></div>
    ${modelBox(s)}
  </div></div>`;
}
function tabCn(s) {
  const news = S.d.news.filter((x) => x.tickers.includes(s.ticker));
  return `<div class="grid g21"><div class="panel"><h3>Berita ${s.ticker} <span class="fn">${news.length} berita · 14 hari terakhir</span></h3><div class="pb">${news.slice(0, 40).map(newsItem).join("") || `<span class="mut">Tidak ada berita yang menyebut ${s.ticker} dalam 14 hari terakhir.</span>`}</div></div>
    <div class="stack"><div class="panel"><h3>Sentimen</h3><div class="pb"><dl class="kv small"><dt>Skor sentimen (0–100)</dt><dd style="color:${scoreColor(s.scores.sentiment)}">${num(s.scores.sentiment)}</dd><dt>Jumlah berita</dt><dd>${s.sent.n || 0}</dd><dt>Positif / negatif</dt><dd><span class="up">${s.sent.pos || 0}</span> / <span class="down">${s.sent.neg || 0}</span></dd></dl>
      <div class="note">Sentimen dinilai otomatis dari judul berita (${esc(S.d.sentiment.method || "leksikon")}); bobotnya ${Math.round((S.d.config.weights.sentiment || 0) * 100)}% di skor komposit.</div></div></div>${modelBox(s)}</div></div>`;
}

/* ================= DCF / VALUASI HARGA WAJAR (tab di halaman saham) ================= */
const quant = (a, q) => { const v = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); if (!v.length) return null; const i = (v.length - 1) * q, lo = Math.floor(i); return v[lo] + (v[Math.min(v.length - 1, lo + 1)] - v[lo]) * (i - lo); };
const fxOf = (cur) => { if (!cur || cur === "IDR") return 1; if (cur !== "USD") return null; const m = (S.d.market.macro || []).find((x) => x.name === "USDIDR"); return m && m.last > 1000 ? m.last : null; };
const netDebt = (f) => { const fx = fxOf(f.cur); return fx == null || (f.debt == null && f.cash == null) ? null : ((f.debt || 0) - (f.cash || 0)) * fx; };          // rupiah
const evEbitda = (f) => { const fx = fxOf(f.cur), nd = netDebt(f); return fx && nd != null && f.mcap > 0 && f.ebitda > 0 ? (f.mcap + nd) / (f.ebitda * fx) : null; };
function valAssump(s, f) {
  const g0 = store.get("val", {}), per = store.get("valg", {});
  const ys = (f.years || []).filter((q) => q.rev > 0);
  let g = 0.08;
  if (ys.length >= 2) { const n = ys[ys.length - 1].y - ys[0].y; if (n > 0) g = Math.pow(ys[ys.length - 1].rev / ys[0].rev, 1 / n) - 1; }
  g = Math.max(0.02, Math.min(0.15, g));
  const cc = store.get("valcoe", {})[s.ticker], cw = store.get("valw", {})[s.ticker];
  return { w: cw ?? g0.w ?? 0.11, tg: g0.tg ?? 0.04, coe: cc ?? g0.coe ?? 0.13, g: per[s.ticker] ?? Math.round(g * 100) / 100, gAuto: per[s.ticker] == null, capm: cc != null || cw != null };
}
function valuation(s, f, a) {
  const items = (S.fund && S.fund.items) || {}, peers = S.d.stocks.filter((x) => x.sector === s.sector && items[x.ticker]).map((x) => items[x.ticker]);
  const fin = s.sector === "Financials", fx = fxOf(f.cur), nd = netDebt(f), sh = f.shares, px = s.last, out = [];
  // --- DCF: arus kas bebas 5 tahun + nilai terminal, dikurangi utang bersih
  const hist = (f.years || []).map((q) => q.fcf).filter((v) => v != null).slice(-3);
  const base = hist.length ? hist.reduce((x, y) => x + y, 0) / hist.length : f.fcf;
  const dcf = (w, g, tg) => { if (w - tg < 0.02) return null; let c = base * fx, pv = 0; const rows = [];
    for (let i = 1; i <= 5; i++) { c *= 1 + g; const p = c / Math.pow(1 + w, i); pv += p; rows.push({ i, c, p }); }
    const tv = (c * (1 + tg)) / (w - tg), ptv = tv / Math.pow(1 + w, 5);
    return { rows, tv, ptv, ev: pv + ptv, eq: pv + ptv - (nd || 0), v: (pv + ptv - (nd || 0)) / sh }; };
  let dcfD = null, dcfWhy = null;
  if (fin) dcfWhy = "tidak cocok untuk bank & keuangan (arus kas dan utangnya bagian dari bisnis)";
  else if (fx == null) dcfWhy = "mata uang laporan " + f.cur + " belum didukung";
  else if (!sh) dcfWhy = "jumlah saham tidak tersedia";
  else if (base == null) dcfWhy = "data arus kas bebas tidak tersedia";
  else if (base <= 0) dcfWhy = "arus kas bebas rata-rata negatif, DCF tidak bermakna";
  else { dcfD = dcf(a.w, a.g, a.tg); const lo = dcf(a.w + 0.01, Math.max(0, a.g - 0.02), a.tg), hi = dcf(a.w - 0.01, a.g + 0.02, a.tg);
    if (dcfD) out.push({ k: "dcf", lab: "DCF (arus kas bebas)", mid: dcfD.v, lo: lo ? lo.v : dcfD.v, hi: hi ? hi.v : dcfD.v, note: `WACC ${pr(a.w)} · tumbuh ${pr(a.g)} · terminal ${pr(a.tg)}; rentang = WACC ±1%, tumbuh ±2%` }); }
  // --- kelipatan sektor: median, rentang = kuartil 25–75
  const mult = (k, lab, own, vals, fair, unit, cap) => {
    const v = vals.filter((x) => x != null && isFinite(x) && x > 0 && x <= cap);
    if (!(own > 0) || v.length < 4) return;
    const q = [quant(v, 0.25), quant(v, 0.5), quant(v, 0.75)].map(fair);
    out.push({ k, lab, mid: q[1], lo: Math.min(q[0], q[2]), hi: Math.max(q[0], q[2]), note: `${unit} ${s.ticker} ${xr(own, 2)} · median sektor ${xr(quant(v, 0.5), 2)} (${v.length} saham)` });
  };
  if (!fin && fx && sh && nd != null) mult("ev", "EV/EBITDA sektor", evEbitda(f), peers.map(evEbitda), (m) => (m * f.ebitda * fx - nd) / sh, "EV/EBITDA", 60);
  mult("per", "PER sektor", f.pe, peers.map((x) => x.pe), (m) => (px * m) / f.pe, "PER", 100);
  mult("pbv", "PBV sektor", f.pbv, peers.map((x) => x.pbv), (m) => (px * m) / f.pbv, "PBV", 30);
  // --- PBV wajar dari ROE (Gordon): PBV* = (ROE − g) / (biaya ekuitas − g)
  if (f.pbv > 0 && f.roe != null && f.roe > a.tg && a.coe - a.tg >= 0.02) {
    const j = (r) => (px * ((f.roe - a.tg) / (r - a.tg))) / f.pbv;
    out.push({ k: "roe", lab: "PBV wajar dari ROE", mid: j(a.coe), lo: j(a.coe + 0.01), hi: a.coe - 0.01 - a.tg >= 0.02 ? j(a.coe - 0.01) : j(a.coe), note: `ROE ${pr(f.roe)} · biaya ekuitas ${pr(a.coe)} · tumbuh ${pr(a.tg)} → PBV wajar ${xr((f.roe - a.tg) / (a.coe - a.tg), 2)}` });
  }
  // --- residual income (EBO): nilai buku + laba di atas biaya ekuitas, ROE memudar ke biaya ekuitas dalam 10 tahun
  if (f.bvps > 0 && f.roe != null) {
    const r0 = resInc(f, a.coe), rl = resInc(f, a.coe + 0.01), rh = resInc(f, a.coe - 0.01);
    if (r0 != null && r0 > 0) out.push({ k: "ri", lab: "Residual income", mid: r0, lo: Math.min(rl, rh), hi: Math.max(rl, rh), note: `nilai buku ${num(f.bvps, 0)} + laba di atas biaya ekuitas ${pr(a.coe)}; ROE ${pr(f.roe)} memudar ke ${pr(a.coe)} dalam 10 thn; rentang = biaya ekuitas ±1%` });
  }
  const mids = out.map((m) => m.mid).filter((v) => v > 0);
  return { out, fair: mids.length ? median(mids) : null, dcfD, dcfWhy, base, fx, nd, fin, dcf: dcfD ? dcf : null };
}
/* ---- metode valuasi lanjutan: residual income, reverse DCF, EPV, Beneish M-score ---- */
function resInc(f, r, years = 10) {        // Edwards-Bell-Ohlson: nilai buku + laba di atas biaya modal; ROE memudar ke biaya modal dalam 10 tahun
  const bv0 = f.bvps, roe0 = f.roe, po = f.payout != null && f.payout >= 0 && f.payout < 0.95 ? f.payout : 0.35;
  if (!(bv0 > 0) || roe0 == null || !isFinite(roe0)) return null;
  let bv = bv0, v = bv0;
  for (let t = 1; t <= years; t++) { const roe = roe0 + (r - roe0) * (t / years); v += ((roe - r) * bv) / Math.pow(1 + r, t); bv *= 1 + roe * (1 - po); }
  return v;
}
function revGrowth(fs, f) {                 // pertumbuhan pendapatan historis (CAGR tahunan)
  const A = fs && fs.a; if (A && A.rev) { const ix = A.p.map((_, i) => i).filter((i) => A.rev[i] > 0); if (ix.length >= 2) { const y = +A.p[ix[ix.length - 1]] - +A.p[ix[0]]; if (y > 0) return { g: Math.pow(A.rev[ix[ix.length - 1]] / A.rev[ix[0]], 1 / y) - 1, from: A.p[ix[0]], to: A.p[ix[ix.length - 1]] }; } }
  return f.rev_g != null ? { g: f.rev_g, from: null, to: "12 bln" } : null;
}
function reverseDcf(s, f, a, V) {
  const out = {};
  if (V.dcf) {
    const fn = (g) => { const r = V.dcf(a.w, g, a.tg); return r ? r.v : null; };
    let lo = -0.3, hi = 0.6;
    if (fn(lo) > s.last) out.g = { v: lo, edge: "<" }; else if (fn(hi) < s.last) out.g = { v: hi, edge: ">" };
    else { for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (fn(m) < s.last) lo = m; else hi = m; } out.g = { v: (lo + hi) / 2 }; }
  }
  if (f.pbv > 0 && Math.abs(f.pbv - 1) > 0.05 && f.roe != null) {          // dari PBV (Gordon): g = (biaya ekuitas × PBV − ROE) / (PBV − 1)
    const g = (a.coe * f.pbv - f.roe) / (f.pbv - 1);
    if (isFinite(g) && g < a.coe) out.gb = g;
  }
  return out;
}
function epv(s, f, fs, a) {
  const A = fs && fs.a, fx = fxOf(f.cur); if (!A || !fx || !f.shares) return null;
  const last3 = (k) => (A[k] || []).slice(-3).filter((v) => v != null);
  const avg = (x) => (x.length ? x.reduce((p, q) => p + q, 0) / x.length : null);
  if (s.sector === "Financials") { const ni = avg(last3("ni")); if (ni == null) return null; return { v: (ni * fx) / a.coe / f.shares, how: `laba bersih rata-rata 3 thn ${big(ni, f.cur)} ÷ biaya ekuitas ${pr(a.coe)}` }; }
  const op = avg(last3("op")), pbt = last3("pbt"), tax = last3("tax");
  if (op == null) return null;
  let tr = pbt.length && tax.length ? tax.reduce((p, q) => p + q, 0) / pbt.reduce((p, q) => p + q, 0) : 0.22;
  tr = isFinite(tr) ? Math.max(0.1, Math.min(0.35, tr)) : 0.22;
  const nd = netDebt(f) || 0, firm = (op * (1 - tr) * fx) / a.w;
  return { v: (firm - nd) / f.shares, how: `laba operasi rata-rata 3 thn ${big(op, f.cur)} × (1 − pajak ${pr(tr, 0)}) ÷ WACC ${pr(a.w)}, dikurangi utang bersih` };
}
const BENEISH = [["DSRI", "Piutang ÷ penjualan", 0.92, "piutang tumbuh lebih cepat dari penjualan"], ["GMI", "Penurunan margin kotor", 0.528, "margin kotor memburuk"],
  ["AQI", "Kualitas aset", 0.404, "porsi aset 'lunak' (bukan aset lancar/tetap) naik"], ["SGI", "Pertumbuhan penjualan", 0.892, "penjualan tumbuh cepat (tekanan menjaga angka)"],
  ["DEPI", "Perlambatan penyusutan", 0.115, "tarif penyusutan diperlambat"], ["SGAI", "Beban umum ÷ penjualan", -0.172, "beban umum naik relatif penjualan"],
  ["TATA", "Akrual (laba − kas operasi) ÷ aset", 4.679, "laba jauh di atas kas operasi"], ["LVGI", "Kenaikan leverage", -0.327, "utang naik relatif aset"]];
function beneish(fs, i) {                    // M-score 8 variabel (Beneish 1999) untuk tahun i vs i−1
  const A = fs && fs.a; if (!A || i < 1) return null;
  const g = (k, j) => (A[k] ? A[k][j] : null), ok = (...x) => x.every((v) => v != null && isFinite(v));
  const r = (x, y) => (ok(x, y) && y !== 0 ? x / y : null);
  const gm = (j) => { const rv = g("rev", j), gp = g("gp", j) ?? (ok(rv, g("cogs", j)) ? rv - g("cogs", j) : null); return r(gp, rv); };
  const soft = (j) => (ok(g("ca", j), g("ppe", j), g("ta", j)) && g("ta", j) > 0 ? 1 - (g("ca", j) + g("ppe", j)) / g("ta", j) : null);
  const depr = (j) => { const d = g("dep", j) ?? g("da", j), p = g("ppe", j); return ok(d, p) && d + p > 0 ? d / (d + p) : null; };
  const lev = (j) => (ok(g("cl", j), g("ta", j)) && g("ta", j) > 0 ? (g("cl", j) + (g("ltd", j) || 0)) / g("ta", j) : null);
  const v = { DSRI: r(r(g("rec", i), g("rev", i)), r(g("rec", i - 1), g("rev", i - 1))), GMI: r(gm(i - 1), gm(i)), AQI: r(soft(i), soft(i - 1)), SGI: r(g("rev", i), g("rev", i - 1)),
    DEPI: r(depr(i - 1), depr(i)), SGAI: r(r(g("sga", i), g("rev", i)), r(g("sga", i - 1), g("rev", i - 1))),
    TATA: ok(g("ni", i), g("ocf", i), g("ta", i)) && g("ta", i) > 0 ? (g("ni", i) - g("ocf", i)) / g("ta", i) : null, LVGI: r(lev(i), lev(i - 1)) };
  if (v.TATA == null || v.SGI == null) return null;
  const neutral = [];
  let m = -4.84;
  BENEISH.forEach(([k, , w]) => { let x = v[k]; if (x == null || !isFinite(x) || (k !== "TATA" && (x <= 0 || x > 20)) || (k === "TATA" && Math.abs(x) > 2)) { neutral.push(k); x = k === "TATA" ? 0 : 1; v[k] = null; } m += w * x; });
  return { m, v, neutral, y: A.p[i], y0: A.p[i - 1] };
}
function benBlock(s, fs) {
  if (s.sector === "Financials") return `<span class="mut small">Beneish M-score tidak berlaku untuk bank dan lembaga keuangan (struktur laporannya berbeda).</span>`;
  const A = fs && fs.a; if (!A) return `<span class="mut small">Tidak ada data tahunan.</span>`;
  const rows = []; for (let i = A.p.length - 1; i >= 1 && rows.length < 3; i--) { const b = beneish(fs, i); if (b) rows.push(b); }
  if (!rows.length) return `<span class="mut small">Data laporan tidak cukup untuk menghitung M-score (butuh minimal penjualan, laba, kas operasi, dan total aset dua tahun).</span>`;
  const b = rows[0], lvl = b.m > -1.78 ? ["down", "Berisiko — pola angkanya mirip perusahaan yang pernah memanipulasi laporan"] : b.m > -2.22 ? ["amb", "Perlu dicermati — di zona abu-abu"] : ["up", "Aman — tidak ada pola manipulasi yang menonjol"];
  const flags = BENEISH.filter(([k]) => b.v[k] != null && ((k === "TATA" && b.v[k] > 0.05) || (k !== "TATA" && k !== "SGAI" && k !== "LVGI" && b.v[k] > 1.2)));
  return `<div class="tiles" style="margin-bottom:8px">${rows.map((x) => `<div class="tile"><div class="l">M-score ${x.y}</div><div class="v ${x.m > -1.78 ? "down" : x.m > -2.22 ? "amb" : "up"}">${num(x.m, 2)}</div></div>`).join("")}</div>
    <div class="${lvl[0]} b" style="margin-bottom:6px">${lvl[1]}</div>
    <div class="tw"><table><thead><tr><th>Komponen (${b.y} vs ${b.y0})</th><th class="r">Nilai</th><th class="r">Normal</th></tr></thead><tbody>
      ${BENEISH.map(([k, lab]) => { const x = b.v[k], bad = x != null && ((k === "TATA" && x > 0.05) || (!["TATA", "SGAI", "LVGI"].includes(k) && x > 1.2));
        return `<tr><td>${lab} <span class="mut small">${k}</span></td><td class="r ${bad ? "down b" : ""}">${x == null ? `<span class="mut">netral</span>` : num(x, k === "TATA" ? 3 : 2)}</td><td class="r mut">${k === "TATA" ? "≤ 0,03" : "≈ 1,0"}</td></tr>`; }).join("")}</tbody></table></div>
    ${flags.length ? `<div class="note">Yang menonjol: ${flags.map(([, , , why]) => why).join("; ")}.</div>` : ""}
    <div class="note">M-score Beneish (1999): di atas −1,78 = pola mirip perusahaan yang terbukti memanipulasi laporan; di bawah −2,22 = aman. Ini saringan statistik, bukan tuduhan — pertumbuhan cepat yang sehat juga bisa menaikkan skor.${b.neutral.length ? ` Komponen tanpa data dianggap netral: ${b.neutral.join(", ")}.` : ""}</div>`;
}
function valExtra(s, f, fs, a, V) {
  const px = s.last, rv = reverseDcf(s, f, a, V), hg = revGrowth(fs, f), E = fs ? epv(s, f, fs, a) : null;
  const gtxt = (o) => (o.edge === "<" ? "di bawah −30%" : o.edge === ">" ? "di atas 60%" : pr(o.v, 1));
  const cmpG = (g) => (hg && g != null ? (g > hg.g + 0.05 ? ["down", "jauh lebih tinggi dari histori — harga sudah memasukkan pertumbuhan yang optimistis"] : g < hg.g - 0.05 ? ["up", "lebih rendah dari histori — pasar pesimis; ada ruang kalau tren historis berlanjut"] : ["amb", "sejalan dengan histori"]) : null);
  const c1 = rv.g ? cmpG(rv.g.v) : null, c2 = rv.gb != null ? cmpG(rv.gb) : null;
  return `<div class="panel"><h3>Pertumbuhan yang Sudah Dihargai Pasar <span class="fn">reverse DCF — tanpa menebak pertumbuhan</span></h3><div class="pb">
      <dl class="kv small">${rv.g ? `<dt>Arus kas bebas harus tumbuh</dt><dd class="b">${gtxt(rv.g)} per tahun selama 5 tahun</dd>` : ""}
        ${rv.gb != null ? `<dt>Dari PBV ${xr(f.pbv, 2)} & ROE ${pr(f.roe)}</dt><dd class="b">laba harus tumbuh ${pr(rv.gb, 1)} per tahun selamanya</dd>` : ""}
        <dt>Pertumbuhan pendapatan historis</dt><dd>${hg ? pr(hg.g, 1) + (hg.from ? ` per tahun (${hg.from}–${hg.to})` : " (12 bulan terakhir)") : "–"}</dd></dl>
      ${c1 ? `<div class="${c1[0]}" style="margin-top:6px">Reverse DCF: ${c1[1]}.</div>` : ""}${c2 && !c1 ? `<div class="${c2[0]}" style="margin-top:6px">Dari PBV: ${c2[1]}.</div>` : ""}
      ${!rv.g && rv.gb == null ? `<span class="mut small">Tidak bisa dihitung (arus kas bebas negatif / data PBV-ROE tidak ada).</span>` : ""}
      <div class="note">Dibalik dari DCF: dicari pertumbuhan yang membuat nilai DCF tepat sama dengan harga ${num(px)} (WACC ${pr(a.w)}, terminal ${pr(a.tg)}). Versi PBV memakai rumus Gordon dengan biaya ekuitas ${pr(a.coe)}.</div></div></div>
    <div class="panel"><h3>Nilai Tanpa Pertumbuhan <span class="fn">Earnings Power Value (Greenwald)</span></h3><div class="pb">
      ${E && E.v > 0 ? `<div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">EPV per saham</div><div class="v">${num(E.v)}</div></div><div class="tile"><div class="l">Harga sekarang</div><div class="v">${num(px)}</div></div>
          <div class="tile"><div class="l">${px >= E.v ? "Premi untuk pertumbuhan" : "Diskon dari nilai tanpa tumbuh"}</div><div class="v ${px >= E.v ? "amb" : "up"}">${pr(Math.abs(px / E.v - 1), 0)}</div></div></div>
        <div class="small">${px >= E.v ? `Dari harga ${num(px)}, sekitar <b>${pr(1 - E.v / px, 0)}</b> adalah bayaran untuk pertumbuhan masa depan; sisanya ditopang laba yang sudah ada.` : `Harga di bawah nilai laba yang sudah ada — murah, atau pasar ragu laba ini bisa bertahan.`}</div>`
        : E ? `<span class="mut small">Laba operasi rata-rata negatif / utang bersih melebihi nilainya — EPV tidak bermakna.</span>` : `<span class="mut small">Butuh laporan keuangan tahunan (tab FS) — belum tersedia untuk saham ini.</span>`}
      ${E ? `<div class="note">${esc(E.how)}. EPV menganggap laba sekarang bertahan selamanya tanpa tumbuh.</div>` : ""}</div></div>`;
}

function tabVal(s, f, fs) {
  if (!f) return `<div class="grid g21"><div class="stack">${noFund(s)}</div><div class="stack">${modelBox(s)}</div></div>`;
  const a = valAssump(s, f), V = valuation(s, f, a), px = s.last, cur = f.cur || "IDR";
  const up = V.fair ? V.fair / px - 1 : null;
  const all = V.out.flatMap((m) => [m.lo, m.hi, m.mid]).concat(px).filter((v) => v > 0);
  const mn = Math.min(...all) * 0.85, mx = Math.max(...all) * 1.08, pos = (v) => Math.max(0, Math.min(100, ((Math.max(v, mn) - mn) / (mx - mn)) * 100));
  const verdict = up == null ? ["mut", "Belum bisa dihitung"] : up > 0.2 ? ["up", "Harga di bawah perkiraan wajar"] : up < -0.2 ? ["down", "Harga di atas perkiraan wajar"] : ["amb", "Harga di sekitar perkiraan wajar"];
  const D = V.dcfD;
  const sens = D ? [-0.02, -0.01, 0, 0.01, 0.02].map((dw) => [a.w + dw, [-0.01, 0, 0.01].map((dt) => { const r = V.dcf(a.w + dw, a.g, a.tg + dt); return r ? r.v : null; })]) : [];
  const inp = (id, lab, v) => `<label>${lab}<input id="v-${id}" type="number" step="0.5" min="0" max="40" value="${Math.round(v * 1000) / 10}"></label>`;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Perkiraan Harga Wajar <span class="fn">per saham, rupiah · bukan target harga</span></h3><div class="pb">
      <div class="tiles" style="margin-bottom:10px">
        <div class="tile"><div class="l">Harga sekarang</div><div class="v">${num(px)}</div></div>
        <div class="tile"><div class="l">Perkiraan wajar (median ${V.out.length} metode)</div><div class="v amb">${V.fair ? num(V.fair) : "–"}</div></div>
        <div class="tile"><div class="l">Selisih ke harga wajar</div><div class="v ${cls(up)}">${up == null ? "–" : pct(up, 0)}</div></div>
        <div class="tile"><div class="l">Kesimpulan kasar</div><div class="v ${verdict[0]}" style="font-size:12px;line-height:1.3">${verdict[1]}</div></div></div>
      ${V.out.length ? `<div class="ff">${V.out.map((m) => `<div class="ffr"><span class="ffl">${m.lab}</span>
        <div class="fft"><i class="bar" style="left:${pos(m.lo)}%;width:${Math.max(0.6, pos(m.hi) - pos(m.lo))}%"></i>${m.mid > 0 ? `<i class="mid" style="left:${pos(m.mid)}%"></i>` : ""}<i class="px" style="left:${pos(px)}%"></i></div>
        <span class="ffv"><b>${m.mid > 0 ? num(m.mid) : "negatif"}</b> <span class="mut">${num(Math.max(0, m.lo))}–${num(Math.max(0, m.hi))}</span></span>
        <span class="ffu ${cls(m.mid / px - 1)}">${m.mid > 0 ? pct(m.mid / px - 1, 0) : ""}</span></div>
        <div class="ffn">${esc(m.note)}</div>`).join("")}
        <div class="ffr"><span class="ffl"></span><div class="ffk"><span><i class="px"></i> harga sekarang ${num(px)}</span><span><i class="mid"></i> nilai tengah</span><span><i class="bar"></i> rentang</span></div></div></div>`
        : `<div class="callout">Tidak ada metode yang bisa dihitung untuk ${s.ticker} (data laba, arus kas, atau pembanding sektor tidak cukup).</div>`}
      ${V.dcfWhy ? `<div class="note">DCF tidak dihitung: ${esc(V.dcfWhy)}.</div>` : ""}
    </div></div>
    ${D ? `<div class="panel"><h3>Rincian DCF <span class="fn">arus kas bebas awal = rata-rata ${Math.min(3, (f.years || []).filter((q) => q.fcf != null).length) || 1} tahun terakhir: ${big(V.base, cur)}${cur !== "IDR" ? " · kurs " + num(V.fx) : ""}</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Tahun ke</th>${D.rows.map((r) => `<th class="r">${r.i}</th>`).join("")}<th class="r">Terminal</th></tr></thead><tbody>
        <tr><td>Arus kas bebas</td>${D.rows.map((r) => `<td class="r">${big(r.c).replace("Rp", "")}</td>`).join("")}<td class="r">${big(D.tv).replace("Rp", "")}</td></tr>
        <tr><td>Nilai sekarang</td>${D.rows.map((r) => `<td class="r">${big(r.p).replace("Rp", "")}</td>`).join("")}<td class="r">${big(D.ptv).replace("Rp", "")}</td></tr></tbody></table></div>
      <dl class="kv small" style="margin-top:8px"><dt>Nilai perusahaan (EV)</dt><dd>${big(D.ev)}</dd><dt>Utang bersih (utang − kas)</dt><dd>${V.nd == null ? "tidak tersedia, dianggap 0" : big(V.nd)}</dd><dt>Nilai ekuitas</dt><dd>${big(D.eq)}</dd>
        <dt>Jumlah saham</dt><dd>${num(f.shares / 1e9, 2)} miliar</dd><dt>Harga wajar DCF per saham</dt><dd class="amb b">${D.v > 0 ? num(D.v) : "negatif"}</dd><dt>Porsi nilai terminal</dt><dd>${pr(D.ptv / D.ev, 0)} dari EV</dd></dl>
      <h4 style="margin:12px 0 4px">Sensitivitas harga wajar DCF</h4>
      <div class="tw"><table><thead><tr><th>WACC \\ tumbuh terminal</th>${[-0.01, 0, 0.01].map((dt) => `<th class="r">${pr(a.tg + dt)}</th>`).join("")}</tr></thead><tbody>
        ${sens.map(([w, vs]) => `<tr class="${Math.abs(w - a.w) < 1e-9 ? "hl" : ""}"><td>${pr(w)}</td>${vs.map((v) => `<td class="r ${v == null ? "mut" : cls(v / px - 1)}">${v == null ? "–" : v > 0 ? num(v) : "negatif"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="note">Hijau = di atas harga sekarang, merah = di bawah. Kalau hasilnya berubah jauh hanya karena WACC bergeser 1%, anggap angka DCF-nya kasar.</div>
      <h4 style="margin:14px 0 4px">Permukaan Harga Wajar 3D <span class="mut small" style="font-weight:400">WACC × pertumbuhan 5 tahun · seret untuk memutar</span></h4>
      <div id="dcf3d" class="p3d sm"></div>
      <div class="note">Tiap titik di permukaan = harga wajar DCF untuk satu pasangan WACC dan pertumbuhan 5 tahun (pertumbuhan terminal tetap ${pr(a.tg)}). Bidang putih tipis = harga sekarang ${num(px)}: bagian permukaan <span class="up">di atasnya</span> berarti harga wajar &gt; harga pasar. Garis potongnya = kombinasi asumsi yang membuat harga sekarang "pas". ◆ merah = asumsi yang sedang dipakai.</div>
    </div></div>` : ""}
    ${valExtra(s, f, fs, a, V)}
  </div><div class="stack">
    <div class="panel"><h3>Asumsi <span class="fn">ubah lalu tekan Enter</span></h3><div class="pb">
      <div class="form">${inp("w", "WACC / tingkat diskonto (%)", a.w)}${inp("g", `Pertumbuhan 5 tahun (%)${a.gAuto ? " · otomatis" : ""}`, a.g)}${inp("tg", "Pertumbuhan terminal (%)", a.tg)}${inp("coe", "Biaya ekuitas, untuk PBV-ROE & residual income (%)", a.coe)}</div>
      ${a.capm ? `<div class="callout" style="margin-top:8px">Biaya ekuitas${store.get("valw", {})[s.ticker] != null ? " & WACC" : ""} ${s.ticker} diambil dari tab <b data-dtab="capm" style="cursor:pointer">CAPM ▸</b>. Ubah angkanya di sini untuk menimpa.</div>` : ""}
      <div style="margin-top:10px"><button class="btn" id="v-reset">Kembalikan ke bawaan</button></div>
      <p class="note">Bawaan: WACC 11%, terminal 4%, biaya ekuitas 13%. Pertumbuhan 5 tahun diambil dari rata-rata pertumbuhan pendapatan historis (dibatasi 2–15%). WACC, terminal, dan biaya ekuitas berlaku untuk semua saham; pertumbuhan disimpan per saham, di browser ini.</p></div></div>
    <div class="panel"><h3>Data yang Dipakai <span class="fn">${esc((S.fund && S.fund.source) || "Yahoo Finance")}${cur !== "IDR" ? " · laporan dalam " + esc(cur) : ""}</span></h3><div class="pb"><dl class="kv small">
      <dt>Arus kas bebas 12 bln</dt><dd>${big(f.fcf, cur)}</dd><dt>Arus kas bebas per tahun</dt><dd>${(f.years || []).filter((q) => q.fcf != null).map((q) => `${String(q.y).slice(2)}: ${big(q.fcf, cur).replace(/^Rp|^[A-Z]{3} /, "")}`).join(" · ") || "–"}</dd>
      <dt>EBITDA 12 bln</dt><dd>${big(f.ebitda, cur)}</dd><dt>Utang / kas</dt><dd>${big(f.debt, cur)} / ${big(f.cash, cur)}</dd><dt>EV/EBITDA sekarang</dt><dd>${xr(evEbitda(f))}</dd><dt>PER / PBV sekarang</dt><dd>${xr(f.pe)} / ${xr(f.pbv, 2)}</dd><dt>ROE</dt><dd>${pr(f.roe)}</dd><dt>Data per</dt><dd>${esc(f.t || "–")}</dd></dl></div></div>
    <div class="callout">Ini hitungan otomatis dari data Yahoo dengan asumsi seragam, bukan riset emiten. Hasilnya sangat peka terhadap asumsi, data bisa salah atau telat, dan "murah" bisa berarti pasar melihat masalah yang tidak tertangkap angka. Pakai sebagai pembanding, bukan sinyal beli; sinyal model tetap dari momentum + akumulasi inflow.</div>
    ${modelBox(s)}
  </div></div>`;
}

/* ================= F10 EQS (screener bebas) ================= */
const fnd = (s) => ((S.fund && S.fund.items) || {})[s.ticker];
const pos0 = (v) => (v != null && isFinite(v) && v > 0 ? v : null);
const upCache = { key: null, m: {} };
function upside(s) {                     // selisih ke perkiraan harga wajar (%), dari tab DCF
  const key = S.d.meta.generated_at + "|" + JSON.stringify([store.get("val", {}), store.get("valcoe", {}), store.get("valw", {})]);
  if (upCache.key !== key) { upCache.key = key; upCache.m = {}; }
  if (!(s.ticker in upCache.m)) { const f = fnd(s); let v = null; if (f) { try { const V = valuation(s, f, valAssump(s, f)); v = V.fair ? (V.fair / s.last - 1) * 100 : null; } catch { v = null; } } upCache.m[s.ticker] = v; }
  return upCache.m[s.ticker];
}
const jr = () => Object.assign({ open: [], closed: [] }, store.get("jrnl", {}));
const jrSet = (j) => store.set("jrnl", j);
const jrHist = () => store.get("jrnl_h", []);
function jrSave(j, label) {   // simpan perubahan dari pengguna + catat keadaan SEBELUMNYA untuk undo (maks 30 langkah)
  store.set("jrnl_h", jrHist().concat({ label, at: Date.now(), prev: store.get("jrnl", { open: [], closed: [] }) }).slice(-30));
  jrSet(j);
}
function jrUndo() {
  const h = jrHist(); if (!h.length) { toast("Tidak ada yang bisa di-undo"); return; }
  const last = h.pop(); store.set("jrnl_h", h); jrSet(last.prev); S.jsell = null;
  toast("Undo: " + last.label); if (S.view === "jrnl") renderView(true);
}
function jrUnsell(id) {      // batalkan penjualan: trade selesai dikembalikan jadi posisi terbuka
  const j = jr(), i = j.closed.findIndex((p) => String(p.id) === String(id)); if (i < 0) return;
  const c = j.closed[i], o = j.open.find((p) => (c.src != null && String(p.id) === String(c.src)) || (p.t === c.t && p.d === c.d && p.px === c.px));
  if (o) o.lots += c.lots;
  else { const r = Object.assign({}, c, { id: c.src || Date.now() }); delete r.xpx; delete r.xd; delete r.src; j.open.push(r); }
  j.closed.splice(i, 1); jrSave(j, `batal jual ${c.t} ${c.lots} lot`); toast(`Penjualan ${c.t} dibatalkan — ${c.lots} lot kembali ke posisi terbuka`); renderView(true);
}
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const feeB = () => (S.d.rules.fee_buy ?? 0.0015), feeS = () => (S.d.rules.fee_sell ?? 0.0025);
const lotSz = () => S.d.rules.lot_size || 100;
function jrPos(p) {
  const s = stock(p.t), px = s ? s.last : null, sh = p.lots * lotSz(), cost = p.px * sh * (1 + feeB());
  const val = px != null ? px * sh * (1 - feeS()) : null, pl = val != null ? val - cost : null;
  const risk = p.sl && p.sl < p.px ? (p.px - p.sl) * sh : null;
  const warn = [];
  if (s && p.sl && px <= p.sl) warn.push(["down", "Harga ≤ stop loss"]);
  if (s && s.levels.trail && px < s.levels.trail) warn.push(["down", "Di bawah trailing stop model (" + num(s.levels.trail) + ")"]);
  if (s && s.signal === "EXIT") warn.push(["down", "Sinyal model: EXIT"]);
  else if (s && s.signal === "REDUCE") warn.push(["amb", "Sinyal model: REDUCE"]);
  if (s && p.tp && px >= p.tp) warn.push(["up", "Target tercapai"]);
  return { s, px, sh, cost, val, pl, plp: pl != null ? pl / cost : null, r: risk && pl != null ? pl / risk : null, risk, toSl: p.sl && px ? p.sl / px - 1 : null, warn };
}
function jrClosed(p) {
  const sh = p.lots * lotSz(), cost = p.px * sh * (1 + feeB()), got = p.xpx * sh * (1 - feeS()), pl = got - cost, risk = p.sl && p.sl < p.px ? (p.px - p.sl) * sh : null;
  return { cost, pl, plp: pl / cost, r: risk ? pl / risk : null, days: Math.max(0, Math.round((new Date(p.xd) - new Date(p.d)) / 864e5)) };
}
function jrAlerts() {       // peringatan stop untuk posisi di jurnal -> masuk riwayat alert
  const j = jr(); let fired = [];
  j.open.forEach((p) => { const q = jrPos(p); const hit = !!(q.s && p.sl && q.px <= p.sl); if (hit && !p.hit) fired.push(`JURNAL ${p.t}: harga ${num(q.px)} ≤ stop ${num(p.sl)}`); p.hit = hit; });
  jrSet(j);
  if (!fired.length) return;
  store.set("alog", fired.map((m) => ({ ts: Date.now(), m, at: S.d.meta.generated_at })).concat(store.get("alog", [])).slice(0, 60));
  toast("ALERT · " + fired[0]);
  if ("Notification" in window && Notification.permission === "granted") { try { new Notification("Dumbpamine · IDX Terminal", { body: fired.join("\n") }); } catch { /* tidak didukung */ } }
}
const undoBtn = () => { const h = jrHist(), l = h[h.length - 1];
  return `<button class="btn sm" id="j-undo" style="margin-left:auto" ${l ? `title="Batalkan langkah terakhir: ${esc(l.label)} (Ctrl+Z)"` : "disabled title=\"Belum ada perubahan\""}>↶ Undo${l ? " · " + esc(l.label) : ""}</button>`; };
function vJrnl(root) {
  const j = jr(), d = S.d, open = j.open.map((p) => Object.assign({ p }, jrPos(p))), closed = j.closed.map((p) => Object.assign({ p }, jrClosed(p)));
  const sum = (a, k) => a.reduce((x, y) => x + (y[k] || 0), 0);
  const wins = closed.filter((x) => x.pl > 0), loss = closed.filter((x) => x.pl <= 0);
  const pf = sum(loss, "pl") ? sum(wins, "pl") / -sum(loss, "pl") : null;
  const rs = closed.filter((x) => x.r != null);
  const pre = S.jpre && stock(S.jpre) ? stock(S.jpre) : null;
  const rpx = (x) => (x == null ? "–" : (x < 0 ? "−Rp" : "Rp") + num(Math.abs(x)));
  const editing = S.jsell;
  root.innerHTML = `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Posisi Terbuka <span class="fn">${open.length} posisi · harga terakhir ${esc(d.meta.generated_at.slice(0, 16).replace("T", " "))}</span>${undoBtn()}</h3><div class="pb">
      <div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">Modal terpakai</div><div class="v">${rpx(sum(open, "cost"))}</div></div><div class="tile"><div class="l">Nilai pasar (bersih fee jual)</div><div class="v">${rpx(sum(open, "val"))}</div></div>
        <div class="tile"><div class="l">Untung/rugi belum terealisasi</div><div class="v ${cls(sum(open, "pl"))}">${rpx(sum(open, "pl"))}</div></div><div class="tile"><div class="l">Risiko ke stop loss</div><div class="v down">${rpx(-sum(open, "risk"))}</div></div></div>
      <div class="tw"><table><thead><tr><th>Ticker</th><th>Beli</th><th class="r">Lot</th><th class="r">Harga beli</th><th class="r">Sekarang</th><th class="r">U/R</th><th class="r">%</th><th class="r" title="Untung/rugi dibagi risiko awal (harga beli − stop)">R</th><th class="r">Stop</th><th class="r">Ke stop</th><th>Peringatan</th><th></th></tr></thead>
      <tbody>${open.map((o) => editing === o.p.id ? `<tr class="hl"><td class="tk">${o.p.t}</td><td colspan="11"><div class="jsell">Jual <input id="js-lots" type="number" min="1" max="${o.p.lots}" value="${o.p.lots}"> lot di harga <input id="js-px" type="number" value="${o.px ?? o.p.px}"> tanggal <input id="js-d" type="date" value="${today()}"><button class="btn" data-jsok="${o.p.id}">Simpan penjualan</button><button class="btn" data-jscancel>Batal</button></div></td></tr>`
        : `<tr><td class="tk" data-t="${o.p.t}">${o.p.t}</td><td class="mut">${esc(o.p.d)}</td><td class="r">${num(o.p.lots)}</td><td class="r">${num(o.p.px)}</td><td class="r b">${o.px == null ? "–" : num(o.px)}</td><td class="r ${cls(o.pl)}">${rpx(o.pl)}</td><td class="r ${cls(o.plp)}">${o.plp == null ? "–" : pct(o.plp, 1)}</td>
          <td class="r ${cls(o.r)}">${o.r == null ? "–" : num(o.r, 1) + "R"}</td><td class="r down">${o.p.sl ? num(o.p.sl) : "–"}</td><td class="r">${o.toSl == null ? "–" : pct(o.toSl, 1)}</td>
          <td style="white-space:normal;min-width:200px">${o.warn.map(([c, t]) => `<span class="chip n ${c}">${t}</span>`).join("") || `<span class="mut small">aman</span>`}</td><td style="white-space:nowrap"><button class="btn sm" data-jsell="${o.p.id}">Jual</button> <button class="xbtn" data-jdel="${o.p.id}" title="Hapus catatan (tanpa menjual)">✕</button></td></tr>`).join("")
        || `<tr><td colspan="12" class="mut">Belum ada posisi. Catat pembelianmu di form sebelah kanan.</td></tr>`}</tbody></table></div>
      <div class="note">U/R sudah dikurangi fee beli ${pr(feeB(), 2)} dan fee jual ${pr(feeS(), 2)}. Peringatan memakai data model terbaru; posisi yang menembus stop juga masuk riwayat alert di tab WATCH.</div></div></div>
    <div class="panel"><h3>Trade Selesai <span class="fn">${closed.length} trade</span></h3><div class="pb">
      ${closed.length ? `<div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">Total terealisasi</div><div class="v ${cls(sum(closed, "pl"))}">${rpx(sum(closed, "pl"))}</div></div><div class="tile"><div class="l">Win rate</div><div class="v">${pr(wins.length / closed.length, 0)}</div></div>
        <div class="tile"><div class="l">Rata-rata untung / rugi</div><div class="v"><span class="up">${wins.length ? pct(sum(wins, "plp") / wins.length, 1) : "–"}</span> / <span class="down">${loss.length ? pct(sum(loss, "plp") / loss.length, 1) : "–"}</span></div></div>
        <div class="tile"><div class="l">Profit factor</div><div class="v">${pf == null ? "–" : num(pf, 2)}</div></div><div class="tile"><div class="l">Rata-rata R</div><div class="v ${cls(sum(rs, "r"))}">${rs.length ? num(sum(rs, "r") / rs.length, 2) + "R" : "–"}</div></div><div class="tile"><div class="l">Rata-rata lama pegang</div><div class="v">${num(sum(closed, "days") / closed.length)} hari</div></div></div>
        <div id="j-eq" style="height:180px;margin-bottom:8px"></div>` : ""}
      <div class="tw"><table><thead><tr><th>Ticker</th><th>Beli</th><th>Jual</th><th class="r">Hari</th><th class="r">Lot</th><th class="r">Beli</th><th class="r">Jual</th><th class="r">U/R</th><th class="r">%</th><th class="r">R</th><th>Catatan</th><th></th></tr></thead>
      <tbody>${closed.slice().reverse().map((o) => `<tr><td class="tk" data-t="${o.p.t}">${o.p.t}</td><td class="mut">${esc(o.p.d)}</td><td class="mut">${esc(o.p.xd)}</td><td class="r">${o.days}</td><td class="r">${num(o.p.lots)}</td><td class="r">${num(o.p.px)}</td><td class="r">${num(o.p.xpx)}</td>
        <td class="r ${cls(o.pl)}">${rpx(o.pl)}</td><td class="r ${cls(o.plp)}">${pct(o.plp, 1)}</td><td class="r ${cls(o.r)}">${o.r == null ? "–" : num(o.r, 1) + "R"}</td><td class="mut small">${esc(o.p.note || "")}</td><td style="white-space:nowrap"><button class="btn sm" data-junsell="${o.p.id}" title="Batalkan penjualan: lot kembali ke posisi terbuka">↩ Batal jual</button> <button class="xbtn" data-jcdel="${o.p.id}" title="Hapus catatan trade (posisi tidak dikembalikan)">✕</button></td></tr>`).join("") || `<tr><td colspan="12" class="mut">Belum ada trade yang ditutup.</td></tr>`}</tbody></table></div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Catat Pembelian</h3><div class="pb">
      <div class="form"><label>Saham<input id="j-t" list="tickers" autocomplete="off" spellcheck="false" style="text-transform:uppercase" value="${pre ? pre.ticker : ""}"></label>
        <label>Tanggal beli<input id="j-d" type="date" value="${today()}"></label>
        <label>Harga beli<input id="j-px" type="number" min="1" value="${pre ? pre.last : ""}"></label>
        <label>Jumlah lot<input id="j-lots" type="number" min="1" value=""></label>
        <label>Stop loss<input id="j-sl" type="number" min="0" value="${pre ? pre.levels.sl : ""}"></label>
        <label>Target (opsional)<input id="j-tp" type="number" min="0" value="${pre ? pre.levels.tp1 : ""}"></label>
        <label style="grid-column:1/-1">Catatan (alasan masuk)<input id="j-note" maxlength="140" placeholder="mis. lolos 9/9 syarat, breakout volume"></label></div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" id="j-add">Catat beli</button></div>
      <p class="note">Ketik kode saham lalu pindah kolom: harga, stop loss, dan target terisi otomatis dari model (bisa diubah). Membeli saham yang sama dua kali dicatat sebagai dua posisi.</p></div></div>
    <div class="panel"><h3>Simpan & Pindah Perangkat</h3><div class="pb">
      <p class="note" style="margin-top:0">Jurnal tersimpan di browser ini saja. Unduh cadangan secara berkala, lalu impor di perangkat lain untuk memindahkannya.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="j-exp">Unduh cadangan (.json)</button><label class="btn" style="cursor:pointer">Impor cadangan<input id="j-imp" type="file" accept=".json,application/json" hidden></label></div></div></div>
  </div></div>`;
  if (closed.length) {
    const byDate = closed.slice().sort((a, b) => (a.p.xd < b.p.xd ? -1 : a.p.xd > b.p.xd ? 1 : 0)); let cum = 0; const pts = [];
    byDate.forEach((o) => { cum += o.pl; if (pts.length && pts[pts.length - 1].time === o.p.xd) pts[pts.length - 1].value = cum; else pts.push({ time: o.p.xd, value: cum }); });
    const ch = mkChart($("#j-eq"), S.charts, { localization: { priceFormatter: (x) => (x < 0 ? "−" : "") + num(Math.abs(x) / 1e6, 1) + " jt" } });
    ch.addBaselineSeries({ baseValue: { type: "price", price: 0 }, topLineColor: COL.up, bottomLineColor: COL.down, topFillColor1: "rgba(46,189,107,.25)", topFillColor2: "rgba(46,189,107,0)", bottomFillColor1: "rgba(240,71,79,0)", bottomFillColor2: "rgba(240,71,79,.25)", priceLineVisible: false }).setData(pts);
    ch.timeScale().fitContent();
  }
}
function jrAdd() {
  const t = ($("#j-t").value || "").trim().toUpperCase(), px = +$("#j-px").value, lots = Math.floor(+$("#j-lots").value), sl = +$("#j-sl").value || null, tp = +$("#j-tp").value || null, dd = $("#j-d").value || today();
  if (!stock(t)) { toast("Ticker tidak ditemukan: " + t); return; }
  if (!(px > 0)) { toast("Isi harga beli"); return; }
  if (!(lots > 0)) { toast("Isi jumlah lot"); return; }
  if (sl && sl >= px) { toast("Stop loss harus di bawah harga beli"); return; }
  const j = jr(); j.open.push({ id: Date.now(), t, d: dd, px, lots, sl, tp, note: ($("#j-note").value || "").trim() }); jrSave(j, `beli ${t} ${lots} lot`);
  S.jpre = null; toast(`Tercatat: beli ${t} ${lots} lot @ ${num(px)}`); renderView(true);
}
function jrSell(id) {
  const j = jr(), i = j.open.findIndex((p) => String(p.id) === String(id)); if (i < 0) return;
  const p = j.open[i], lots = Math.floor(+$("#js-lots").value), xpx = +$("#js-px").value, xd = $("#js-d").value || today();
  if (!(lots > 0 && lots <= p.lots)) { toast("Jumlah lot jual 1 sampai " + p.lots); return; }
  if (!(xpx > 0)) { toast("Isi harga jual"); return; }
  if (xd < p.d) { toast("Tanggal jual sebelum tanggal beli"); return; }
  j.closed.push(Object.assign({}, p, { id: Date.now(), src: p.id, lots, xpx, xd }));
  if (lots === p.lots) j.open.splice(i, 1); else p.lots -= lots;
  jrSave(j, `jual ${p.t} ${lots} lot`); S.jsell = null; toast(`Tercatat: jual ${p.t} ${lots} lot @ ${num(xpx)}`); renderView(true);
}

/* ================= FS (ringkasan laporan keuangan) & EE (proyeksi) ================= */
async function loadFs(t) {
  S.fsc = S.fsc || {};
  if (t in S.fsc) return S.fsc[t];
  const f = ((S.fund && S.fund.items) || {})[t];
  if (f && f.fs) return (S.fsc[t] = fsClean(JSON.parse(JSON.stringify(Object.assign({ cur: f.cur }, f.fs)))));
  try {
    const r = await fetch(`data/fs/${t}.json?v=${encodeURIComponent(S.d.meta.generated_at.slice(0, 10))}`);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json(); S.fsc[t] = j.enc ? await decryptEnv(j, S.key) : j;
  } catch { S.fsc[t] = null; }
  return (S.fsc[t] = fsClean(S.fsc[t]));
}
function fsClean(fs) {         // Yahoo kadang memberi kolom periode yang kosong -> buang
  if (!fs || fs._c) return fs;
  ["a", "q"].forEach((fr) => { const B = fs[fr]; if (!B || !B.p) return;
    if (B.fcf && B.capex && (!B.ocf || B.ocf.some((x) => x == null)))   // Yahoo sering tanpa baris arus kas operasi -> FCF − capex
      B.ocf = B.p.map((_, i) => (B.ocf && B.ocf[i] != null ? B.ocf[i] : B.fcf[i] != null && B.capex[i] != null ? B.fcf[i] - B.capex[i] : null));
    const keep = B.p.map((_, i) => ["rev", "ni", "ta", "eq", "ocf"].some((k) => B[k] && B[k][i] != null));
    Object.keys(B).forEach((k) => { if (Array.isArray(B[k])) B[k] = B[k].filter((_, i) => keep[i]); });
    if (!B.p.length) delete fs[fr]; });
  fs._c = 1; return fs;
}
const prevYr = (B, fr, i) => { if (fr !== "q") return i - 1; const m = /^(\d{4})Q(\d)$/.exec(B.p[i] || ""); return m ? B.p.indexOf(`${+m[1] - 1}Q${m[2]}`) : -1; };   // indeks periode setahun sebelumnya
const last4q = (Q) => { const n = Q.p.length; if (n < 4) return false; const v = Q.p.slice(-4).map((p) => { const m = /^(\d{4})Q(\d)$/.exec(p); return m ? +m[1] * 4 + +m[2] : null; });
  return v.every((x, i) => x != null && (i === 0 || x === v[i - 1] + 1)); };
const FSL = {
  is: [["rev", "Pendapatan"], ["nii", "Pendapatan bunga bersih"], ["gp", "Laba kotor"], ["op", "Laba operasi"], ["ebitda", "EBITDA"], ["intx", "Beban bunga"], ["pbt", "Laba sebelum pajak"], ["tax", "Pajak"], ["ni", "Laba bersih"], ["eps", "EPS (per saham)"]],
  bs: [["ta", "Total aset"], ["ca", "Aset lancar"], ["cash", "Kas & setara kas"], ["rec", "Piutang"], ["inv", "Persediaan"], ["tl", "Total liabilitas"], ["cl", "Liabilitas lancar"], ["debt", "Total utang"], ["eq", "Ekuitas"]],
  cf: [["ocf", "Arus kas operasi"], ["capex", "Belanja modal (capex)"], ["fcf", "Arus kas bebas"], ["div", "Dividen dibayar"]],
};
const gr = (a, b) => (a != null && b != null && b !== 0 ? (a - b) / Math.abs(b) : null);
const cmp = (v, cur) => (v == null ? "–" : big(v, cur).replace(/^Rp|^[A-Z]{3} /, ""));
const curLab = (cur) => (!cur || cur === "IDR" ? "rupiah" : esc(cur));
const noFs = (s) => `<div class="callout">Laporan keuangan <b>${s.ticker}</b> belum tersedia. Datanya diambil dari Yahoo Finance bertahap (saham dengan nilai transaksi terbesar lebih dulu) untuk saham dengan nilai transaksi ≥ Rp1 M/hari; sebagian saham memang tidak punya laporan di Yahoo.</div>`;
function fsBlock(B, part, cur, fr) {
  const P = B.p, n = P.length, iy = prevYr(B, fr, n - 1);
  const rows = FSL[part].filter(([k]) => B[k] && B[k].some((v) => v != null));
  if (!rows.length) return `<span class="mut small">Tidak ada data.</span>`;
  return `<div class="tw"><table><thead><tr><th></th>${P.map((p) => `<th class="r">${p}</th>`).join("")}<th class="r" title="${fr === "q" ? (iy >= 0 ? `${P[n - 1]} dibanding ${P[iy]}` : "Kuartal yang sama tahun lalu tidak tersedia") : "Tahun terakhir dibanding tahun sebelumnya"}">YoY</th></tr></thead><tbody>
    ${rows.map(([k, lab]) => { const a = B[k], y = iy >= 0 ? gr(a[n - 1], a[iy]) : null, bad = k === "intx" || k === "tax" || k === "debt" || k === "tl";
      return `<tr class="${k === "ni" || k === "rev" || k === "fcf" || k === "eq" ? "b" : ""}"><td>${lab}</td>${a.map((v) => `<td class="r ${v < 0 && !["capex", "div", "intx", "tax"].includes(k) ? "down" : ""}">${k === "eps" ? (v == null ? "–" : num(v, Math.abs(v) < 10 ? 2 : 0)) : cmp(v, cur)}</td>`).join("")}
        <td class="r ${y == null ? "mut" : cls(bad ? -y : y)}">${y == null || Math.abs(y) > 20 ? "–" : pct(y, 0)}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function fsRatios(B, fr) {
  const P = B.p, k = fr === "q" ? 4 : 1, g = (x, i) => (B[x] ? B[x][i] : null);
  const R = [
    ["Margin kotor", (i) => (g("gp", i) != null && g("rev", i) > 0 ? g("gp", i) / g("rev", i) : null), "p"],
    ["Margin operasi", (i) => (g("op", i) != null && g("rev", i) > 0 ? g("op", i) / g("rev", i) : null), "p"],
    ["Margin laba bersih", (i) => (g("ni", i) != null && g("rev", i) > 0 ? g("ni", i) / g("rev", i) : null), "p"],
    [fr === "q" ? "ROE (disetahunkan)" : "ROE", (i) => (g("ni", i) != null && g("eq", i) > 0 ? (g("ni", i) * k) / g("eq", i) : null), "p"],
    [fr === "q" ? "ROA (disetahunkan)" : "ROA", (i) => (g("ni", i) != null && g("ta", i) > 0 ? (g("ni", i) * k) / g("ta", i) : null), "p"],
    ["Utang / ekuitas", (i) => (g("debt", i) != null && g("eq", i) > 0 ? g("debt", i) / g("eq", i) : null), "x"],
    ["Rasio lancar", (i) => (g("ca", i) != null && g("cl", i) > 0 ? g("ca", i) / g("cl", i) : null), "x"],
    ["Arus kas operasi / laba", (i) => (g("ocf", i) != null && g("ni", i) > 0 ? g("ocf", i) / g("ni", i) : null), "x"],
    ["Payout dividen", (i) => (g("div", i) != null && g("ni", i) > 0 ? -g("div", i) / g("ni", i) : null), "p"],
  ].filter(([, f]) => P.some((_, i) => f(i) != null));
  if (!R.length) return `<span class="mut small">Tidak ada data.</span>`;
  return `<div class="tw"><table><thead><tr><th></th>${P.map((p) => `<th class="r">${p}</th>`).join("")}</tr></thead><tbody>
    ${R.map(([lab, f, t]) => `<tr><td>${lab}</td>${P.map((_, i) => { const v = f(i); return `<td class="r">${v == null || !isFinite(v) || Math.abs(v) > 50 ? "–" : t === "p" ? pr(v) : num(v, 2) + "x"}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function fsSummary(s, fs, f) {
  const cur = fs.cur, A = fs.a, Q = fs.q, out = [];
  const add = (sgn, t) => out.push(`<li class="${sgn > 0 ? "up" : sgn < 0 ? "down" : ""}"><span>${sgn > 0 ? "▲" : sgn < 0 ? "▼" : "●"}</span><div>${t}</div></li>`);
  if (A && A.rev) {
    const n = A.p.length, r = A.rev, y = gr(r[n - 1], r[n - 2]), i0 = r.findIndex((v) => v > 0), yrs = n - 1 - i0;
    const cg = i0 >= 0 && yrs >= 2 && r[n - 1] > 0 ? Math.pow(r[n - 1] / r[i0], 1 / yrs) - 1 : null;
    if (r[n - 1] != null) add(y, `Pendapatan ${A.p[n - 1]} <b>${big(r[n - 1], cur)}</b>${y != null ? `, ${y >= 0 ? "naik" : "turun"} <b>${pct(Math.abs(y), 0).replace("+", "")}</b> dari tahun sebelumnya` : ""}${cg != null ? `; rata-rata tumbuh ${pr(cg, 1)} per tahun sejak ${A.p[i0]}` : ""}.`);
  }
  if (A && A.ni) {
    const n = A.p.length, ni = A.ni, y = gr(ni[n - 1], ni[n - 2]), m = A.rev && A.rev[n - 1] > 0 ? ni[n - 1] / A.rev[n - 1] : null, mp = A.rev && A.rev[n - 2] > 0 && ni[n - 2] != null ? ni[n - 2] / A.rev[n - 2] : null;
    if (ni[n - 1] != null) add(ni[n - 1] < 0 ? -1 : y, `Laba bersih ${A.p[n - 1]} <b>${big(ni[n - 1], cur)}</b>${ni[n - 1] < 0 ? " (rugi)" : y != null && ni[n - 2] > 0 ? `, ${y >= 0 ? "naik" : "turun"} <b>${pct(Math.abs(y), 0).replace("+", "")}</b>` : ""}${m != null ? `; margin bersih ${pr(m)}${mp != null ? ` (tahun sebelumnya ${pr(mp)})` : ""}` : ""}.`);
  }
  if (Q && Q.rev) {
    const n = Q.p.length, iy = prevYr(Q, "q", n - 1), yr = iy >= 0 ? gr(Q.rev[n - 1], Q.rev[iy]) : null, yn = iy >= 0 && Q.ni ? gr(Q.ni[n - 1], Q.ni[iy]) : null;
    if (yr != null || yn != null) add(yn != null ? yn : yr, `Kuartal terakhir (${Q.p[n - 1]}) dibanding ${Q.p[iy]}: pendapatan ${yr == null ? "–" : `<b>${pct(yr, 0)}</b>`}, laba bersih ${yn == null || Math.abs(yn) > 20 ? "–" : `<b>${pct(yn, 0)}</b>`}.`);
    if (last4q(Q) && Q.ni && Q.ni.slice(-4).every((v) => v != null) && Q.rev.slice(-4).every((v) => v != null)) {
      const tr = Q.rev.slice(-4).reduce((a, b) => a + b, 0), tn = Q.ni.slice(-4).reduce((a, b) => a + b, 0);
      add(0, `12 bulan terakhir (${Q.p[n - 4]}–${Q.p[n - 1]}): pendapatan <b>${big(tr, cur)}</b>, laba bersih <b>${big(tn, cur)}</b>.`);
    }
  }
  const L = A || Q;
  if (L) {
    const n = L.p.length, eq = L.eq && L.eq[n - 1], dt = L.debt && L.debt[n - 1], cs = L.cash && L.cash[n - 1];
    if (eq > 0 && dt != null) { const der = dt / eq; add(der > 1.5 ? -1 : der < 0.5 ? 1 : 0, `Utang ${big(dt, cur)} = <b>${num(der, 2)}x ekuitas</b>${cs != null ? `; kas ${big(cs, cur)}, jadi posisi ${cs >= dt ? `<b>kas bersih ${big(cs - dt, cur)}</b>` : `utang bersih ${big(dt - cs, cur)}`}` : ""}.`); }
  }
  if (A && A.ocf && A.ni) {
    const n = A.p.length, o = A.ocf[n - 1], ni = A.ni[n - 1];
    if (o != null && ni > 0) add(o / ni >= 0.8 ? 1 : -1, `Arus kas operasi ${big(o, cur)} = <b>${num(o / ni, 2)}x laba bersih</b>${o / ni < 0.8 ? " — laba belum banyak berubah jadi kas" : " — laba didukung kas"}.`);
    if (A.fcf) { const fc = A.fcf.filter((v) => v != null), pos = fc.filter((v) => v > 0).length; if (fc.length >= 2) add(pos === fc.length ? 1 : pos === 0 ? -1 : 0, `Arus kas bebas positif di <b>${pos} dari ${fc.length}</b> tahun terakhir.`); }
  }
  if (A && A.ni && A.eq) { const n = A.p.length; if (A.ni[n - 1] != null && A.eq[n - 1] > 0) { const roe = A.ni[n - 1] / A.eq[n - 1]; add(roe >= 0.15 ? 1 : roe < 0.08 ? -1 : 0, `ROE ${A.p[n - 1]} <b>${pr(roe)}</b> (laba bersih ÷ ekuitas akhir tahun).`); } }
  return out.length ? `<ul class="fsum">${out.join("")}</ul>` : `<span class="mut">Tidak cukup data untuk ringkasan.</span>`;
}
function tabFs(s, f, fs) {
  if (!fs || (!fs.a && !fs.q)) return `<div class="grid g21"><div class="stack">${noFs(s)}</div><div class="stack">${modelBox(s)}</div></div>`;
  const fr = S.fsfr === "q" && fs.q ? "q" : fs.a ? "a" : "q", B = fs[fr], cur = fs.cur || (f && f.cur) || "IDR";
  return `<div class="filters"><button data-fsfr="a" class="${fr === "a" ? "on" : ""}" ${fs.a ? "" : "disabled"}>Tahunan</button><button data-fsfr="q" class="${fr === "q" ? "on" : ""}" ${fs.q ? "" : "disabled"}>Kuartalan</button>
      <span class="mut small">angka dalam ${curLab(cur)} (jt = juta, M = miliar, T = triliun) · sumber: Yahoo Finance${f && f.t ? " · diambil " + esc(f.t) : ""}</span><button class="btn sm" data-dtab="ee" style="margin-left:auto">Lihat proyeksi (EE) →</button></div>
    <div class="grid g21"><div class="stack">
      <div class="panel"><h3>Laba Rugi</h3><div class="pb">${fsBlock(B, "is", cur, fr)}</div></div>
      <div class="panel"><h3>Neraca <span class="fn">posisi akhir periode</span></h3><div class="pb">${fsBlock(B, "bs", cur, fr)}</div></div>
      <div class="panel"><h3>Arus Kas</h3><div class="pb">${fsBlock(B, "cf", cur, fr)}${fr === "q" ? `<div class="note">Arus kas kuartalan sering tidak tersedia di Yahoo untuk saham BEI.</div>` : ""}</div></div>
    </div><div class="stack">
      <div class="panel"><h3>Ringkasan <span class="fn">dibuat otomatis dari angka laporan</span></h3><div class="pb">${fsSummary(s, fs, f)}</div></div>
      <div class="panel"><h3>Cek Kualitas Laporan <span class="fn">Beneish M-score</span></h3><div class="pb">${benBlock(s, fs)}</div></div>
      <div class="panel"><h3>Tren Rasio <span class="fn">${fr === "q" ? "kuartalan" : "tahunan"}</span></h3><div class="pb">${fsRatios(B, fr)}</div></div>
      ${modelBox(s)}
    </div></div>`;
}
/* ---- proyeksi: tren pertumbuhan historis memudar ke pertumbuhan jangka panjang, margin rata-rata 3 tahun ---- */
function eeBase(fs) {
  const A = fs.a; if (!A || !A.rev) return null;
  const idx = A.p.map((_, i) => i).filter((i) => A.rev[i] != null && A.rev[i] > 0);
  if (!idx.length) return null;
  const L = idx[idx.length - 1], F0 = idx[0], yrs = +A.p[L] - +A.p[F0];
  let g = yrs >= 1 ? Math.pow(A.rev[L] / A.rev[F0], 1 / yrs) - 1 : 0.08;
  const ms = idx.slice(-3).map((i) => (A.ni && A.ni[i] != null ? A.ni[i] / A.rev[i] : null)).filter((v) => v != null);
  return { L, year: +A.p[L], rev: A.rev[L], g: Math.max(-0.1, Math.min(0.25, g)), m: ms.length ? Math.max(-0.5, Math.min(0.8, ms.reduce((a, b) => a + b, 0) / ms.length)) : null };
}
function eeAssump(t, b) { const o = (store.get("fc", {}))[t] || {}; return { g: o.g ?? Math.round(b.g * 1000) / 1000, tg: o.tg ?? 0.06, m: o.m ?? (b.m == null ? null : Math.round(b.m * 1000) / 1000), auto: !Object.keys(o).length }; }
function eeProj(b, a, dg = 0, mk = 1, sh) {
  const out = []; let r = b.rev;
  for (let k = 1; k <= 3; k++) { const g = a.g + (a.tg - a.g) * (k - 1) / 3 + dg; r *= 1 + g; const m = a.m * mk, ni = r * m; out.push({ y: b.year + k, g, rev: r, m, ni, eps: sh ? ni / sh : null }); }
  return out;
}
const REC = { strong_buy: "Beli kuat", buy: "Beli", hold: "Tahan", underperform: "Di bawah pasar", sell: "Jual" };
function eeBars(lab, hist, fc, lo, hi, cur) {
  const vals = hist.map((h) => h.v).concat(fc.map((x) => x.v), hi.map((x) => x.v)).filter((v) => v != null);
  const mx = Math.max(1, ...vals.map(Math.abs)), mn = Math.min(0, ...vals);
  const H = (v) => (Math.abs(v) / (mx - Math.min(0, mn))) * 100;
  const col = (p, v, cls2, w) => `<div class="bc ${cls2}"><div class="bw">${w || ""}<i style="height:${v == null ? 0 : H(v)}%;${v < 0 ? "background:" + COL.down : ""}"></i></div><span>${p}</span><b>${v == null ? "–" : cmp(v, cur)}</b></div>`;
  return `<div class="bars"><div class="bt">${lab}</div><div class="bcs">${hist.map((h) => col(h.p, h.v, "")).join("")}${fc.map((x, i) => col(x.p, x.v, "fc", lo[i] && hi[i] && hi[i].v > 0 ? `<em style="bottom:${H(Math.max(0, lo[i].v))}%;height:${Math.max(0, H(hi[i].v) - H(Math.max(0, lo[i].v)))}%"></em>` : "")).join("")}</div></div>`;
}
function tabEe(s, f, fs) {
  if (!fs || !fs.a) return `<div class="grid g21"><div class="stack">${noFs(s)}</div><div class="stack">${modelBox(s)}</div></div>`;
  const b = eeBase(fs), cur = fs.cur || (f && f.cur) || "IDR", fx = fxOf(cur);
  if (!b || b.m == null) return `<div class="grid g21"><div class="stack"><div class="callout">Data pendapatan atau laba ${s.ticker} tidak cukup untuk membuat proyeksi.</div></div><div class="stack">${modelBox(s)}</div></div>`;
  const a = eeAssump(s.ticker, b), sh = f && f.shares, px = s.last;
  const sc = { bear: eeProj(b, a, -0.05, 0.85, sh), base: eeProj(b, a, 0, 1, sh), bull: eeProj(b, a, 0.05, 1.15, sh) };
  const A = fs.a, hist = A.p.map((p, i) => ({ p, rev: A.rev[i], ni: A.ni ? A.ni[i] : null, eps: A.eps ? A.eps[i] : sh && A.ni && A.ni[i] != null ? A.ni[i] / sh : null })).filter((h) => h.rev != null);
  const items = (S.fund && S.fund.items) || {}, peers = S.d.stocks.filter((x) => x.sector === s.sector && items[x.ticker]).map((x) => items[x.ticker].pe).filter((v) => v > 0 && v <= 100);
  const secPe = peers.length >= 4 ? median(peers) : null;
  const epsIdr = (e) => (e == null || fx == null ? null : e * fx);
  const per = (e) => { const v = epsIdr(e); return v == null ? "–" : v <= 0 ? "negatif" : num(px / v, 1) + "x"; };
  const Q = fs.q; let ttm = null;
  if (Q && Q.rev && Q.ni && last4q(Q) && Q.rev.slice(-4).every((v) => v != null) && Q.ni.slice(-4).every((v) => v != null) && Q.end[Q.end.length - 1] > A.end[b.L]) {
    ttm = { p: "12 bln s/d " + Q.p[Q.p.length - 1], rev: Q.rev.slice(-4).reduce((x, y) => x + y, 0), ni: Q.ni.slice(-4).reduce((x, y) => x + y, 0) };
    ttm.g = gr(ttm.rev, b.rev) * (12 / Math.max(1, Math.round((new Date(Q.end[Q.end.length - 1]) - new Date(A.end[b.L])) / (30.4 * 864e5))));
  }
  const inp = (id, lab, v) => `<label>${lab}<input id="e-${id}" type="number" step="0.5" min="-50" max="80" value="${Math.round(v * 1000) / 10}"></label>`;
  const cagrE = (p) => { const e0 = hist[hist.length - 1].ni, e3 = p[2].ni; return e0 > 0 && e3 > 0 ? Math.pow(e3 / e0, 1 / 3) - 1 : null; };
  const conIdr = cur === "IDR";
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Proyeksi 3 Tahun <span class="fn">skenario dasar · angka dalam ${curLab(cur)}</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th></th>${hist.slice(-3).map((h) => `<th class="r">${h.p}</th>`).join("")}${ttm ? `<th class="r" title="${ttm.p}">12 bln terakhir</th>` : ""}${sc.base.map((x) => `<th class="r amb">${x.y}P</th>`).join("")}</tr></thead><tbody>
        <tr class="b"><td>Pendapatan</td>${hist.slice(-3).map((h) => `<td class="r">${cmp(h.rev, cur)}</td>`).join("")}${ttm ? `<td class="r">${cmp(ttm.rev, cur)}</td>` : ""}${sc.base.map((x) => `<td class="r fcv">${cmp(x.rev, cur)}</td>`).join("")}</tr>
        <tr><td>Pertumbuhan</td>${hist.slice(-3).map((h, i, arr) => { const p = hist[hist.length - 3 + i - 1]; const g = p ? gr(h.rev, p.rev) : null; return `<td class="r ${cls(g)}">${g == null ? "–" : pct(g, 0)}</td>`; }).join("")}${ttm ? `<td class="r mut">–</td>` : ""}${sc.base.map((x) => `<td class="r fcv ${cls(x.g)}">${pct(x.g, 1)}</td>`).join("")}</tr>
        <tr class="b"><td>Laba bersih</td>${hist.slice(-3).map((h) => `<td class="r ${h.ni < 0 ? "down" : ""}">${cmp(h.ni, cur)}</td>`).join("")}${ttm ? `<td class="r">${cmp(ttm.ni, cur)}</td>` : ""}${sc.base.map((x) => `<td class="r fcv ${x.ni < 0 ? "down" : ""}">${cmp(x.ni, cur)}</td>`).join("")}</tr>
        <tr><td>Margin bersih</td>${hist.slice(-3).map((h) => `<td class="r">${h.ni != null && h.rev > 0 ? pr(h.ni / h.rev) : "–"}</td>`).join("")}${ttm ? `<td class="r">${ttm.rev > 0 ? pr(ttm.ni / ttm.rev) : "–"}</td>` : ""}${sc.base.map((x) => `<td class="r fcv">${pr(x.m)}</td>`).join("")}</tr>
        <tr><td>EPS</td>${hist.slice(-3).map((h) => `<td class="r">${h.eps == null ? "–" : num(h.eps, Math.abs(h.eps) < 10 ? 2 : 0)}</td>`).join("")}${ttm ? `<td class="r">${sh ? num(ttm.ni / sh, Math.abs(ttm.ni / sh) < 10 ? 2 : 0) : "–"}</td>` : ""}${sc.base.map((x) => `<td class="r fcv b">${x.eps == null ? "–" : num(x.eps, Math.abs(x.eps) < 10 ? 2 : 0)}</td>`).join("")}</tr>
        <tr><td>PER pada harga ${num(px)}</td>${hist.slice(-3).map((h) => `<td class="r mut">${per(h.eps)}</td>`).join("")}${ttm ? `<td class="r mut">${sh ? per(ttm.ni / sh) : "–"}</td>` : ""}${sc.base.map((x) => `<td class="r fcv">${per(x.eps)}</td>`).join("")}</tr>
      </tbody></table></div>
      <div class="grid g2" style="margin-top:10px">${eeBars("Pendapatan", hist.slice(-4).map((h) => ({ p: h.p, v: h.rev })), sc.base.map((x) => ({ p: x.y + "P", v: x.rev })), sc.bear.map((x) => ({ v: x.rev })), sc.bull.map((x) => ({ v: x.rev })), cur)}
        ${eeBars("Laba bersih", hist.slice(-4).map((h) => ({ p: h.p, v: h.ni })), sc.base.map((x) => ({ p: x.y + "P", v: x.ni })), sc.bear.map((x) => ({ v: x.ni })), sc.bull.map((x) => ({ v: x.ni })), cur)}</div>
      <div class="note">Batang terang = proyeksi skenario dasar; garis tipis di atasnya = rentang skenario pesimis–optimis. ${ttm && ttm.g != null ? `Pendapatan 12 bulan terakhir tumbuh sekitar ${pr(ttm.g, 0)} disetahunkan dari ${b.year} — bandingkan dengan asumsi tahun pertama ${pr(a.g, 1)}.` : ""}</div>
    </div></div>
    <div class="panel"><h3>Skenario</h3><div class="pb"><div class="tw"><table><thead><tr><th>Skenario</th><th>Asumsi</th><th class="r">EPS ${b.year + 1}</th><th class="r">EPS ${b.year + 3}</th><th class="r">Laba tumbuh/thn</th><th class="r">PER ${b.year + 1} di harga sekarang</th><th class="r" title="EPS ${b.year + 1} × PER median sektor">Harga implisit ${b.year + 1}</th><th class="r">vs harga</th></tr></thead><tbody>
      ${[["bear", "Pesimis", "tumbuh −5 poin, margin −15%"], ["base", "Dasar", "asumsi di kanan"], ["bull", "Optimis", "tumbuh +5 poin, margin +15%"]].map(([k, lab, d]) => { const p = sc[k], e1 = epsIdr(p[0].eps), imp = e1 > 0 && secPe ? e1 * secPe : null, cg = cagrE(p);
        return `<tr class="${k === "base" ? "hl" : ""}"><td class="b">${lab}</td><td class="mut small">${d}</td><td class="r">${p[0].eps == null ? "–" : num(p[0].eps, Math.abs(p[0].eps) < 10 ? 2 : 0)}</td><td class="r">${p[2].eps == null ? "–" : num(p[2].eps, Math.abs(p[2].eps) < 10 ? 2 : 0)}</td>
          <td class="r ${cls(cg)}">${cg == null ? "–" : pr(cg, 1)}</td><td class="r">${per(p[0].eps)}</td><td class="r b">${imp ? num(imp) : "–"}</td><td class="r ${cls(imp ? imp / px - 1 : null)}">${imp ? pct(imp / px - 1, 0) : "–"}</td></tr>`; }).join("")}</tbody></table></div>
      <div class="note">${secPe ? `Harga implisit = EPS ${b.year + 1} (rupiah) × PER median sektor ${esc(s.sector)} ${num(secPe, 1)}x.` : "PER median sektor belum cukup data, harga implisit tidak dihitung."}${cur !== "IDR" ? ` Laporan dalam ${esc(cur)}; EPS dikonversi ke rupiah dengan kurs ${fx ? num(fx) : "–"} untuk PER dan harga implisit.` : ""}</div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Asumsi <span class="fn">ubah lalu tekan Enter</span></h3><div class="pb">
      <div class="form">${inp("g", `Pertumbuhan pendapatan tahun 1 (%)${a.auto ? " · otomatis" : ""}`, a.g)}${inp("tg", "Pertumbuhan jangka panjang (%)", a.tg)}${inp("m", "Margin laba bersih (%)", a.m)}</div>
      <div style="margin-top:10px"><button class="btn" id="e-reset">Kembalikan ke bawaan</button></div>
      <p class="note">Bawaan: pertumbuhan tahun 1 = rata-rata pertumbuhan pendapatan ${hist[0].p}–${b.year} (${pr(b.g, 1)}, dibatasi −10% s/d 25%), lalu memudar ke pertumbuhan jangka panjang 6% di tahun 3. Margin = rata-rata margin bersih 3 tahun terakhir (${pr(b.m, 1)}). Jumlah saham dianggap tetap. Tersimpan per saham di browser ini.</p></div></div>
    <div class="panel"><h3>Konsensus Analis <span class="fn">Yahoo Finance</span></h3><div class="pb">
      ${f && (f.tgt || f.n_an) ? `<dl class="kv small"><dt>Jumlah analis</dt><dd>${f.n_an ? num(f.n_an) : "–"}</dd><dt>Rekomendasi rata-rata</dt><dd>${esc(REC[f.rec_k] || f.rec_k || "–")}${f.rec_m ? ` (${num(f.rec_m, 1)}; 1 = beli kuat, 5 = jual)` : ""}</dd>
        <dt>Target harga rata-rata</dt><dd class="b">${f.tgt ? num(f.tgt) + ` <span class="${cls(f.tgt / px - 1)}">${pct(f.tgt / px - 1, 0)}</span>` : "–"}</dd><dt>Target terendah – tertinggi</dt><dd>${f.tgt_lo ? num(f.tgt_lo) : "–"} – ${f.tgt_hi ? num(f.tgt_hi) : "–"}</dd>
        <dt>EPS 12 bln ke depan (analis)</dt><dd>${conIdr && f.feps ? num(f.feps, Math.abs(f.feps) < 10 ? 2 : 0) : "–"}</dd><dt>EPS ${b.year + 1} (model ini, dasar)</dt><dd>${sc.base[0].eps == null ? "–" : num(sc.base[0].eps, Math.abs(sc.base[0].eps) < 10 ? 2 : 0)}</dd></dl>
        <div class="note">Konsensus bisa tertinggal dan jumlah analis untuk saham BEI sering sedikit. Periode EPS analis (12 bulan ke depan) tidak persis sama dengan tahun buku.</div>`
        : `<span class="mut small">Tidak ada data konsensus analis untuk ${s.ticker} di Yahoo.</span>`}</div></div>
    <div class="callout">Proyeksi ini ekstrapolasi sederhana dari tren laporan keuangan, bukan perkiraan analis atau riset emiten. Tidak memperhitungkan siklus komoditas, aksi korporasi, atau perubahan bisnis. Pakai untuk melihat "kalau tren berlanjut, kira-kira labanya berapa", bukan sebagai target harga.</div>
    ${modelBox(s)}
  </div></div>`;
}

/* ================= TRK (track record live) ================= */
async function loadTrack() {
  if (S.d.track) return S.d.track;
  if (S.trk && S.trk.at === S.d.meta.generated_at) return S.trk.v;
  try { const r = await fetch(`data/track.json?v=${encodeURIComponent(S.d.meta.generated_at)}`); if (!r.ok) throw new Error(); const j = await r.json(); const v = j.enc ? await decryptEnv(j, S.key) : j; S.trk = { at: S.d.meta.generated_at, v }; return v; }
  catch { S.trk = { at: S.d.meta.generated_at, v: null }; return null; }
}
function vTrk(root) {
  root.innerHTML = `<span class="mut">Memuat track record…</span>`;
  loadTrack().then((T) => { if (S.view !== "trk") return; trkRender(root, T); });
}
function trkRender(root, T) {
  if (!T || !T.eq || !T.eq.length) {
    root.innerHTML = `<div class="callout">Track record belum dimulai. Sinyal dicatat otomatis setiap hari bursa setelah penutupan (update 16:20 WIB); hari pertama akan muncul setelah update itu berjalan.</div>`; return;
  }
  const eq = T.eq, e0 = T.equity0, eL = eq[eq.length - 1][1], ih0 = eq[0][2], ihL = eq[eq.length - 1][2];
  const ret = eL / e0 - 1, ihr = ih0 && ihL ? ihL / ih0 - 1 : null;
  let pk = 0, dd = 0; eq.forEach((r) => { pk = Math.max(pk, r[1]); dd = Math.min(dd, r[1] / pk - 1); });
  const tr = T.trades || [], win = tr.filter((x) => x.pl > 0).length;
  const rpx = (x) => (x == null ? "–" : (x < 0 ? "−Rp" : "Rp") + num(Math.abs(x)));
  const bt = S.d.backtest && S.d.backtest.stats ? S.d.backtest.stats : null;
  const fw = (o, h) => { const x = o && o[h]; return x ? `<td class="r">${num(x.n)}</td><td class="r ${cls(x.avg)}">${pct(x.avg, 1)}</td><td class="r ${cls(x.med)}">${pct(x.med, 1)}</td><td class="r">${pr(x.win, 0)}</td><td class="r ${cls(x.ex)}">${x.ex == null ? "–" : pct(x.ex, 1)}</td>` : `<td class="r mut" colspan="5">belum cukup hari</td>`; };
  const days = (T.days || []).slice().reverse();
  root.innerHTML = `<div class="tiles" style="margin-bottom:8px">
      <div class="tile"><div class="l">Mulai dicatat</div><div class="v">${esc(T.start)}</div><div class="small mut">${num(T.n_days)} hari bursa</div></div>
      <div class="tile"><div class="l">Portofolio kertas</div><div class="v">${rpx(eL)}</div><div class="small ${cls(ret)}">${pct(ret, 1)} dari ${rpx(e0)}</div></div>
      <div class="tile"><div class="l">IHSG periode sama</div><div class="v ${cls(ihr)}">${ihr == null ? "–" : pct(ihr, 1)}</div><div class="small ${cls(ret - (ihr || 0))}">selisih ${ihr == null ? "–" : pct(ret - ihr, 1)}</div></div>
      <div class="tile"><div class="l">Turun terdalam</div><div class="v down">${pct(dd, 1)}</div><div class="small mut">${bt ? `backtest 10 thn: ${pct(bt.max_dd, 0)}` : ""}</div></div>
      <div class="tile"><div class="l">Posisi / trade selesai</div><div class="v">${(T.pos || []).length} / ${tr.length}</div><div class="small mut">${tr.length ? `menang ${pr(win / tr.length, 0)}` : "belum ada trade tutup"}</div></div>
      <div class="tile"><div class="l">Kas</div><div class="v">${rpx(T.cash)}</div><div class="small mut">${pr(T.cash / eL, 0)} dari ekuitas</div></div></div>
    <div class="grid g21"><div class="stack">
      <div class="panel"><h3>Portofolio Kertas vs IHSG <span class="fn">awal = 100 · eksekusi di harga open hari berikutnya, fee ${pr(T.rules.fee_buy, 2)}/${pr(T.rules.fee_sell, 2)}</span></h3><div class="pb"><div id="t-ch" style="height:300px"></div>
        <div class="lg" style="margin-top:6px"><span><i style="background:${COL.s1}"></i>Portofolio kertas</span><span><i class="dash" style="color:#ddd"></i>IHSG</span></div></div></div>
      <div class="panel"><h3>Hasil Sinyal <span class="fn">return dari close hari sinyal; tiap saham dihitung di hari pertama sinyalnya</span></h3><div class="pb"><div class="tw"><table>
        <thead><tr><th rowspan="2">Kelompok</th><th colspan="5" class="r">5 hari bursa</th><th colspan="5" class="r">20 hari bursa</th></tr>
          <tr>${["Jumlah", "Rata-rata", "Median", "Naik", "vs IHSG"].map((h) => `<th class="r">${h}</th>`).join("").repeat(2)}</tr></thead>
        <tbody><tr><td class="b">Sinyal BUY / STRONG BUY</td>${fw(T.fwd.buy, "5")}${fw(T.fwd.buy, "20")}</tr>
          <tr><td class="b">Lolos syarat tapi DITAHAN gerbang pasar</td>${fw(T.fwd.held, "5")}${fw(T.fwd.held, "20")}</tr></tbody></table></div>
        <div class="note">Baris DITAHAN menguji gerbang pasar secara langsung: kalau saham yang ditahan ternyata naik lebih cepat dari IHSG, gerbang sedang membuat model ketinggalan; kalau turun, gerbang sedang melindungi. Butuh beberapa bulan data sebelum angka ini berarti.</div></div></div>
      <div class="panel"><h3>Trade Selesai <span class="fn">${tr.length}</span></h3><div class="pb"><div class="tw"><table><thead><tr><th>Ticker</th><th>Masuk</th><th>Keluar</th><th class="r">Lembar</th><th class="r">Harga masuk</th><th class="r">Harga keluar</th><th class="r">U/R</th><th class="r">%</th><th class="r">R</th><th>Alasan</th></tr></thead>
        <tbody>${tr.slice().reverse().map((x) => `<tr data-t="${x.t}"><td class="tk">${x.t}</td><td class="mut">${x.d0}</td><td class="mut">${x.d1}</td><td class="r">${num(x.sh)}</td><td class="r">${num(x.entry)}</td><td class="r">${num(x.exit)}</td><td class="r ${cls(x.pl)}">${rpx(x.pl)}</td><td class="r ${cls(x.ret)}">${pct(x.ret, 1)}</td><td class="r ${cls(x.r)}">${x.r == null ? "–" : num(x.r, 1) + "R"}</td><td class="mut">${esc(x.why)}</td></tr>`).join("") || `<tr><td colspan="10" class="mut">Belum ada trade yang ditutup.</td></tr>`}</tbody></table></div></div></div>
    </div><div class="stack">
      <div class="panel"><h3>Posisi Terbuka</h3><div class="pb"><div class="tw"><table><thead><tr><th>Ticker</th><th>Masuk</th><th class="r">Lembar</th><th class="r">Masuk @</th><th class="r">Terakhir</th><th class="r">%</th><th class="r">Stop</th></tr></thead>
        <tbody>${(T.pos || []).map((p) => `<tr data-t="${p.t}"><td class="tk">${p.t}</td><td class="mut">${p.d0}</td><td class="r">${num(p.sh)}</td><td class="r">${num(p.entry)}</td><td class="r b">${num(p.last)}</td><td class="r ${cls(p.ret)}">${pct(p.ret, 1)}</td><td class="r down">${num(p.stop)}${p.pend ? ` <span class="chip n down">jual besok</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="7" class="mut">Tidak ada posisi${eq.length && !(T.days || []).slice(-1)[0].gate ? " — gerbang pasar tertutup" : ""}.</td></tr>`}</tbody></table></div>
        ${(T.pend_buy || []).length ? `<div class="note">Antre beli di harga open hari bursa berikutnya: <b>${T.pend_buy.join(", ")}</b></div>` : ""}</div></div>
      <div class="panel"><h3>Catatan Sinyal Harian <span class="fn">tidak pernah diubah</span></h3><div class="pb"><div class="tw"><table><thead><tr><th>Tanggal</th><th>Gerbang</th><th class="r">IHSG</th><th>BUY</th><th>Ditahan</th></tr></thead>
        <tbody>${days.slice(0, 40).map((r) => `<tr><td class="mut">${r.d}</td><td class="${r.gate ? "up" : "down"}">${r.gate ? "buka" : "tutup"}</td><td class="r">${num(r.ihsg, 0)}</td>
          <td class="small">${r.buy.length ? r.buy.slice(0, 6).map((b) => `<b class="amb" data-t="${b.t}" style="cursor:pointer">${b.t}</b>`).join(" ") + (r.buy.length > 6 ? ` +${r.buy.length - 6}` : "") : `<span class="mut">–</span>`}</td>
          <td class="small mut">${r.held.length ? r.held.slice(0, 6).map((b) => b.t).join(" ") + (r.held.length > 6 ? ` +${r.held.length - 6}` : "") : "–"}</td></tr>`).join("")}</tbody></table></div></div></div>
      <div class="callout">Track record maju: tiap hari bursa setelah penutupan, sinyal yang tampil di dashboard dicatat ke <b>track/idx.json</b> di repo dan tidak pernah ditulis ulang (riwayat commit GitHub jadi buktinya). Portofolio kertas memakai aturan yang sama dengan backtest: modal ${rpx(e0)}, risiko ${pr(T.rules.risk_per_trade, 0)} per trade, maks ${T.rules.max_positions} posisi. ${bt ? `Sebagai pembanding, backtest 10 tahun: CAGR ${pct(bt.cagr, 1)}, turun terdalam ${pct(bt.max_dd, 0)}.` : ""} Hasil beberapa minggu belum bisa menilai model; perlu berbulan-bulan.</div>
    </div></div>`;
  const ch = mkChart($("#t-ch"), S.charts, { localization: { priceFormatter: (x) => num(x, 1) } });
  ch.addLineSeries({ color: "#ddd", lineWidth: 1, lineStyle: 2, priceLineVisible: false, title: "IHSG" }).setData(eq.filter((r) => r[2]).map((r) => ({ time: r[0], value: (r[2] / ih0) * 100 })));
  ch.addLineSeries({ color: COL.s1, lineWidth: 2, priceLineVisible: false, title: "Kertas" }).setData(eq.map((r) => ({ time: r[0], value: (r[1] / e0) * 100 })));
  ch.timeScale().fitContent();
}

/* ================= EVTS (kalender event) & DVD (tab dividen) ================= */
const dvA = (a) => num(a, Math.abs(a - Math.round(a)) > 0.005 ? 2 : 0);
const todayStr = () => (S.d.dates && S.d.dates.length ? S.d.dates[S.d.dates.length - 1] : today());
const addD = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtD = (d) => { if (!d) return "–"; const x = new Date(d + "T00:00:00Z"); return x.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };
const lastQ = (f) => f.lastq || (f.fs && f.fs.q && f.fs.q.p ? f.fs.q.p[f.fs.q.p.length - 1] : null);
function nextDeadlines(td) {      // POJK 14/2022: tahunan akhir bulan ke-3; tengah tahunan akhir bulan ke-1/2/3 (tanpa audit/ditelaah/diaudit)
  const y = +td.slice(0, 4), out = [];
  const eom = (yy, m) => new Date(Date.UTC(yy, m, 0)).toISOString().slice(0, 10);
  [[y - 1, "Tahunan " + (y - 1), eom(y, 3), null], [y, "Tengah tahun " + y, eom(y, 7), eom(y, 9)], [y, "Tahunan " + y, eom(y + 1, 3), null], [y + 1, "Tengah tahun " + (y + 1), eom(y + 1, 7), eom(y + 1, 9)]]
    .forEach(([, lab, d1, d3]) => { if ((d3 || d1) >= td) out.push({ lab, d1, d3 }); });
  return out.slice(0, 2);
}
function vEvts(root) {
  root.innerHTML = `<span class="mut">Memuat kalender…</span>`;
  loadFund().then((F0) => { if (S.view !== "evts") return; evtsRender(root, (F0 && F0.items) || {}); });
}
function evtsRender(root, items) {
  const td = todayStr(), stocks = Object.keys(items).map((t) => [stock(t), items[t]]).filter(([s]) => s);
  const row = (d, s, txt, extra = "") => `<tr data-t="${s.ticker}"><td class="mut" style="white-space:nowrap">${fmtD(d)}</td><td class="tk">${s.ticker}</td><td class="mut">${esc(s.name.slice(0, 22))}</td><td>${txt}</td><td class="r">${extra}</td></tr>`;
  const exd = [], earn = [], recent = [], splits = [];
  stocks.forEach(([s, f]) => {
    const c = f.cal || {}, nx = [c.exdiv, f.exdiv].filter((d) => d && d >= td).sort()[0];
    if (nx) exd.push([nx, s, f]);
    (c.earn || []).filter((d) => d >= addD(td, -3)).slice(0, 1).forEach((d) => earn.push([d, s]));
    (f.dvd || []).filter(([d]) => d >= addD(td, -90) && d <= td).forEach(([d, a]) => recent.push([d, s, a]));
    (f.split || []).filter(([d]) => d >= addD(td, -365)).forEach(([d, r]) => splits.push([d, s, r]));
  });
  exd.sort((a, b) => (a[0] < b[0] ? -1 : 1)); earn.sort((a, b) => (a[0] < b[0] ? -1 : 1)); recent.sort((a, b) => (a[0] > b[0] ? -1 : 1)); splits.sort((a, b) => (a[0] > b[0] ? -1 : 1));
  const byQ = {}; stocks.forEach(([s, f]) => { const q = lastQ(f); if (q) (byQ[q] = byQ[q] || []).push(s); });
  const qs = Object.keys(byQ).sort().reverse(), newest = qs[0];
  const lag = qs.slice(1).flatMap((q) => byQ[q].map((s) => [q, s])).sort((a, b) => (b[1].flow.avg_val20 || 0) - (a[1].flow.avg_val20 || 0));
  const dl = nextDeadlines(td);
  const tbl = (rows, head, empty) => `<div class="tw"><table><thead><tr><th>Tanggal</th><th>Ticker</th><th>Nama</th><th>${head[0]}</th><th class="r">${head[1] || ""}</th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="mut">${empty}</td></tr>`}</tbody></table></div>`;
  root.innerHTML = `<div class="grid g2">
    <div class="stack">
      <div class="panel"><h3>Ex-Dividen Mendatang <span class="fn">beli paling lambat sehari sebelum ex-date untuk dapat dividen</span></h3><div class="pb">
        ${tbl(exd.map(([d, s, f]) => { const c = f.cal || {}, last = (f.dvd || []).slice(-1)[0]; return row(d, s, `ex-date${c.pay ? " · bayar " + fmtD(c.pay) : ""}`, last ? `terakhir Rp${dvA(last[1])}` : ""); }).join(""), ["Event", "Dividen sebelumnya"], "Tidak ada ex-date mendatang di data Yahoo.")}</div></div>
      <div class="panel"><h3>Jadwal Rilis Laporan Keuangan <span class="fn">perkiraan Yahoo Finance</span></h3><div class="pb">
        ${tbl(earn.slice(0, 50).map(([d, s]) => row(d, s, d < td ? "baru lewat" : "rilis laporan")).join(""), ["Event"], "Yahoo belum punya perkiraan tanggal rilis berikutnya.")}
        <div class="note">Batas waktu menurut POJK 14/2022: laporan tahunan paling lambat akhir bulan ketiga setelah tutup buku; laporan tengah tahunan akhir bulan pertama (tanpa audit), kedua (ditelaah akuntan), atau ketiga (diaudit). ${dl.map((x) => `<b>${x.lab}</b>: ${fmtD(x.d1)}${x.d3 ? " – " + fmtD(x.d3) : ""}`).join(" · ")}.</div></div></div>
      <div class="panel"><h3>Stock Split 12 Bulan Terakhir</h3><div class="pb">${tbl(splits.map(([d, s, r]) => row(d, s, r >= 1 ? `pemecahan 1 : ${num(r, r % 1 ? 2 : 0)}` : `penggabungan ${num(1 / r, 0)} : 1`)).join(""), ["Rasio"], "Tidak ada stock split di data Yahoo.")}</div></div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Dividen 90 Hari Terakhir <span class="fn">menurut ex-date</span></h3><div class="pb">
        ${tbl(recent.slice(0, 60).map(([d, s, a]) => row(d, s, `Rp${dvA(a)} per saham`, s.last ? `yield ${pr(a / s.last, 1)}` : "")).join(""), ["Dividen", "vs harga sekarang"], "Tidak ada dividen dalam 90 hari terakhir.")}</div></div>
      <div class="panel"><h3>Status Laporan Kuartalan <span class="fn">periode terbaru yang ada di Yahoo</span></h3><div class="pb">
        <div class="tiles" style="margin-bottom:8px">${qs.slice(0, 4).map((q) => `<div class="tile"><div class="l">${q}</div><div class="v">${byQ[q].length}</div><div class="small mut">saham</div></div>`).join("")}</div>
        ${lag.length ? `<div class="small" style="margin-bottom:4px">Belum ada laporan ${newest} di Yahoo (urut nilai transaksi):</div><div class="tw" style="max-height:260px"><table><tbody>${lag.slice(0, 60).map(([q, s]) => `<tr data-t="${s.ticker}"><td class="tk">${s.ticker}</td><td class="mut">${esc(s.name.slice(0, 24))}</td><td class="r">terakhir ${q}</td></tr>`).join("")}</tbody></table></div>` : ""}
        <div class="note">"Belum ada di Yahoo" tidak selalu berarti emiten terlambat lapor — Yahoo kadang telat memperbarui. Cek keterbukaan informasi di idx.co.id sebelum menyimpulkan.</div></div></div>
    </div></div>
    <div class="note">Sumber: Yahoo Finance (diperbarui ± seminggu sekali per saham). RUPS, rights issue, dan tender offer belum tersedia dari sumber gratis ini.</div>`;
}
function tabDvd(s, f) {
  if (!f) return `<div class="grid g21"><div class="stack">${noFund(s)}</div><div class="stack">${modelBox(s)}</div></div>`;
  const dv = (f.dvd || []).slice().sort((a, b) => (a[0] < b[0] ? -1 : 1)), c = f.cal || {}, td = todayStr();
  const yr = {}; dv.forEach(([d, a]) => { const y = d.slice(0, 4); yr[y] = (yr[y] || 0) + a; });
  const ys = Object.keys(yr).sort(), mx = Math.max(1, ...Object.values(yr));
  const nx = [c.exdiv, f.exdiv].filter((d) => d && d >= td).sort()[0];
  const last12 = dv.filter(([d]) => d > addD(td, -365)).reduce((a, [, v]) => a + v, 0);
  const cg = ys.length >= 3 && yr[ys[ys.length - 2]] > 0 && yr[ys[0]] > 0 ? Math.pow(yr[ys[ys.length - 2]] / yr[ys[0]], 1 / (ys.length - 2)) - 1 : null;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Dividen per Tahun <span class="fn">menurut ex-date · Rp per saham</span></h3><div class="pb">
      ${ys.length ? `<div class="bcs" style="height:170px">${ys.map((y) => `<div class="bc"><div class="bw"><i style="height:${(yr[y] / mx) * 100}%;background:${COL.up}"></i></div><span>${y}</span><b>${dvA(yr[y])}</b></div>`).join("")}</div>
      <div class="tw" style="margin-top:10px"><table><thead><tr><th>Tahun</th><th class="r">Dividen / saham</th><th class="r">Yield di harga sekarang</th><th class="r">Pembayaran</th></tr></thead><tbody>
        ${ys.slice().reverse().map((y) => `<tr><td class="b">${y}</td><td class="r">Rp${dvA(yr[y])}</td><td class="r">${s.last ? pr(yr[y] / s.last, 1) : "–"}</td><td class="r mut">${dv.filter(([d]) => d.startsWith(y)).length}x</td></tr>`).join("")}</tbody></table></div>`
      : `<span class="mut">Tidak ada riwayat dividen ${s.ticker} di Yahoo.</span>`}
      <div class="note">Tahun berjalan bisa belum lengkap. Yield di sini memakai harga sekarang, bukan harga saat dividen dibagikan.</div></div></div>
    <div class="panel"><h3>Riwayat Pembayaran</h3><div class="pb"><div class="tw"><table><thead><tr><th>Ex-date</th><th class="r">Dividen / saham</th></tr></thead><tbody>
      ${dv.slice().reverse().map(([d, a]) => `<tr><td>${fmtD(d)}</td><td class="r">Rp${dvA(a)}</td></tr>`).join("") || `<tr><td colspan="2" class="mut">–</td></tr>`}</tbody></table></div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Ringkasan Dividen</h3><div class="pb"><dl class="kv small">
      <dt>Ex-date berikutnya</dt><dd class="${nx ? "amb b" : "mut"}">${nx ? fmtD(nx) : "belum diumumkan di Yahoo"}</dd>${c.pay ? `<dt>Tanggal bayar</dt><dd>${fmtD(c.pay)}</dd>` : ""}
      <dt>Dividen 12 bln terakhir</dt><dd>${last12 ? "Rp" + dvA(last12) + ` (yield ${pr(last12 / s.last, 1)})` : "–"}</dd>
      <dt>Payout ratio</dt><dd>${f.payout != null && f.payout >= 0 && f.payout < 3 ? pr(f.payout, 0) : "–"}</dd>
      <dt>Pertumbuhan dividen/tahun</dt><dd class="${cls(cg)}">${cg == null ? "–" : pr(cg, 1)} ${cg == null ? "" : `<span class="mut">(${ys[0]}–${ys[ys.length - 2]})</span>`}</dd>
      <dt>Rilis laporan berikutnya</dt><dd>${(c.earn || []).filter((d) => d >= td)[0] ? fmtD(c.earn.filter((d) => d >= td)[0]) + " <span class=\"mut\">(perkiraan Yahoo)</span>" : "–"}</dd>
      <dt>Laporan terakhir di Yahoo</dt><dd>${lastQ(f) || "–"}</dd>
      ${(f.split || []).length ? `<dt>Stock split</dt><dd>${f.split.map(([d, r]) => `${fmtD(d)} (${r >= 1 ? "1:" + num(r, r % 1 ? 2 : 0) : num(1 / r, 0) + ":1"})`).join(", ")}</dd>` : ""}</dl>
      <div class="note">Riwayat dividen dari Yahoo memakai harga yang belum disesuaikan stock split; setelah split, dividen lama bisa tampak lebih besar.</div></div></div>
    ${modelBox(s)}
  </div></div>`;
}

/* ================= INF (inflow lanjutan, tab di halaman saham) ================= */
function chipSvg(ch, px) {
  const n = ch.p.length, H = 360, W = 420, bh = H / n, mx = Math.max(...ch.w), L = 64;
  const y = (p) => H - ((p - ch.p[0]) / (ch.p[n - 1] - ch.p[0] || 1)) * (H - bh) - bh / 2;
  let g = "";
  ch.p.forEach((p, i) => { const w = (ch.w[i] / mx) * (W - L - 8); g += `<rect x="${L}" y="${(H - (i + 1) * bh).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, bh - 0.6).toFixed(1)}" fill="${p <= px ? COL.up : COL.down}" opacity="${p >= ch.band[0] && p <= ch.band[1] ? 0.85 : 0.4}"/>`; });
  for (let i = 0; i < n; i += Math.max(1, Math.round(n / 8))) g += `<text x="${L - 6}" y="${(H - (i + 0.5) * bh + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="#8c8c8c">${num(ch.p[i], ch.p[i] < 100 ? 1 : 0)}</text>`;
  const ln = (p, col, lab, dash) => { if (p < ch.p[0] || p > ch.p[n - 1]) return ""; const yy = y(p).toFixed(1); return `<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="${col}" stroke-width="1.3" ${dash ? 'stroke-dasharray="4 3"' : ""}/><text x="${W - 2}" y="${yy - 3}" text-anchor="end" font-size="10.5" fill="${col}">${lab}</text>`; };
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:${H}px">${g}${ln(ch.avg, "#ddd", "modal rata-rata " + num(ch.avg), true)}${ln(px, COL.s1, "harga " + num(px))}</svg>`;
}
function tabInf(s) {
  const x = s.fx, ch = s.series && s.series.chip;
  if (!x) return `<div class="grid g21"><div class="stack"><div class="callout">Data inflow lanjutan belum tersedia untuk ${s.ticker}.</div></div><div class="stack">${modelBox(s)}</div></div>`;
  const pc2 = (v, d = 1) => (v == null ? "–" : pct(v, d));
  const ex = (v) => (v == null ? null : Math.exp(v) - 1);
  const tug = x.tug != null ? ex(x.tug) : null;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Modal Pemegang <span class="fn">perkiraan harga beli pemegang saham sekarang · 250 hari</span></h3><div class="pb">
      <div class="tiles" style="margin-bottom:8px">
        <div class="tile"><div class="l">Modal rata-rata pemegang</div><div class="v">${num(ch ? ch.avg : x.cost)}</div></div>
        <div class="tile"><div class="l">Harga vs modal</div><div class="v ${cls(x.prem)}">${pc2(x.prem)}</div></div>
        ${ch ? `<div class="tile"><div class="l">Pemegang yang untung</div><div class="v ${ch.profit >= 0.5 ? "up" : "down"}">${pr(ch.profit, 0)}</div></div>
        <div class="tile"><div class="l">Zona 70% modal</div><div class="v" style="font-size:13px">${num(ch.band[0])} – ${num(ch.band[1])}</div></div>` : ""}</div>
      ${ch ? chipSvg(ch, s.last) : `<span class="mut small">Profil hanya dibuat untuk saham likuid.</span>`}
      <div class="lg" style="margin-top:4px"><span><i style="background:${COL.up}"></i>modal di bawah harga (pemegang untung)</span><span><i style="background:${COL.down}"></i>modal di atas harga (pemegang rugi)</span><span>warna tebal = 70% modal terkumpul</span></div>
      <div class="note">${ch ? `Tumpukan modal terbesar di sekitar <b>${ch.peaks.map((p) => num(p)).join(", ")}</b>. Tumpukan di atas harga sekarang cenderung jadi tekanan jual (pemegang ingin balik modal); tumpukan di bawah harga cenderung jadi penyangga. ` : ""}Di backtest, syarat "harga di atas modal pemegang" sedikit menurunkan drawdown (−20,8% vs −22,4%) tapi juga CAGR, jadi tidak dipakai di model. Dihitung dari volume ÷ free float${x.est ? " (free float saham ini tidak tersedia, diperkirakan dari volume)" : ""}: tiap hari porsi yang berpindah tangan dianggap dibeli ulang di kisaran harga hari itu.</div></div></div>
    <div class="panel"><h3>Siang vs Semalam <span class="fn">return kumulatif, ${s.series ? s.series.c.length : "–"} hari bursa</span></h3><div class="pb">
      <div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">Semalam 20H / 60H</div><div class="v"><span class="${cls(x.on20)}">${pc2(ex(x.on20))}</span> / <span class="${cls(x.on60)}">${pc2(ex(x.on60))}</span></div></div>
        <div class="tile"><div class="l">Siang 20H / 60H</div><div class="v"><span class="${cls(x.id20)}">${pc2(ex(x.id20))}</span> / <span class="${cls(x.id60)}">${pc2(ex(x.id60))}</span></div></div>
        <div class="tile"><div class="l">Siang − semalam 60H</div><div class="v ${cls(tug)}">${pc2(tug)}</div></div></div>
      <div id="inf-ch" style="height:240px"></div>
      <div class="lg" style="margin-top:6px"><span><i style="background:${COL.s2}"></i>Semalam (close → open)</span><span><i style="background:${COL.s1}"></i>Siang (open → close)</span></div>
      <div class="note">${x.id60 > 0 && x.on60 < 0 ? "Pola tarik-menarik: harga naik selama jam bursa tapi turun di pembukaan — pembeli di jam bursa (cenderung institusi) menyerap penjual pembukaan (cenderung ritel)." : x.id60 < 0 && x.on60 > 0 ? "Kebalikannya: naik di pembukaan lalu dijual selama jam bursa — pembeli pembukaan didistribusikan di siang hari." : "Tidak ada pola tarik-menarik yang jelas."} Dasar: Lou, Polk & Skouras (2019). Di backtest 10 tahun, metode ini sebagai syarat tambahan <b>tidak</b> memperbaiki model.</div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Effort vs Result <span class="fn">serapan Wyckoff · 20 hari bursa</span></h3><div class="pb">
      <div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">Serapan beli</div><div class="v up">${num(x.abs_b)}</div></div><div class="tile"><div class="l">Serapan jual</div><div class="v down">${num(x.abs_s)}</div></div>
        <div class="tile"><div class="l">Bersih</div><div class="v ${cls(x.absb)}">${x.absb > 0 ? "+" : ""}${num(x.absb)}</div></div></div>
      ${(x.absdays || []).length ? `<div class="small">${x.absdays.slice().reverse().map(([d, k]) => `<div class="arow"><span class="mut">${fmtD(d)}</span><span class="${k > 0 ? "up" : "down"}" style="flex:1">${k > 0 ? "serapan beli — ditutup di paruh atas" : "serapan jual — ditutup di paruh bawah"}</span></div>`).join("")}</div>` : `<span class="mut small">Tidak ada hari serapan dalam 20 hari terakhir.</span>`}
      <div class="note">Hari serapan = volume ≥ 1,5× rata-rata 20 hari tapi rentang harga ≤ 0,8× ATR: banyak transaksi, harga hampir tidak bergerak, artinya ada pihak besar yang menampung. Di backtest, syarat "tanpa serapan jual bersih" sempat terlihat bagus di satu setelan, tapi tidak stabil saat ambangnya diubah (hanya 4 dari 27 setelan lebih baik), jadi tidak dipakai di model.</div></div></div>
    <div class="panel"><h3>Rotasi Free Float</h3><div class="pb">
      <div class="tiles" style="margin-bottom:8px"><div class="tile"><div class="l">Free float berpindah tangan</div><div class="v">${x.rot == null ? "–" : num(x.rot, 2) + "x"}</div></div><div class="tile"><div class="l">Sejak harga terendah</div><div class="v">${x.rotd == null ? "–" : num(x.rotd) + " hari"}</div></div></div>
      <div class="note">Jumlah volume sejak low 120 hari dibagi free float. ${x.rot >= 1 ? "Sudah lebih dari sekali berputar: pemegang lama yang mau keluar kemungkinan besar sudah keluar." : x.rot != null ? "Belum sekali berputar: masih banyak pemegang lama dari harga yang lebih tinggi." : ""}${x.est ? " Free float saham ini diperkirakan dari volume." : ""} Di backtest, syarat rotasi tidak memperbaiki model.</div></div></div>
    ${modelBox(s)}
  </div></div>`;
}

// ---- MC: Monte Carlo (GARCH(1,1) + filtered historical simulation) & volatilitas — engine/volmc.py ----
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function mcSim(s, H, drift, N = 3000) {
  const v = s.series.vol, g = v.g, Z = v.z, P0 = s.last, L = s.levels || {};
  const mu = drift === "hist" ? g.mu : 0, up = Math.log(1 + v.lim.ara), dn = Math.log(1 - v.lim.arb);
  let seed = 7; for (const ch of s.ticker) seed = seed * 31 + ch.charCodeAt(0);
  const R = rng(seed + H * 1000 + (drift === "hist" ? 1 : 0));
  const M = new Float32Array(N * H), fin = new Float32Array(N);
  let tp1 = 0, tp2 = 0, sl = 0, sl2 = 0, upc = 0;
  for (let i = 0; i < N; i++) {
    let s2 = g.s1 * g.s1, p = P0, carry = 0, done1 = false, hitSl = false, hit1 = false, hit2 = false;
    for (let d = 0; d < H; d++) {
      const e = Math.sqrt(s2) * Z[(R() * Z.length) | 0];
      let r = mu + e + carry; carry = 0;
      if (r > up) { carry = r - up; r = up; } else if (r < dn) { carry = r - dn; r = dn; }   // ARA/ARB: sisa geraknya pindah ke hari berikutnya
      p *= Math.exp(r); M[i * H + d] = p;
      s2 = g.w + (g.a + (g.g || 0) * (e < 0)) * e * e + g.b * s2;   // GJR: hari turun menambah volatilitas lebih banyak
      if (!done1 && L.sl && p <= L.sl) { hitSl = true; done1 = true; }
      if (!done1 && L.tp1 && p >= L.tp1) { hit1 = true; }
      if (!done1 && L.tp2 && p >= L.tp2) { hit2 = true; done1 = true; }
    }
    fin[i] = p; if (p > P0) upc++;
    if (hit1) tp1++; if (hit2) tp2++; if (hitSl && !hit1) sl++; if (hitSl) sl2++;
  }
  const qs = [0.05, 0.25, 0.5, 0.75, 0.95], band = qs.map(() => []), col = new Float32Array(N);
  for (let d = 0; d < H; d++) { for (let i = 0; i < N; i++) col[i] = M[i * H + d]; col.sort(); qs.forEach((q, k) => band[k].push(col[Math.min(N - 1, Math.floor(q * N))])); }
  const sf = Float32Array.from(fin).sort(), q = (x) => sf[Math.min(N - 1, Math.floor(x * N))];
  const rets = Array.from(sf, (x) => x / P0 - 1), k5 = Math.floor(0.05 * N);
  const es = rets.slice(0, Math.max(k5, 1)).reduce((a, b) => a + b, 0) / Math.max(k5, 1);
  return { N, H, band, p5: q(0.05), p25: q(0.25), p50: q(0.5), p75: q(0.75), p95: q(0.95), up: upc / N, var95: q(0.05) / P0 - 1, es95: es, tp1: tp1 / N, tp2: tp2 / N, sl: sl / N, sl2: sl2 / N, rets };
}
function garchTerm(g, h) {   // rata-rata volatilitas (tahunan) yang diharapkan GARCH untuk h hari ke depan
  const ps = g.a + (g.g || 0) / 2 + g.b, V = ps < 1 ? g.w / (1 - ps) : g.s1 * g.s1; let tot = 0;
  for (let k = 1; k <= h; k++) tot += V + Math.pow(ps, k - 1) * (g.s1 * g.s1 - V);
  return Math.sqrt((tot / h) * 250);
}
function fanSvg(s, r) {
  const W = 760, Hh = 260, padL = 8, padR = 64, padT = 10, padB = 22, past = s.series.c.slice(-60), P0 = s.last, L = s.levels || {};
  const all = past.concat(r.band[0], r.band[4]), lo = Math.min(...all) * 0.98, hi = Math.max(...all) * 1.02;
  const nx = past.length + r.H, X = (i) => padL + (i / (nx - 1)) * (W - padL - padR), Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (Hh - padT - padB);
  const off = past.length - 1, line = (arr, o) => arr.map((v, i) => `${X(i + o).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = (a, b) => `M${X(off)},${Y(P0)} ` + a.map((v, i) => `L${X(i + off + 1).toFixed(1)},${Y(v).toFixed(1)}`).join(" ") + " " + b.slice().reverse().map((v, i) => `L${X(off + b.length - i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ") + "Z";
  const hl = (v, c, t) => (v ? `<line x1="${X(off)}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke="${c}" stroke-dasharray="4 3" stroke-width="1"/><text x="${W - padR + 4}" y="${Y(v) + 4}" fill="${c}" font-size="11">${t} ${num(v)}</text>` : "");
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;height:auto;display:block" aria-label="Kipas simulasi harga">
    <path d="${area(r.band[0], r.band[4])}" fill="rgba(255,160,40,.10)"/><path d="${area(r.band[1], r.band[3])}" fill="rgba(255,160,40,.22)"/>
    <polyline points="${line(past, 0)}" fill="none" stroke="#e6e6e6" stroke-width="1.5"/>
    <polyline points="${X(off)},${Y(P0)} ${line(r.band[2], off + 1)}" fill="none" stroke="#ffa028" stroke-width="2"/>
    <line x1="${X(off)}" x2="${X(off)}" y1="${padT}" y2="${Hh - padB}" stroke="#444"/>
    <text x="${X(off) - 4}" y="${Hh - 6}" fill="#8c8c8c" font-size="11" text-anchor="end">hari ini</text><text x="${W - padR}" y="${Hh - 6}" fill="#8c8c8c" font-size="11" text-anchor="end">+${r.H} hari bursa</text>
    <text x="${W - padR - 4}" y="${Y(r.band[4][r.H - 1]) - 6}" fill="#c8c8c8" font-size="11" text-anchor="end">P95 ${num(r.band[4][r.H - 1])}</text><text x="${W - padR - 4}" y="${Y(r.band[0][r.H - 1]) + 14}" fill="#c8c8c8" font-size="11" text-anchor="end">P5 ${num(r.band[0][r.H - 1])}</text><text x="${W - padR - 4}" y="${Y(r.band[2][r.H - 1]) - 6}" fill="#ffa028" font-size="11" text-anchor="end">median ${num(r.band[2][r.H - 1])}</text>
  </svg>`;
}
function histSvg(r) {
  const W = 760, Hh = 150, nb = 40, xs = r.rets, lo = xs[Math.floor(xs.length * 0.005)], hi = xs[Math.floor(xs.length * 0.995)], w = (hi - lo) / nb || 1e-9, cnt = new Array(nb).fill(0);
  xs.forEach((x) => { const k = Math.min(nb - 1, Math.max(0, Math.floor((x - lo) / w))); cnt[k]++; });
  const mx = Math.max(...cnt), bw = (W - 16) / nb, X0 = (v) => 8 + ((v - lo) / (hi - lo)) * (W - 16);
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;height:auto;display:block" aria-label="Sebaran return simulasi">
    ${cnt.map((c, i) => { const x0 = lo + i * w, h = (c / mx) * (Hh - 30); return `<rect x="${(8 + i * bw).toFixed(1)}" y="${(Hh - 20 - h).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="${x0 + w / 2 < r.var95 ? COL.down : x0 + w / 2 < 0 ? "#7a3a3a" : "#2f7a52"}"/>`; }).join("")}
    ${lo < 0 && hi > 0 ? `<line x1="${X0(0)}" x2="${X0(0)}" y1="4" y2="${Hh - 20}" stroke="#e6e6e6" stroke-dasharray="3 3"/>` : ""}
    <text x="8" y="${Hh - 4}" fill="#8c8c8c" font-size="11">${pct(lo, 0)}</text><text x="${W - 8}" y="${Hh - 4}" fill="#8c8c8c" font-size="11" text-anchor="end">${pct(hi, 0)}</text>
    <text x="${Math.max(X0(r.var95), 60)}" y="14" fill="${COL.down}" font-size="11" text-anchor="end">VaR95 ${pct(r.var95, 1)} ◂</text>
  </svg>`;
}
const QMS = [["ring", "Ringkasan"], ["sim", "Monte Carlo"], ["vol", "Volatilitas & GARCH"], ["fac", "Faktor & beta"], ["reg", "Rezim (HMM)"], ["beh", "Perilaku harga"], ["tail", "Ekor & lompatan"], ["liq", "Likuiditas & eksekusi"], ["kelly", "Kelly & ukuran posisi"], ["sent", "Sentimen saham"]];
const pc1 = (x, d = 1) => (x == null || !isFinite(x) ? "–" : pct(x, d).replace("+", ""));
const tl = (l, v, sub, cls = "") => `<div class="tile"><div class="l">${l}</div><div class="v ${cls}">${v}</div>${sub ? `<div class="small mut">${sub}</div>` : ""}</div>`;
const tv = (t) => (t == null ? "" : Math.abs(t) >= 2.58 ? "***" : Math.abs(t) >= 1.96 ? "**" : Math.abs(t) >= 1.65 ? "*" : "");
function qmPos(s) {   // ukuran posisi dari pengaturan PORT (sama dengan tab GP)
  const L = s.levels || {}, p = Object.assign(portDefaults(), store.get("port", {})), rps = (L.entry_high || s.last) - (L.sl || 0);
  const lots = rps > 0 && L.sl ? Math.max(0, Math.floor(Math.min((p.equity * p.risk / 100) / rps, (p.equity * p.maxw / 100) / L.entry_high) / 100)) : Math.floor((p.equity * p.maxw / 100) / s.last / 100);
  return { lots, rp: lots * 100 * (L.entry_high || s.last), eq: p.equity };
}
function tabQm(s) {
  const v = s.series && s.series.vol, q = (s.series && s.series.qm) || {};
  if (!v && !q.fac) return `<div class="grid g21"><div class="stack"><div class="callout">Data model kuant belum tersedia untuk ${s.ticker} (butuh ±1 tahun histori).</div></div><div class="stack">${modelBox(s)}</div></div>`;
  const cur = S.qms || "ring";
  const nav = `<div class="filters qmnav">${QMS.map(([k, l]) => `<button data-qms="${k}" class="${cur === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const body = { ring: qmRing, sim: qmSim, vol: qmVol, fac: qmFac, reg: qmReg, beh: qmBeh, tail: qmTail, liq: qmLiq, kelly: qmKelly, sent: qmSent }[cur](s, v, q);
  return nav + body;
}
function qmVerdicts(s, v, q) {   // tiap model -> Positif / Netral / Negatif + alasan satu kalimat
  const f = q.fac || {}, c1 = f.capm1y || {}, h = q.hmm, b = q.beh || {}, t = q.tail || {}, l = q.liq || {}, g = v && v.g;
  const gate = S.d.market.gate ? S.d.market.gate.open : true, out = [];
  const add = (model, res, why, go) => out.push({ model, res, why, go });
  if (g) { const now = g.s1 * Math.sqrt(250), r = now / g.lr;
    add("Volatilitas (GJR-GARCH)", r < 0.9 ? 1 : r > 1.2 ? -1 : 0, r < 0.9 ? `lebih tenang dari biasanya (${pc1(now, 0)} vs normal ${pc1(g.lr, 0)})` : r > 1.2 ? `lebih bergejolak dari biasanya (${pc1(now, 0)} vs normal ${pc1(g.lr, 0)})` : `normal (${pc1(now, 0)}/thn)`, "vol"); }
  if (c1.beta != null) { const bb = c1.beta;
    const res = gate ? (bb > 1.2 ? 1 : bb < 0.8 ? 0 : 0) : (bb > 1.2 ? -1 : bb < 0.8 ? 1 : 0);
    add("Beta ke IHSG", res, `beta ${num(bb, 2)} — ${bb > 1.2 ? "bergerak lebih kencang dari IHSG" : bb < 0.8 ? "lebih tenang dari IHSG" : "mirip IHSG"}${gate ? "" : " (pasar sedang lemah)"}`, "fac"); }
  if (f.beta_dn != null && f.beta_up != null) { const r = f.beta_dn / (f.beta_up || 1e-9);
    add("Sensitivitas saat pasar turun", r > 1.15 ? -1 : r < 0.85 ? 1 : 0, r > 1.15 ? `turun lebih dalam saat IHSG turun (beta ${num(f.beta_dn, 2)} vs naik ${num(f.beta_up, 2)})` : r < 0.85 ? `lebih tahan saat IHSG turun (beta ${num(f.beta_dn, 2)} vs naik ${num(f.beta_up, 2)})` : "sama saat naik maupun turun", "fac"); }
  if (f.ff) { const ta = f.ff.t_alpha || 0;
    add("Alfa (model faktor)", ta >= 1.96 ? 1 : ta <= -1.96 ? -1 : 0, ta >= 1.96 ? `kinerja di atas yang dijelaskan faktor (${pct(f.ff.alpha, 0)}/thn, nyata)` : ta <= -1.96 ? `kinerja di bawah yang dijelaskan faktor (${pct(f.ff.alpha, 0)}/thn, nyata)` : "tidak beda nyata dari yang dijelaskan faktor", "fac"); }
  if (h) { const ok = h.vol[1] / h.vol[0] >= 1.3;
    add("Rezim (HMM)", !ok ? 0 : h.now < 0.3 ? 1 : h.now > 0.7 ? -1 : 0, !ok ? "dua rezim tidak terpisah jelas" : h.now < 0.3 ? `di rezim tenang (peluang bergejolak ${pc1(h.now, 0)})` : h.now > 0.7 ? `di rezim bergejolak (${pc1(h.now, 0)})` : `transisi (peluang bergejolak ${pc1(h.now, 0)})`, "reg"); }
  if (b.label) { const up = (b.dev || 0) > 0, z = b.dev_z || 0;
    const res = b.label === "trending" ? (up ? 1 : -1) : b.label === "mean-reverting" ? (z > 1 ? -1 : z < -1 ? 1 : 0) : 0;
    add("Perilaku harga", res, b.label === "trending" ? `cenderung berlanjut dan harga ${up ? "di atas" : "di bawah"} MA50` : b.label === "mean-reverting" ? `cenderung berbalik; harga ${z > 1 ? "sudah jauh di atas" : z < -1 ? "sudah jauh di bawah" : "dekat"} rata-ratanya` : "gerak harga tidak beda dari acak", "beh"); }
  const var99 = t.evt ? t.evt.var99 : t.var99 ? t.var99.hist : null;
  if (var99 != null) add("Risiko ekor (VaR 99%)", var99 < 0.05 ? 1 : var99 > 0.08 ? -1 : 0, `hari terburuk 1 dari 100 ≈ ${pc1(-var99, 1)}${t.evt && t.evt.xi > 0.25 ? ", ekor gemuk" : ""}`, "tail");
  if (t.jump != null) { const bad = (t.ara_days || 0) >= 3 || t.jump > 0.3, good = (t.ara_days || 0) === 0 && t.jump < 0.1;
    add("Lompatan harga", bad ? -1 : good ? 1 : 0, `${t.ara_days || 0} hari ARA, ${pc1(t.jump, 0)} gerak dari lompatan (1 thn)${bad ? " — stop loss bisa tergelincir" : ""}`, "tail"); }
  if (t.dd && t.dd.now != null) add("Drawdown", t.dd.now > -0.1 ? 1 : t.dd.now < -0.3 ? -1 : 0, `${pc1(t.dd.now, 0)} dari puncak 3 thn`, "tail");
  if (l.adv20) { const ps = qmPos(s), part = ps.rp / l.adv20, rules = S.d.rules || {}, fee = (rules.fee_buy || 0.0015) + (rules.fee_sell || 0.0025);
    const cost = g ? 2 * g.s1 * Math.sqrt(part) + (l.cs || 0) + fee : null;
    add("Likuiditas & biaya", part < 0.05 && (cost == null || cost < 0.008) ? 1 : part > 0.2 || cost > 0.015 ? -1 : 0, `posisi ${pc1(part, 1)} volume harian, biaya bolak-balik ≈ ${pc1(cost, 2)}`, "liq"); }
  const P = S.d.market.prob, st = P && s.prob && P.states[s.prob.st], L = s.levels || {};
  if (st && st.up20 != null && P.states.all) { const d = st.up20 - P.states.all.up20;
    add("Peluang historis sinyal", d > 0.03 ? 1 : d < -0.02 ? -1 : 0, `sinyal ${st.label}: naik 20 hari ${pc1(st.up20, 0)} vs rata-rata ${pc1(P.states.all.up20, 0)}`, "kelly"); }
  if (st && st.tp1 != null && st.sl1 != null && L.sl && L.tp1) { const en = L.entry_high || s.last, risk = en - L.sl, rules = S.d.rules || {}, fee = (rules.fee_buy || 0.0015) + (rules.fee_sell || 0.0025), fr = fee / (risk / en);
    const k = kelly3(st.tp1, st.sl1, (L.tp1 - en) / risk - fr, 1 + fr);
    add("Kelly rencana trade (TP1)", k > 0.005 ? 1 : k < 0 ? -1 : 0, k > 0.005 ? `ada keunggulan: Kelly ${pct(k, 1)} modal` : k < 0 ? `tidak ada keunggulan (Kelly ${pct(k, 1)})` : "keunggulan tipis", "kelly"); }
  const k = (S.d.backtest || {}).kelly, pp = Object.assign(portDefaults(), store.get("port", {}));
  if (k && k.full != null) { const fr = k.full > 0 ? pp.risk / 100 / k.full : null;
    add("Ukuran posisi vs Kelly model", fr != null && fr <= 0.5 ? 1 : fr == null || fr > 1 ? -1 : 0, fr == null ? "backtest belum menunjukkan keunggulan" : `risiko ${pp.risk}%/trade = ${num(fr * 100, 0)}% dari Kelly${fr <= 0.5 ? " (aman)" : fr > 1 ? " (berlebihan)" : ""}`, "kelly"); }
  const sx = s.sx, sm = (S.d.market.sent2 || {}).stock_metrics || {};
  if (sx) { const e60 = (sm.ext20 || {})["60"] || {}, q20 = (sm.ew || {})["20"] || {};
    const hot = !!(e60.pass && (e60.ic || 0) < 0 && (sx.extp || 0) >= 90 && (sx.ext || 0) >= 2), cold = !!(sx.q1 && (q20.t_spread || 0) >= 1.96);
    const r60 = (sm.ridge || {})["60"] || {}, rok = !!(r60.pass && (r60.ic || 0) > 0), rd = sx.rdg;
    const good = rok && rd != null && rd >= 80, bad = hot || cold || (rok && rd != null && rd <= 20);
    add("Sentimen saham", bad ? -1 : good ? 1 : 0, hot ? `sering melonjak ekstrem (${num(sx.ext, 0)} hari bersih/20H) — historis tertinggal 60 hari` : cold ? "paling ditinggalkan (kuintil terdingin) — historis tertinggal" : rok && rd != null && rd <= 20 ? `ridge ${num(rd, 0)}/100 — kelompok yang historis paling tertinggal` : good ? `ridge ${num(rd, 0)}/100 — kelompok yang historis mengungguli saham lain` : `ridge ${num(rd ?? sx.sc, 0)}/100 — tengah`, "sent"); }
  return out;
}
const QMBEST = {
  "Volatilitas (GJR-GARCH)": "lebih tenang dari normalnya sendiri",
  "Beta ke IHSG": "pasar kuat: beta di atas 1,2 · pasar lemah: beta di bawah 0,8",
  "Sensitivitas saat pasar turun": "turunnya lebih kecil dari naiknya saat IHSG bergerak",
  "Alfa (model faktor)": "alfa positif dan nyata (bukan kebetulan)",
  "Rezim (HMM)": "di rezim tenang (peluang bergejolak di bawah 30%)",
  "Perilaku harga": "tren naik yang berlanjut, atau harga jauh di bawah rata-rata saat cenderung berbalik",
  "Risiko ekor (VaR 99%)": "hari terburuk 1 dari 100 tidak lebih dalam dari −5%",
  "Lompatan harga": "tanpa hari ARA dan gerak dari lompatan di bawah 10%",
  "Drawdown": "kurang dari 10% di bawah puncak 3 tahun",
  "Likuiditas & biaya": "posisi di bawah 5% volume harian, biaya bolak-balik di bawah 0,8%",
  "Peluang historis sinyal": "peluang naik 20 hari lebih tinggi ≥ 3 poin dari rata-rata",
  "Kelly rencana trade (TP1)": "Kelly positif (ada keunggulan)",
  "Ukuran posisi vs Kelly model": "risiko per trade ≤ ½ Kelly",
  "Sentimen saham": "skor ridge ≥ 80 tanpa lonjakan ekstrem",
};
function qmRing(s, v, q) {
  const vs = qmVerdicts(s, v, q), n = (x) => vs.filter((r) => r.res === x).length;
  const LAB = { 1: ["Positif", "pos"], 0: ["Netral", "neu"], "-1": ["Negatif", "neg"] };
  const tot = vs.length || 1, bar = [[1, COL.up], [0, "#666"], [-1, COL.down]].map(([x, c]) => `<span style="width:${(n(x) / tot) * 100}%;background:${c}"></span>`).join("");
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Ringkasan Model Kuant <span class="fn">${s.ticker} · klik baris untuk detail</span></h3><div class="pb">
      <div class="qmcount"><b class="up">${n(1)} positif</b><b class="mut">${n(0)} netral</b><b class="down">${n(-1)} negatif</b></div>
      <div class="qmbar">${bar}</div>
      <div class="qmlist">${vs.map((r) => { const [lb, cl] = LAB[r.res]; return `<div class="qmrow" data-qms="${r.go}"><span class="qmm">${esc(r.model)}</span><span class="qmv ${cl}">${lb}</span><span class="qmw"><b>Sekarang:</b> ${r.why}${QMBEST[r.model] ? `<br><span class="mut">Kondisi terbaik: ${QMBEST[r.model]}</span>` : ""}</span></div>`; }).join("")}</div>
      <div class="small mut" style="margin-top:8px">Ringkasan kondisi risiko & perilaku saham, <b>bukan sinyal beli</b> — sinyal tetap dari model momentum + akumulasi inflow (tab GP). Model kuant belum diuji sebagai aturan beli.</div>
    </div></div>
  </div><div class="stack">${modelBox(s)}${qmGarchPanel(v)}</div></div>`;
}
function qmSimPanel(s, v, H, dr, compact) {
  if (!v) return "";
  const r = mcSim(s, H, dr), g = v.g;
  return `<div class="panel"><h3>Monte Carlo · ${H} hari bursa <span class="fn">${num(r.N)} jalur · GJR-GARCH + guncangan historis ${s.ticker} · ARA/ARB dihormati</span></h3><div class="pb">
    ${compact ? "" : `<div class="filters" style="margin-bottom:6px"><span class="mut small">Horizon</span>${[5, 20, 60, 120].map((h) => `<button data-mch="${h}" class="${H === h ? "on" : ""}">${h}H</button>`).join("")}<span class="mut small" style="margin-left:12px">Drift</span><button data-mcd="zero" class="${dr === "zero" ? "on" : ""}">Nol (netral)</button><button data-mcd="hist" class="${dr === "hist" ? "on" : ""}">Historis ${pct(g.mu * 250, 0)}/thn</button></div>`}
    ${fanSvg(s, r)}
    <div class="tiles" style="margin-top:8px">${tl("Median", num(r.p50), pct(r.p50 / s.last - 1, 1))}${tl("Rentang 50%", `${num(r.p25)} – ${num(r.p75)}`, "P25 – P75")}${tl("Rentang 90%", `${num(r.p5)} – ${num(r.p95)}`, "P5 – P95")}${tl("Di atas harga kini", pc1(r.up, 0), `akhir ${H} hari`)}${tl("VaR 95%", pct(r.var95, 1), `≈ ${rupiah(-r.var95 * s.last * 100)}/lot`, "down")}${tl("Expected shortfall 95%", pct(r.es95, 1), "rata-rata 5% terburuk", "down")}</div>
    ${compact ? `<div class="small mut" style="margin-top:6px">Ubah horizon & drift di sub-tab Monte Carlo.</div>` : ""}
  </div></div>`;
}
function qmSim(s, v) {
  if (!v) return `<div class="callout">Data GARCH belum tersedia.</div>`;
  const H = S.mcH || 20, dr = S.mcDrift || "zero", r = mcSim(s, H, dr), xs = r.rets, N = xs.length || 1;
  const pu = (k) => xs.filter((x) => x >= k).length / N, pd = (k) => xs.filter((x) => x <= -k).length / N;
  return `<div class="grid g21"><div class="stack">${qmSimPanel(s, v, H, dr, false)}
    <div class="panel"><h3>Sebaran Return Akhir <span class="fn">${H} hari · merah = 5% terburuk</span></h3><div class="pb">${histSvg(r)}</div></div>
  </div><div class="stack">
    <div class="panel"><h3>Peluang di Akhir ${H} Hari <span class="fn">dari ${num(N)} jalur simulasi</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Harga akhir</th><th class="r">Peluang</th></tr></thead><tbody>
        ${[[0.2, "naik ≥ 20%"], [0.1, "naik ≥ 10%"], [0.05, "naik ≥ 5%"]].map(([k, l]) => `<tr><td>${l}</td><td class="r b up">${pc1(pu(k), 0)}</td></tr>`).join("")}
        ${[[0.05, "turun ≥ 5%"], [0.1, "turun ≥ 10%"], [0.2, "turun ≥ 20%"]].map(([k, l]) => `<tr><td>${l}</td><td class="r b down">${pc1(pd(k), 0)}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="small mut" style="margin-top:6px">Drift nol = simulasi hanya membaca volatilitas: menjawab "seberapa lebar geraknya", bukan "ke mana arahnya".</div>
    </div></div>
    <div class="note small">Filtered historical simulation: tiap hari σ GJR-GARCH × guncangan acak dari residual terstandar ${s.ticker} sendiri (ekor gemuk ikut). Return yang melewati ARA/ARB dipotong dan sisanya dibawa ke hari berikutnya. Tidak memodelkan gap berita atau suspensi.</div>
  </div></div>`;
}
function qmGarchPanel(v) {
  if (!v) return "";
  const g = v.g, ps = g.a + (g.g || 0) / 2 + g.b;
  return `<div class="panel"><h3>GJR-GARCH(1,1) <span class="fn">σ²ₜ = ω + (α + γ·1[ε&lt;0])·ε²ₜ₋₁ + β·σ²ₜ₋₁</span></h3><div class="pb">
    <dl class="kv small"><dt>α (reaksi guncangan)</dt><dd>${num(g.a, 3)}</dd><dt>γ (tambahan saat turun)</dt><dd>${num(g.g || 0, 3)}${(g.g || 0) > 0.05 ? ` <span class="amb">efek leverage</span>` : ""}</dd><dt>β (ingatan)</dt><dd>${num(g.b, 3)}</dd>
      <dt>Persistensi α+γ/2+β</dt><dd class="b">${num(ps, 3)}</dd><dt>Waktu paruh guncangan</dt><dd>${g.hl == null ? "–" : num(g.hl, 0) + " hari"}</dd></dl>
    <div class="tw" style="margin-top:6px"><table><thead><tr><th>Ke depan</th>${[1, 5, 20, 60, 120].map((h) => `<th class="r">${h}H</th>`).join("")}</tr></thead><tbody>
      <tr><td class="mut">Vol diharapkan</td>${[1, 5, 20, 60, 120].map((h) => `<td class="r">${pc1(garchTerm(g, h))}</td>`).join("")}</tr>
      <tr><td class="mut">Gerak ±1σ</td>${[1, 5, 20, 60, 120].map((h) => `<td class="r">±${pc1(garchTerm(g, h) * Math.sqrt(h / 250), 1)}</td>`).join("")}</tr></tbody></table></div>
  </div></div>`;
}
function qmVol(s, v) {
  if (!v) return `<div class="callout">Data volatilitas belum tersedia.</div>`;
  const g = v.g, rv = v.rv, lvl = rv.pct == null ? "" : rv.pct < 0.3 ? "rendah" : rv.pct > 0.7 ? "tinggi" : "normal";
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Volatilitas Kondisional vs Realisasi <span class="fn">GJR-GARCH (amber) · 20 hari (biru) · tahunan</span></h3><div class="pb"><div id="qm-vol" style="height:260px"></div></div></div>
    <div class="panel"><h3>Ukuran Volatilitas <span class="fn">tahunan · return harian × √250</span></h3><div class="pb">
      <div class="tiles">${tl("GARCH besok", pc1(g.s1 * Math.sqrt(250)), `±${pc1(g.s1)}/hari`)}${tl("Realisasi 20H", pc1(rv["20"]), `persentil ${rv.pct == null ? "–" : Math.round(rv.pct * 100)} · ${lvl}`)}${tl("Jangka panjang", pc1(g.lr), `rata-rata ${Math.round(g.n / 250)} thn`)}${tl("EWMA", pc1(rv.ewma), "RiskMetrics λ 0,94")}</div>
      <dl class="kv small" style="margin-top:8px"><dt>Realisasi 10 / 60 / 120 / 250 hari</dt><dd>${pc1(rv["10"])} / ${pc1(rv["60"])} / ${pc1(rv["120"])} / ${pc1(rv["250"])}</dd>
        <dt>Parkinson / Garman-Klass 20H (high-low)</dt><dd>${pc1(rv.park)} / ${pc1(rv.gk)}</dd>
        <dt>Skew / excess kurtosis 1 thn</dt><dd>${rv.skew == null ? "–" : num(rv.skew, 2)} / ${rv.kurt == null ? "–" : num(rv.kurt, 1)}${rv.kurt > 3 ? ` <span class="amb">ekor gemuk</span>` : ""}</dd>
        <dt>Batas harian ARA / ARB</dt><dd>+${pc1(v.lim.ara, 0)} / −${pc1(v.lim.arb, 0)}</dd></dl>
      <div class="small mut" style="margin-top:6px">Parkinson & Garman-Klass memakai rentang high-low, lebih efisien dari close-to-close. Jika jauh di atas close-to-close: banyak gerak intraday yang ditutup kembali.</div>
    </div></div>
  </div><div class="stack">${qmGarchPanel(v)}
    <div class="note small">GJR-GARCH diestimasi dari ±6 tahun return harian (Gauss QMLE, variance targeting, grid lalu dipersempit). γ menangkap efek leverage: berita buruk menaikkan volatilitas lebih tinggi daripada berita baik.</div>
  </div></div>`;
}
function qmFac(s, v, q) {
  const f = q.fac; if (!f) return `<div class="callout">Data faktor belum tersedia.</div>`;
  const ff = f.ff, c1 = f.capm1y || {}, c3 = f.capm3y || {}, fy = (S.d.market.qm || {}).factors_1y || {};
  const FN = { MKT: ["Pasar (IHSG)", "sensitivitas ke IHSG"], SMB: ["Ukuran (kecil − besar)", "+ = bergerak seperti saham kecil"], WML: ["Momentum (menang − kalah)", "+ = ikut tren saham yang sedang kuat"], LIQ: ["Likuiditas (tak likuid − likuid)", "+ = bergerak seperti saham tidak likuid"] };
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Model Faktor BEI <span class="fn">regresi return harian 250 hari · faktor dibangun dari saham likuid BEI</span></h3><div class="pb">
      ${ff ? `<div class="tw"><table><thead><tr><th>Faktor</th><th class="r">Beta</th><th class="r">t</th><th>Arti</th><th class="r">Return faktor 1 thn</th></tr></thead><tbody>
        ${Object.keys(ff.b).map((k) => `<tr><td class="b">${FN[k][0]}</td><td class="r b">${num(ff.b[k], 2)}</td><td class="r ${Math.abs(ff.t[k] || 0) >= 1.96 ? "amb" : "mut"}">${num(ff.t[k], 1)}${tv(ff.t[k])}</td><td class="small mut">${FN[k][1]}</td><td class="r">${pc1(fy[k])}</td></tr>`).join("")}
        <tr style="border-top:1px solid #444"><td class="b">Alfa (tahunan)</td><td class="r b ${ff.alpha > 0 ? "up" : "down"}">${pct(ff.alpha, 1)}</td><td class="r ${Math.abs(ff.t_alpha || 0) >= 1.96 ? "amb" : "mut"}">${num(ff.t_alpha, 1)}${tv(ff.t_alpha)}</td><td class="small mut">return yang tidak dijelaskan faktor</td><td></td></tr>
      </tbody></table></div>
      <div class="tiles" style="margin-top:8px">${tl("R²", pc1(ff.r2, 0), "porsi gerak yang dijelaskan faktor")}${tl("Volatilitas spesifik", pc1(ff.idio), "risiko khas perusahaan, tahunan")}</div>
      <div class="small mut" style="margin-top:6px">t ≥ 1,96 (amber, **) = nyata secara statistik di 95%. Faktor: tiap awal bulan saham likuid diurutkan; 30% teratas vs 30% terbawah, bobot sama. Ukuran = kapitalisasi (harga × lembar saham sekarang).</div>` : ""}
    </div></div>
    <div class="panel"><h3>Beta Bergulir 60 Hari <span class="fn">vs IHSG</span></h3><div class="pb"><div id="qm-beta" style="height:200px"></div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>CAPM <span class="fn">vs IHSG</span></h3><div class="pb"><div class="tw"><table><thead><tr><th></th><th class="r">1 thn</th><th class="r">3 thn</th></tr></thead><tbody>
      <tr><td>Beta</td><td class="r b">${num(c1.beta, 2)}</td><td class="r">${num(c3.beta, 2)}</td></tr>
      <tr><td>Korelasi</td><td class="r">${num(c1.corr, 2)}</td><td class="r">${num(c3.corr, 2)}</td></tr>
      <tr><td>R²</td><td class="r">${pc1(c1.r2, 0)}</td><td class="r">${pc1(c3.r2, 0)}</td></tr>
      <tr><td>Alfa Jensen /thn</td><td class="r">${pct(c1.alpha, 1)}</td><td class="r">${pct(c3.alpha, 1)}</td></tr>
    </tbody></table></div>
    <dl class="kv small" style="margin-top:8px"><dt>Beta saat IHSG turun</dt><dd class="b">${num(f.beta_dn, 2)}</dd><dt>Beta saat IHSG naik</dt><dd>${num(f.beta_up, 2)}</dd></dl>
    <div class="small mut" style="margin-top:6px">${f.beta_dn != null && f.beta_up != null ? (f.beta_dn > f.beta_up * 1.15 ? "Lebih sensitif saat pasar turun daripada saat naik — risiko sisi bawah lebih besar." : f.beta_dn < f.beta_up * 0.85 ? "Lebih tahan saat pasar turun daripada ikut saat naik — profil defensif." : "Sensitivitas naik dan turun mirip.") : ""}</div>
    </div></div>
  </div></div>`;
}
function qmReg(s, v, q) {
  const h = q.hmm; if (!h) return `<div class="callout">Data rezim belum tersedia.</div>`;
  const ok = h.vol[1] / h.vol[0] >= 1.3;
  const card = (i, nm, cls) => `<div class="panel"><h3>${nm}</h3><div class="pb"><dl class="kv small"><dt>Volatilitas</dt><dd class="b">${pc1(h.vol[i], 0)}</dd><dt>Rata-rata return /thn</dt><dd class="${h.mu[i] > 0 ? "up" : "down"}">${pct(h.mu[i], 0)}</dd><dt>Peluang bertahan besok</dt><dd>${pc1(h.stay[i], 0)}</dd><dt>Durasi rata-rata</dt><dd>${num(h.dur[i], 0)} hari</dd><dt>Porsi waktu 3 thn</dt><dd>${pc1(i ? h.share : 1 - h.share, 0)}</dd></dl></div></div>`;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Hidden Markov Model 2 Rezim <span class="fn">return harian 3 tahun · Baum-Welch</span></h3><div class="pb">
      ${ok ? "" : `<div class="callout" style="margin-bottom:8px">Volatilitas dua rezim hanya beda ${num(h.vol[1] / h.vol[0], 2)}× — untuk saham ini rezim tidak benar-benar terpisah, abaikan angka peluang di bawah.</div>`}
      <div class="tiles">${tl("Peluang rezim bergejolak hari ini", pc1(h.now, 0), "filter maju (hanya data s/d hari ini)", h.now > 0.6 ? "down" : h.now < 0.4 ? "up" : "")}${tl("Besok", pc1(h.next, 0), "setelah matriks transisi")}</div>
      <div id="qm-hmm" style="height:220px;margin-top:8px"></div>
      <div class="small mut" style="margin-top:6px">Area = peluang rezim bergejolak tiap hari (dihaluskan dengan seluruh data, jadi titik lama memakai informasi sesudahnya). Rezim ditentukan dari data, bukan aturan — "bergejolak" = keadaan dengan volatilitas lebih tinggi.</div>
    </div></div>
  </div><div class="stack">${card(0, "Rezim tenang", "up")}${card(1, "Rezim bergejolak", "down")}</div></div>`;
}
function qmBeh(s, v, q) {
  const b = q.beh; if (!b) return `<div class="callout">Data perilaku harga belum tersedia.</div>`;
  const vrRow = (k) => { const [vr, z] = b.vr[k] || []; return `<tr><td>${k} hari</td><td class="r b">${num(vr, 2)}</td><td class="r ${z != null && Math.abs(z) >= 1.96 ? "amb" : "mut"}">${num(z, 2)}${tv(z)}</td><td class="small">${vr == null ? "" : z != null && Math.abs(z) >= 1.96 ? (vr > 1 ? "berlanjut (momentum)" : "berbalik (mean-reverting)") : "tidak beda nyata dari acak"}</td></tr>`; };
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Variance Ratio Lo-MacKinlay <span class="fn">3 tahun · z tahan heteroskedastisitas</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Horizon</th><th class="r">VR</th><th class="r">z*</th><th>Arti</th></tr></thead><tbody>${["2", "5", "10", "20"].map(vrRow).join("")}</tbody></table></div>
      <div class="small mut" style="margin-top:6px">VR = varians return q hari ÷ (q × varians harian). Acak sempurna = 1. VR &gt; 1: kenaikan cenderung diikuti kenaikan; VR &lt; 1: cenderung berbalik.</div>
    </div></div>
  </div><div class="stack">
    <div class="panel"><h3>Ringkasan Perilaku</h3><div class="pb">
      <div class="tiles">${tl("Hurst", num(b.hurst, 2), b.hurst == null ? "" : b.hurst > 0.55 ? "persisten" : b.hurst < 0.45 ? "anti-persisten" : "≈ acak")}${tl("Kesimpulan (VR 10H)", b.label || "–", "")}</div>
      <dl class="kv small" style="margin-top:8px"><dt>Autokorelasi harian / mingguan</dt><dd>${num(b.ac1, 2)} / ${num(b.ac_w, 2)}</dd>
        <dt>Jarak ke MA50</dt><dd>${pct(b.dev, 1)} (z ${num(b.dev_z, 1)})</dd><dt>Waktu paruh kembali ke MA50</dt><dd>${b.hl == null ? "–" : num(b.hl, 0) + " hari"}</dd></dl>
      <div class="small mut" style="margin-top:6px">Hurst diturunkan dari variance ratio (H = 0,5 + ln VR / 2 ln q). Waktu paruh = model Ornstein-Uhlenbeck pada jarak harga ke MA50: berapa hari sampai setengah penyimpangan hilang.</div>
    </div></div>
  </div></div>`;
}
function qmTail(s, v, q) {
  const t = q.tail; if (!t || !t.var99) return `<div class="callout">Data risiko ekor belum tersedia.</div>`;
  const lot = s.last * 100, r = (x) => (x == null ? "<td class=r>–</td><td class=r>–</td>" : `<td class="r b down">${pc1(-x)}</td><td class="r">${rupiah(x * lot)}</td>`);
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>VaR 99% Harian <span class="fn">kerugian 1 hari yang hanya dilampaui 1 dari 100 hari · 3 thn data</span></h3><div class="pb">
      <div class="tw"><table><thead><tr><th>Metode</th><th class="r">VaR 99%</th><th class="r">per lot</th></tr></thead><tbody>
        <tr><td>Normal (Gauss)</td>${r(t.var99.norm)}</tr><tr><td>Cornish-Fisher (koreksi skew & kurtosis)</td>${r(t.var99.cf)}</tr><tr><td>Historis</td>${r(t.var99.hist)}</tr>
        ${t.evt ? `<tr><td class="b">EVT — Generalized Pareto</td>${r(t.evt.var99)}</tr><tr><td>EVT VaR 99,5%</td>${r(t.evt.var995)}</tr><tr><td>EVT expected shortfall 99%</td>${r(t.evt.es99)}</tr>` : ""}
        <tr><td>Expected shortfall 99% historis</td>${r(t.es99_hist)}</tr>
      </tbody></table></div>
      ${t.evt ? `<div class="small mut" style="margin-top:6px">Indeks ekor ξ = ${num(t.evt.xi, 2)} ${t.evt.xi > 0.1 ? "(ekor gemuk: kerugian ekstrem lebih sering dari perkiraan normal)" : t.evt.xi < -0.05 ? "(ekor tipis/terbatas — wajar karena ada batas ARB)" : "(ekor mendekati eksponensial)"}. EVT memodelkan ${t.evt.n} hari terburuk (di atas persentil 95) dengan distribusi Pareto umum (estimasi PWM).</div>` : ""}
    </div></div>
  </div><div class="stack">
    <div class="panel"><h3>Lompatan & Hari Ekstrem <span class="fn">1 tahun</span></h3><div class="pb">
      <div class="tiles">${tl("Hari kena ARA", num(t.ara_days), "naik sampai batas atas")}${tl("Naik ≥ 10%", num(t.up10_days), "")}${tl("Turun ≥ 6,5%", num(t.down7_days), "mendekati ARB 7%")}${tl("Porsi varians dari lompatan", pc1(t.jump, 0), "bipower variation")}</div>
      <div class="small mut" style="margin-top:6px">Bipower variation (Barndorff-Nielsen & Shephard) memisahkan gerak "lompatan" dari gerak kontinu. Porsi tinggi = harga sering melompat (berita, aksi korporasi, gorengan) — stop loss lebih sering tergelincir.</div>
    </div></div>
    <div class="panel"><h3>Drawdown</h3><div class="pb"><dl class="kv small"><dt>Dari puncak (sekarang)</dt><dd class="down">${pc1(t.dd.now)}</dd><dt>Terdalam 1 thn</dt><dd class="down">${pc1(t.dd.max1y)}</dd><dt>Terdalam 3 thn</dt><dd class="down">${pc1(t.dd.max3y)}</dd><dt>Skew / excess kurtosis 3 thn</dt><dd>${num(t.skew, 2)} / ${num(t.kurt, 1)}</dd></dl></div></div>
  </div></div>`;
}
function qmLiq(s, v, q) {
  const l = q.liq; if (!l) return `<div class="callout">Data likuiditas belum tersedia.</div>`;
  const ps = qmPos(s), rules = S.d.rules || {}, fee = (rules.fee_buy || 0.0015) + (rules.fee_sell || 0.0025);
  const sd = v ? v.g.s1 : null, part = ps.rp && l.adv20 ? ps.rp / l.adv20 : null, imp = sd && part != null ? sd * Math.sqrt(part) : null;
  const rt = imp != null ? 2 * imp + (l.cs || 0) + fee : null;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Eksekusi Posisi Kamu <span class="fn">ukuran dari pengaturan PORT: modal ${rupiah(ps.eq)}</span></h3><div class="pb">
      <div class="tiles">${tl("Ukuran posisi", rupiah(ps.rp), `${num(ps.lots)} lot`)}${tl("Porsi volume harian", pc1(part, 1), "vs nilai transaksi 20H")}${tl("Hari masuk/keluar @10% volume", num(part != null ? part / 0.1 : null, 1), "@20%: " + num(part != null ? part / 0.2 : null, 1) + " hari")}${tl("Dampak harga (akar kuadrat)", pc1(imp, 2), "sekali transaksi, perkiraan", imp > 0.01 ? "down" : "")}</div>
      <dl class="kv small" style="margin-top:8px"><dt>Biaya bolak-balik perkiraan</dt><dd class="b">${pc1(rt, 2)}</dd><dt>= dampak beli + jual</dt><dd>${pc1(imp != null ? 2 * imp : null, 2)}</dd><dt>+ spread (Corwin-Schultz)</dt><dd>${pc1(l.cs, 2)}</dd><dt>+ fee broker & pajak</dt><dd>${pc1(fee, 2)}</dd></dl>
      <div class="small mut" style="margin-top:6px">Hukum akar kuadrat: dampak ≈ σ harian × √(ukuran ÷ volume harian). Aturan praktis: jangan lebih dari 10–20% volume harian, dan biaya bolak-balik di atas ±1% sudah memakan sebagian besar keunggulan model.</div>
    </div></div>
  </div><div class="stack">
    <div class="panel"><h3>Ukuran Likuiditas <span class="fn">60 hari</span></h3><div class="pb"><dl class="kv small">
      <dt>Nilai transaksi/hari 20H / 60H</dt><dd>${rupiah(l.adv20)} / ${rupiah(l.adv60)}</dd>
      <dt>Volume median</dt><dd>${num(l.vol_lot)} lot</dd>
      <dt>Amihud ILLIQ</dt><dd>${num((l.amihud || 0) * 100, 3)}% per Rp1 M · persentil ${l.amihud_pct == null ? "–" : Math.round(l.amihud_pct * 100)}</dd>
      <dt>Spread Corwin-Schultz / Roll</dt><dd>${pc1(l.cs, 2)} / ${pc1(l.roll, 2)}</dd>
      <dt>Hari tanpa transaksi</dt><dd>${pc1(l.zero, 0)}</dd></dl>
      <div class="small mut" style="margin-top:6px">Amihud = rata-rata |return| per Rp1 miliar transaksi: makin besar, makin mudah harga digeser. Persentil dibanding saham likuid BEI (tinggi = kurang likuid). Spread diperkirakan dari harga high/low (Corwin-Schultz) dan autokovarians harga (Roll).</div>
    </div></div>
  </div></div>`;
}

// ---- Kelly criterion ----
// 3 hasil: menang +b R (peluang pw), kalah −L R (pl), tidak dua-duanya 0. Maksimalkan pw·ln(1+f·b) + pl·ln(1−f·L).
const kelly3 = (pw, pl, b, L = 1) => (pw + pl > 0 && b > 0 ? (pw * b - pl * L) / (b * L * (pw + pl)) : null);
function kellyCurveSvg(k) {
  const c = k.curve; if (!c || !c.length) return "";
  const W = 900, H = 260, pl = 50, pr = 10, pt = 12, pb = 26, xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  const x0 = 0, x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(...ys) * 1.15 || 1e-4;
  const X = (x) => pl + ((x - x0) / (x1 - x0)) * (W - pl - pr), Y = (y) => pt + (1 - (y - y0) / (y1 - y0)) * (H - pt - pb);
  const mk = (f, lab, col) => (f <= x1 ? `<line x1="${X(f)}" x2="${X(f)}" y1="${pt}" y2="${H - pb}" stroke="${col}" stroke-dasharray="3 3"/><text x="${X(f) + 3}" y="${pt + 10}" fill="${col}" font-size="10">${lab}</text>` : "");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" aria-label="Kurva pertumbuhan Kelly">
    <line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#444"/>
    <polyline points="${c.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")}" fill="none" stroke="#ffa028" stroke-width="2"/>
    ${mk(k.log / 2, "½ Kelly", "#2ebd6b")}${mk(k.log, "Kelly", "#ffa028")}${mk(k.log * 2, "2× Kelly", "#f0474f")}
    <text x="${pl - 4}" y="${Y(y1 / 1.15) + 4}" fill="#8c8c8c" font-size="10" text-anchor="end">${num(y1 / 1.15 * 100, 2)}%</text><text x="${pl - 4}" y="${Y(0) + 4}" fill="#8c8c8c" font-size="10" text-anchor="end">0</text>
    <text x="${pl}" y="${H - 8}" fill="#8c8c8c" font-size="10">0%</text><text x="${W - pr}" y="${H - 8}" fill="#8c8c8c" font-size="10" text-anchor="end">${num(x1 * 100, 0)}% modal per posisi</text>
  </svg>`;
}
function qmKelly(s, v, q) {
  const L = s.levels || {}, ps = Object.assign(portDefaults(), store.get("port", {})), rules = S.d.rules || {}, fee = (rules.fee_buy || 0.0015) + (rules.fee_sell || 0.0025);
  const en = L.entry_high || s.last, risk = en - (L.sl || 0), stopPct = L.sl ? risk / en : null;
  const feeR = stopPct ? fee / stopPct : 0;                                            // biaya dalam satuan R
  const P = S.d.market.prob, st = P && s.prob && P.states[s.prob.st];
  const rp = v ? mcSim(s, 60, "zero") : null;
  const rows = [];
  [["TP1", L.tp1, "tp1", "sl1", rp && rp.tp1, rp && rp.sl], ["TP2", L.tp2, "tp2", "sl2", rp && rp.tp2, rp && rp.sl2]].forEach(([nm, tp, kw, kl, mw, ml]) => {
    if (!tp || !risk) return;
    const b = (tp - en) / risk - feeR, Ll = 1 + feeR;
    if (st && st[kw] != null && st[kl] != null) rows.push({ nm, src: `Historis ${st.label}`, pw: st[kw], pl: st[kl], b, Ll });
    if (mw != null && ml != null) rows.push({ nm, src: "Monte Carlo (drift nol)", pw: mw, pl: ml, b, Ll });
  });
  const lotsAt = (fr) => (fr > 0 && risk > 0 ? Math.max(0, Math.floor(Math.min((ps.equity * fr) / risk, (ps.equity * ps.maxw / 100) / en) / 100)) : 0);
  const tr = rows.map((r) => { const k = kelly3(r.pw, r.pl, r.b, r.Ll), h = k != null ? k / 2 : null;
    return `<tr><td class="b">${r.nm}</td><td class="small">${esc(r.src)}</td><td class="r">${pc1(r.pw, 0)}</td><td class="r">${pc1(r.pl, 0)}</td><td class="r mut">${pc1(Math.max(0, 1 - r.pw - r.pl), 0)}</td><td class="r">${num(r.b, 2)}R</td>
      <td class="r b ${k > 0 ? "up" : "down"}">${k == null ? "–" : pct(k, 1)}</td><td class="r">${k > 0 ? pc1(h, 1) : "–"}</td><td class="r">${k > 0 ? num(lotsAt(h)) + " lot" : "<span class='down'>jangan</span>"}</td></tr>`; }).join("");
  const bt = S.d.backtest || {}, k = bt.kelly || {}, stt = bt.stats || {}, curLots = lotsAt(ps.risk / 100);
  const conc = ps.maxpos || 8;
  return `<div class="grid g21"><div class="stack">
    <div class="panel"><h3>Kelly untuk Rencana Trade ${s.ticker} <span class="fn">entry ${num(en)} · stop ${num(L.sl)} (${pc1(stopPct, 1)}) · fee bolak-balik ${pc1(fee, 2)} sudah dikurangkan</span></h3><div class="pb">
      ${rows.length ? `<div class="tw"><table><thead><tr><th>Target</th><th>Sumber peluang</th><th class="r">Menang</th><th class="r">Kalah</th><th class="r">Netral</th><th class="r">b</th><th class="r">Kelly (risiko)</th><th class="r">½ Kelly</th><th class="r">Ukuran @½</th></tr></thead><tbody>${tr}</tbody></table></div>` : `<div class="callout">Rencana trade atau data peluang belum tersedia.</div>`}
      <dl class="kv small" style="margin-top:8px"><dt>Ukuran model sekarang (risiko ${ps.risk}% modal)</dt><dd class="b">${num(curLots)} lot</dd><dt>Modal (PORT)</dt><dd>${rupiah(ps.equity)}</dd></dl>
      <div class="small mut" style="margin-top:6px">Kelly (risiko) = bagian modal yang dipertaruhkan, yaitu kerugian kalau kena stop. Rumus 3 hasil: f = (p<sub>menang</sub>·b − p<sub>kalah</sub>) / (b·(p<sub>menang</sub>+p<sub>kalah</sub>)), "netral" = tidak kena target maupun stop dalam 60 hari. Historis = frekuensi sinyal sejenis di BEI (sentuhan high/low); Monte Carlo drift nol hanya membaca volatilitas, jadi Kelly-nya biasanya ≈ 0 atau negatif — keunggulan datang dari sinyal, bukan dari volatilitas. Kelly ≤ 0 = tidak ada keunggulan: jangan masuk dengan rencana itu.</div>
    </div></div>
    <div class="panel"><h3>Kurva Pertumbuhan <span class="fn">rata-rata log-return per trade vs ukuran posisi · trade backtest</span></h3><div class="pb">${kellyCurveSvg(k)}
      <div class="small mut" style="margin-top:6px">Pertumbuhan naik sampai titik Kelly lalu turun; di 2× Kelly pertumbuhan kembali ≈ nol, di atasnya modal menyusut walau strateginya untung. ½ Kelly memberi ±75% pertumbuhan dengan volatilitas separuhnya — itu sebabnya praktisi jarang memakai Kelly penuh.</div></div></div>
  </div><div class="stack">
    <div class="panel"><h3>Kelly Model <span class="fn">${num(k.n || stt.trades)} trade backtest ${esc((bt.start || "").slice(0, 4))}–${esc((bt.end || "").slice(0, 4))}</span></h3><div class="pb">
      <div class="tiles">${tl("Win rate", pc1(stt.win_rate, 0), `payoff ${num(stt.payoff, 2)}×`)}${tl("Kelly risiko/trade", pct(k.full, 1), k.boot_risk ? `90%: ${pc1(k.boot_risk[0], 1)} – ${pc1(k.boot_risk[2], 1)}` : "", k.full > 0 ? "up" : "down")}${tl("½ / ¼ Kelly", `${pc1(k.full / 2, 1)} / ${pc1(k.full / 4, 1)}`, `model: ${ps.risk}% (${k.full > 0 ? num((ps.risk / 100 / k.full) * 100, 0) + "% Kelly" : "–"})`)}</div>
      <dl class="kv small" style="margin-top:8px">
        <dt>Peluang edge sebenarnya ≤ 0 (bootstrap)</dt><dd>${pc1(k.p_neg, 1)}</dd>
        <dt>Posisi log-optimal (1 posisi saja)</dt><dd>${pc1(k.log, 0)} modal${k.boot_log ? ` <span class="mut">(90%: ${pc1(k.boot_log[0], 0)}–${pc1(k.boot_log[2], 0)})</span>` : ""}</dd>
        <dt>÷ ${conc} posisi bersamaan</dt><dd>≈ ${pc1(k.log / conc, 0)} per posisi (batas model ${ps.maxw}%)</dd>
      </dl>
    </div></div>
    <div class="panel"><h3>Kelly Portofolio <span class="fn">leverage optimal seluruh model = (μ − rf) / σ²</span></h3><div class="pb">
      <div class="tiles">${tl("Kelly penuh", k.port == null ? "–" : num(k.port, 2) + "×", "kali modal", k.port > 1 ? "up" : k.port < 1 ? "down" : "")}${tl("½ Kelly", k.port == null ? "–" : num(k.port / 2, 2) + "×", "")}${tl("Model sekarang", "≤ 1,00×", "tanpa margin")}</div>
      <dl class="kv small" style="margin-top:8px"><dt>Return / volatilitas tahunan model</dt><dd>${pc1(k.port_mu, 1)} / ${pc1(k.port_vol, 1)}</dd><dt>Bunga bebas risiko</dt><dd>${pc1(k.rf, 1)}</dd></dl>
      <div class="small mut" style="margin-top:6px">${k.port == null ? "" : k.port >= 2 ? "Kelly > 2× berarti model belum memakai risiko berlebihan; tidak perlu margin — sisa ruang lebih baik jadi bantalan untuk kesalahan estimasi." : k.port >= 1 ? "Kelly di atas 1×: eksposur penuh tanpa margin masih di bawah Kelly — wajar." : k.port > 0 ? "Kelly di bawah 1×: eksposur penuh sudah melebihi Kelly — pertimbangkan menurunkan risiko per trade." : "Kelly ≤ 0: setelah dikurangi bunga bebas risiko, backtest belum menunjukkan keunggulan."} Angka ini dari backtest (optimistis): kinerja live hampir selalu lebih rendah, jadi pakai paling banyak ½ Kelly.</div>
    </div></div>
  </div></div>`;
}
function qmAfter(s) {
  const v = s.series && s.series.vol, q = (s.series && s.series.qm) || {}, cur = S.qms || "ring";
  const n0 = (arr) => S.d.dates.slice(-arr.length), mk = (arr, k = 100) => { const d = n0(arr); return arr.map((x, i) => (x == null ? null : { time: d[i], value: x * k })).filter(Boolean); };
  if (cur === "vol" && v && $("#qm-vol")) {
    const ch = mkChart($("#qm-vol"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) + "%" } });
    ch.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false, title: "GARCH" }).setData(mk(v.cv));
    ch.addLineSeries({ color: COL.s2, lineWidth: 1, priceLineVisible: false, title: "RV20" }).setData(mk(v.rvs));
    ch.timeScale().fitContent();
  }
  if (cur === "fac" && q.fac && q.fac.rb && $("#qm-beta")) {
    const ch = mkChart($("#qm-beta"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 2) } });
    ch.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false, title: "Beta 60H" }).setData(mk(q.fac.rb, 1));
    ch.timeScale().fitContent();
  }
  if (cur === "sent" && s.series && s.series.snt && $("#qm-snt")) {
    const h = s.series.snt, d = n0(h.pca), ch = mkChart($("#qm-snt"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) } });
    [["pca", "#ffa028", "Sentimen"], ["lot", "#f0474f", "Lotre"], ["ridge", "#4aa3e8", "Ridge"]].forEach(([k, col, ttl]) =>
      ch.addLineSeries({ color: col, lineWidth: k === "pca" ? 2 : 1, priceLineVisible: false, title: ttl, priceFormat: { type: "custom", formatter: (x) => num(x, 0), minMove: 1 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }).setData(h[k].map((x, i) => (x == null ? { time: d[i] } : { time: d[i], value: x }))));
    const c = s.series.c, dc = n0(c);
    ch.addLineSeries({ color: "#e6e6e6", lineWidth: 1, priceScaleId: "left", priceLineVisible: false, title: "Harga", priceFormat: { type: "custom", formatter: (x) => num(x, 0), minMove: 1 } }).setData(c.map((x, i) => ({ time: dc[i], value: x })));
    ch.applyOptions({ leftPriceScale: { visible: true, borderColor: "#222" } });
    ch.timeScale().fitContent();
  }
  if (cur === "reg" && q.hmm && $("#qm-hmm")) {
    const ch = mkChart($("#qm-hmm"), S.dcharts);
    ch.addAreaSeries({ lineColor: COL.down, topColor: "rgba(240,71,79,.35)", bottomColor: "rgba(240,71,79,.02)", lineWidth: 1, priceLineVisible: false, title: "P(bergejolak)",
      priceFormat: { type: "custom", formatter: (x) => num(x, 0) + "%", minMove: 1 } }).setData(mk(q.hmm.p));
    const c = s.series.c, d = n0(c);
    ch.addLineSeries({ color: "#e6e6e6", lineWidth: 1, priceScaleId: "left", priceLineVisible: false, title: "Harga", priceFormat: { type: "custom", formatter: (x) => num(x, 0), minMove: 1 } }).setData(c.map((x, i) => ({ time: d[i], value: x })));
    ch.applyOptions({ leftPriceScale: { visible: true, borderColor: "#222" } });
    ch.timeScale().fitContent();
  }
}
function infChart(s) {
  const el = $("#inf-ch"); if (!el || !s.series) return;
  const o = s.series.o, c = s.series.c, n = c.length, dates = S.d.dates.slice(-n);
  let a = 0, b = 0; const on = [], id = [];
  for (let i = 0; i < n; i++) {
    if (i > 0 && o[i] > 0 && c[i - 1] > 0) a += Math.log(o[i] / c[i - 1]);
    if (o[i] > 0 && c[i] > 0) b += Math.log(c[i] / o[i]);
    on.push({ time: dates[i], value: (Math.exp(a) - 1) * 100 }); id.push({ time: dates[i], value: (Math.exp(b) - 1) * 100 });
  }
  const ch = mkChart(el, S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) + "%" } });
  ch.addLineSeries({ color: COL.s2, lineWidth: 2, priceLineVisible: false, title: "Semalam" }).setData(on);
  ch.addLineSeries({ color: COL.s1, lineWidth: 2, priceLineVisible: false, title: "Siang" }).setData(id);
  ch.timeScale().fitContent();
}

/* ================= DETAIL (ticker <GO>) ================= */
async function loadSeries(t) {
  const r = await fetch(`data/s/${t}.json?v=${encodeURIComponent(S.d.meta.generated_at)}`);
  if (!r.ok) throw new Error("HTTP " + r.status);
  let j = await r.json();
  if (j.enc) j = await decryptEnv(j, S.key);
  return j;
}
/* ================= Rating Kualitas Dumbpamine (AAA–CCC) ================= */
const RT_ORDER = ["AAA", "AA", "A", "BBB", "BB", "B", "CCC"];
const RT_COL = { AAA: "#00c46a", AA: "#3fbf6e", A: "#8fbf3f", BBB: "#c9b23a", BB: "#e08a2e", B: "#e0612e", CCC: "#e03a3a" };
const RT_PIL = { neraca: "Kesehatan neraca", profit: "Profitabilitas", growth: "Pertumbuhan (CAGR)", quality: "Kualitas laba", stab: "Stabilitas", scale: "Skala & likuiditas" };
const RT_MET = [
  ["neraca", "der", "Utang / ekuitas", (v) => num(v, 2) + "x"], ["neraca", "nd_ebitda", "Utang bersih / EBITDA", (v) => (v >= 99 ? "EBITDA ≤ 0" : v < 0 ? "kas bersih" : num(v, 1) + "x")],
  ["neraca", "cr", "Current ratio", (v) => num(v, 2) + "x"], ["neraca", "eq_ta", "Ekuitas / aset", (v) => pr(v)],
  ["profit", "roe", "ROE", (v) => pr(v)], ["profit", "roa", "ROA", (v) => pr(v, 2)], ["profit", "opm", "Margin operasi", (v) => pr(v)], ["profit", "npm", "Margin laba bersih", (v) => pr(v)],
  ["growth", "rev_cagr", "CAGR pendapatan", (v) => pct(v)], ["growth", "ni_cagr", "CAGR laba bersih", (v) => pct(v)], ["growth", "rev_up", "Tahun pendapatan tumbuh", (v) => num(v * 100) + "%"],
  ["quality", "cash_conv", "Arus kas operasi ÷ laba", (v) => num(v, 2) + "x"], ["quality", "fcf_pos", "Tahun FCF positif", (v) => num(v * 100) + "%"], ["quality", "accrual", "Akrual (laba − kas) ÷ aset", (v) => pct(v)],
  ["stab", "ni_pos", "Tahun laba positif", (v) => num(v * 100) + "%"], ["stab", "rev_vol", "Gejolak pertumbuhan pendapatan", (v) => num(v * 100, 1) + "%"], ["stab", "npm_vol", "Gejolak margin laba", (v) => num(v * 100, 1) + " poin"],
  ["scale", "mcap", "Kapitalisasi pasar", (v) => big(v)], ["scale", "adv", "Nilai transaksi harian", (v) => rp(v / 1e9, false)],
];
const rtBadge = (rt, big_ = false) => (!rt ? "" : `<span class="rtb${big_ ? " lg" : ""}" style="--rc:${RT_COL[rt.r] || "#777"}" data-dtab="fa" title="Rating Kualitas Dumbpamine ${rt.r} (skor ${num(rt.s)}/100) — rating internal kualitas fundamental, bukan peringkat kredit. Klik untuk rincian.">${rt.r}</span>`);
const rtGrade = (sc) => (sc >= 85 ? "AAA" : sc >= 75 ? "AA" : sc >= 65 ? "A" : sc >= 55 ? "BBB" : sc >= 45 ? "BB" : sc >= 35 ? "B" : "CCC");
function rtPanel(s, rt) {
  const sum = S.fund && S.fund.rating;
  if (!rt) return `<div class="panel"><h3>Rating Kualitas Dumbpamine</h3><div class="pb"><span class="mut">Belum bisa diberi rating: data laporan keuangan ${s.ticker} kurang (perlu minimal 2 tahun dan 4 dari 6 pilar).</span></div></div>`;
  const pil = Object.keys(RT_PIL).filter((k) => rt.w[k] > 0);
  return `<div class="panel"><h3>Rating Kualitas Dumbpamine <span class="fn">tahun buku ${esc(rt.y || "–")} · internal, bukan peringkat kredit</span></h3><div class="pb">
    <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">${rtBadge(rt, true)}<div><div class="mid">skor <b>${num(rt.s, 1)}</b> / 100</div>
      <div class="small mut">AAA ≥ 85 · AA ≥ 75 · A ≥ 65 · BBB ≥ 55 · BB ≥ 45 · B ≥ 35 · CCC &lt; 35</div>
      ${rt.cap && rt.cap.length ? `<div class="small down">Tanpa rem: ${rt.r0}. ${rt.cap.map(esc).join(" · ")}</div>` : ""}</div></div>
    <div class="comp-bars" style="margin-top:10px;grid-template-columns:minmax(0,1fr) 120px 34px">${pil.map((k) => { const v = rt.p[k]; return `<span>${RT_PIL[k]} <span class="mut small">${rt.w[k]}%</span></span><div class="bar"><span style="width:${Math.max(2, v || 0)}%;background:${v == null ? "#444" : RT_COL[rtGrade(v)]}"></span></div><b class="r">${v == null ? "–" : num(v)}</b>`; }).join("")}</div>
    <details style="margin-top:8px"><summary class="small" style="cursor:pointer">Rincian ukuran</summary>
      <table class="small" style="margin-top:6px"><thead><tr><th>Pilar</th><th>Ukuran</th><th class="r">Nilai</th><th class="r">Skor</th></tr></thead><tbody>
      ${RT_MET.filter(([p, k]) => rt.w[p] > 0 && rt.sc[k] != null).map(([p, k, lab, fmt]) => `<tr><td class="mut">${RT_PIL[p]}</td><td>${lab}</td><td class="r">${rt.m[k] == null ? "–" : fmt(rt.m[k])}</td><td class="r" style="color:${RT_COL[rtGrade(rt.sc[k])]}">${num(rt.sc[k])}</td></tr>`).join("")}</tbody></table></details>
    ${(rt.notes || []).map((n) => `<div class="note">${esc(n)}</div>`).join("")}
    <div class="note">Menilai <b>kualitas usaha</b> dari laporan keuangan ±4–5 tahun (Yahoo Finance), bukan murah/mahal (lihat tab DCF) dan bukan rekomendasi beli/jual. ${sum ? `Sebaran saat ini: ${RT_ORDER.filter((g) => sum.dist[g]).map((g) => `${g} ${sum.dist[g]}`).join(" · ")} dari ${sum.n} saham.` : ""}</div>
  </div></div>`;
}
const benBadge = (s) => (s.ben && s.ben.lvl !== "ok" ? `<span class="btag ${s.ben.lvl === "risk" ? "down" : "amb"}" data-dtab="fs" style="cursor:pointer" title="Beneish M-score tahun buku ${esc(s.ben.y)}: ${num(s.ben.m, 2)} — klik untuk detail di tab FS">${s.ben.lvl === "risk" ? "⚠ M-score " : "M-score "}${num(s.ben.m, 2)}</span>` : "");
const dHead = (s) => `
  <div class="dhead"><span class="tk">${s.ticker}</span><span>${esc(s.name)}</span><span class="mut">${esc(s.sector)}</span>
    <span class="mid">${num(s.last)}</span><span class="${cls(s.chg_pct)}">${s.chg > 0 ? "+" : ""}${num(s.chg)} (${pct(s.chg_pct)})</span>${rtBadge(s.rt)}${caChip(s, true)}${ixChips(s, true)}${benBadge(s)}
    <button class="close" data-close>✕ ESC</button></div>
  <div class="dtabs">${DTABS.map(([id, code, lab]) => `<button data-dtab="${id}" class="${S.dtab === id ? "on" : ""}" title="${lab}"><b>${code}</b> <span class="hide-m">${lab}</span></button>`).join("")}
    <span class="mut small hide-m" style="margin-left:auto">perintah: <b>${s.ticker} FA</b> · <b>${s.ticker} FS</b> · <b>${s.ticker} DCF</b></span>
    <button class="btn sm" data-dport="${s.ticker}" title="Tambahkan ke simulasi portofolio (PORT)">+ Portofolio</button>${isOwner() ? `<button class="btn sm" data-djr="${s.ticker}" title="Catat pembelian di jurnal">+ Jurnal</button>` : ""}</div>`;
async function openDetail(t, push = true, tab = "gp") {
  if (tab === "mc") tab = "qm";
  const s = stock(t); if (!s) { toast("Ticker tidak ditemukan: " + t); return; }
  const hash = "t-" + t + (tab !== "gp" ? "." + tab : "");
  if (push && location.hash !== "#" + hash) { location.hash = hash; return; }
  S.ticker = t; S.dtab = tab;
  disposeCharts(S.dcharts); p3Purge($("#detail"));
  const el = $("#detail"); el.hidden = false; document.body.style.overflow = "hidden";
  if (tab === "inf" || tab === "qm") {
    el.innerHTML = dHead(s) + `<div id="d-body"><span class="mut">Memuat…</span></div>`;
    el.scrollTop = 0;
    if (!s.series) { try { s.series = await loadSeries(t); } catch { /* tampil tanpa chart */ } }
    if (S.ticker !== t || S.dtab !== tab) return;
    if (tab === "qm") { $("#d-body").innerHTML = tabQm(s); qmAfter(s); return; }
    $("#d-body").innerHTML = tabInf(s); infChart(s);
    return;
  }
  if (tab === "d3") {
    el.innerHTML = dHead(s) + `<div id="d-body"><span class="mut">Menyiapkan analisis 3D…</span></div>`;
    el.scrollTop = 0;
    const html = await tab3d(s);
    if (S.ticker !== t || S.dtab !== tab) return;
    $("#d-body").innerHTML = html; d3Draw();
    return;
  }
  if (tab === "capm") {
    el.innerHTML = dHead(s) + `<div id="d-body"><span class="mut">Menghitung CAPM…</span></div>`;
    el.scrollTop = 0;
    const html = await tabCapm(s);
    if (S.ticker !== t || S.dtab !== tab) return;
    $("#d-body").innerHTML = html;
    return;
  }
  if (tab !== "gp") {
    el.innerHTML = dHead(s) + `<div id="d-body"><span class="mut">Memuat…</span></div>`;
    el.scrollTop = 0;
    const f = tab === "cn" ? null : ((await loadFund()).items || {})[t];
    const fs = ["fs", "ee", "val"].includes(tab) ? await loadFs(t) : null;
    if (S.ticker !== t || S.dtab !== tab) return;
    $("#d-body").innerHTML = tab === "des" ? tabDes(s, f) : tab === "fa" ? tabFa(s, f) : tab === "fs" ? tabFs(s, f, fs) : tab === "ee" ? tabEe(s, f, fs) : tab === "val" ? tabVal(s, f, fs) : tab === "dvd" ? tabDvd(s, f) : tabCn(s);
    if (tab === "val" && f) dcf3d(s, f);
    return;
  }
  if (!s.series) {   // data chart per saham dimuat saat dibuka
    const head = (msg) => `<div class="dhead"><span class="tk">${s.ticker}</span><span>${esc(s.name)}</span><span class="mut">${msg}</span><button class="close" data-close>✕ ESC</button></div>`;
    el.innerHTML = head("Memuat chart…");
    try { s.series = await loadSeries(t); } catch (e) { if (S.ticker === t) el.innerHTML = head("Gagal memuat data chart (" + esc(e.message) + ")"); return; }
    if (S.ticker !== t || S.dtab !== "gp") return;
  }
  const n = s.series.c.length, dates = S.d.dates.slice(-n), fl = s.flow;
  const fcol = fl.status === "AKUMULASI" ? "up" : fl.status === "DISTRIBUSI" ? "down" : "";
  const ftxt = { AKUMULASI: "Uang cenderung masuk: CMF positif dan net flow 20 hari positif dengan OBV naik.", DISTRIBUSI: "Uang cenderung keluar: CMF negatif dan net flow 20 hari negatif dengan OBV turun." }[fl.status] || "Belum ada arah aliran dana yang jelas.";
  el.innerHTML = dHead(s) + `
  <div class="grid g21">
    <div class="stack">
      <div class="panel"><h3>Chart Harian <span class="fn">harga penutupan</span></h3><div class="pb">
        <div class="chart lg" id="d-px"><div class="legend" id="d-lg"></div></div></div></div>
      <div class="panel"><h3>Kumulatif Net Flow <span class="fn">Rp miliar · estimasi</span></h3><div class="pb"><div class="chart sm" id="d-nf"></div>
        <div class="note">Garis naik = transaksi lebih banyak terjadi di sisi beli (uang masuk); turun = uang keluar. Diestimasi dari harga & volume harian, bukan data broker.</div></div></div>
      <div class="panel" id="d-quant"><h3>Grafik Kuantitatif <span class="fn">termasuk dividen · histori ±5 tahun</span></h3><div class="pb">
        <div class="filters">${[[1, "1 thn"], [3, "3 thn"], [5, "5 thn"]].map(([y, l]) => `<button data-gpw="${y}" class="${(store.get("gpw", 1)) === y ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="qgrid">
          <div><div class="qt">Kinerja vs IHSG <span class="mut">(awal = 100)</span></div><div class="chart sm" id="d-q1"></div></div>
          <div><div class="qt">Drawdown dari puncak <span class="mut">(%)</span></div><div class="chart sm" id="d-q2"></div></div>
          <div><div class="qt">Volatilitas 60 hari <span class="mut">(% per tahun)</span></div><div class="chart sm" id="d-q3"></div></div>
        </div><div class="note" id="d-qn"></div></div></div>
      <div class="panel"><h3>Berita Terkait</h3><div class="pb">${S.d.news.filter((x) => x.tickers.includes(t)).slice(0, 8).map(newsItem).join("") || `<span class="mut">Tidak ada berita 14 hari terakhir.</span>`}</div></div>
    </div>
    <div class="stack">
      <div class="panel"><h3>Money Flow <span class="fn ${fcol}">${esc(fl.status)}</span></h3><div class="pb">${flowNote()}
        <div class="tiles" style="grid-template-columns:repeat(3,1fr)">${[["1 hari", fl.nf1], ["5 hari", fl.nf5], ["20 hari", fl.nf20]].map(([l, v]) => `<div class="tile"><div class="l">Net flow ${l}</div><div class="v ${cls(v)}">${rp(v)}</div></div>`).join("")}</div>
        <div class="callout" style="margin:8px 0">${ftxt}</div>
        <dl class="kv small">
          ${fl.nf60 != null ? `<dt>Net flow 60 hari</dt><dd class="${cls(fl.nf60)}">${rp(fl.nf60)}</dd>` : ""}
          ${fl.accdays != null ? `<dt>Hari uang masuk (60H)</dt><dd>${num(fl.accdays * 100)}% hari</dd>` : ""}
          ${fl.fnet5 != null ? `<dt>Asing 1H / 5H / 20H</dt><dd>${rp(fl.fnet1)} / ${rp(fl.fnet5)} / ${rp(fl.fnet20)}</dd>` : ""}
          <dt>CMF-20 <span class="mut">(&gt; 0 = tekanan beli)</span></dt><dd class="${cls(fl.cmf)}">${num(fl.cmf, 2)}</dd>
          <dt>MFI-14 <span class="mut">(&gt; 80 jenuh beli, &lt; 20 jenuh jual)</span></dt><dd>${num(fl.mfi)}</dd>
          <dt>Nilai transaksi hari ini / rata-rata 20H</dt><dd>${rp(fl.value, false)} / ${rp(fl.avg_val20, false)}</dd>
          ${fl.volratio != null ? `<dt>Volume vs normal</dt><dd>${num(fl.volratio, 1)}x</dd>` : ""}</dl>
        <div class="note">Detail modal rata-rata pemegang & serapan: tab <b data-dtab="inf" style="cursor:pointer">INF ▸</b></div></div></div>
      <div class="panel" id="d-ksei"><h3>Kepemilikan Lokal vs Asing <span class="fn">KSEI · bulanan</span></h3><div class="pb"><span class="mut small">Memuat…</span></div></div>
      <div class="panel" id="d-fsum"><h3>Ringkasan Fundamental <span class="fn" data-dtab="fa" style="cursor:pointer">FA ▸</span></h3><div class="pb"><span class="mut">Memuat…</span></div></div>
      <div class="panel"><h3>Data Harga</h3><div class="pb"><dl class="kv small">
        <dt>Return 1M / 1B / 3B / 12B</dt><dd><span class="${cls(s.ind.ret5)}">${pct(s.ind.ret5)}</span> / <span class="${cls(s.ind.ret21)}">${pct(s.ind.ret21)}</span> / <span class="${cls(s.ind.ret63)}">${pct(s.ind.ret63)}</span> / <span class="${cls(s.ind.ret252)}">${pct(s.ind.ret252)}</span></dd>
        <dt>52W high / low</dt><dd>${num(s.ind.hi52)} / ${num(s.ind.lo52)}</dd>
        <dt>VWAP 20 / 50 / 200 hari</dt><dd>${num(s.ind.vw20)} / ${num(s.ind.vw50)} / ${num(s.ind.vw200)}</dd>
        <dt>RSI-14</dt><dd>${num(s.ind.rsi)}</dd></dl></div></div>
      <div class="panel" id="ai-panel" hidden><h3>AI Brief <span class="fn">Claude</span></h3><div class="pb">
        <button class="btn" id="ai-btn">Buat ringkasan analisis</button><div id="ai-out"></div></div></div>
    </div>
  </div>`;
  // price chart
  const c = mkChart($("#d-px"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) } });
  c.addAreaSeries({ lineColor: "#e6e6e6", topColor: "rgba(230,230,230,.12)", bottomColor: "rgba(230,230,230,0)", lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 0, minMove: 1 } })
    .setData(ser(dates, s.series.c));
  c.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 130), to: n + 3 });
  const lg = $("#d-lg");
  const setLg = (i) => { lg.innerHTML = `<span class="mut">${dates[i]}</span> <b>${num(s.series.c[i])}</b> · Vol ${num((s.series.v[i] || 0) / 100)} lot · Flow <span class="${cls(s.series.nf[i])}">${rp(s.series.nf[i])}</span>`; };
  setLg(n - 1);
  c.subscribeCrosshairMove((q) => { const i = q && q.time ? dates.indexOf(q.time) : -1; setLg(i >= 0 ? i : n - 1); });
  let cum = 0; const cumv = s.series.nf.map((x) => (cum += x || 0));
  const c2 = mkChart($("#d-nf"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) } });
  c2.addBaselineSeries({ baseValue: { type: "price", price: 0 }, topLineColor: COL.up, bottomLineColor: COL.down, topFillColor1: "rgba(46,189,107,.25)", topFillColor2: "rgba(46,189,107,0)",
    bottomFillColor1: "rgba(240,71,79,0)", bottomFillColor2: "rgba(240,71,79,.25)", lineWidth: 2, priceLineVisible: false }).setData(ser(dates, cumv));
  c.timeScale().subscribeVisibleLogicalRangeChange((r) => r && c2.timeScale().setVisibleLogicalRange(r));
  c2.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 130), to: n + 3 });
  loadFund().then((F0) => { const box = $("#d-fsum .pb"); if (!box || S.ticker !== t || S.dtab !== "gp") return; box.innerHTML = fundSummary(s, ((F0 && F0.items) || {})[t]); });
  kseiLoad().then((K) => { const box = $("#d-ksei .pb"); if (!box || S.ticker !== t || S.dtab !== "gp") return; box.innerHTML = kseiBox(t, K); })
    .catch(() => { const box = $("#d-ksei .pb"); if (box) box.innerHTML = `<span class="mut small">Data KSEI belum tersedia.</span>`; });
  setupAI(s);
  gpQuant(t);
}
async function gpQuant(t) {
  let ix, P; try { [ix, P] = await Promise.all([pxGet("_ix"), pxGet(t)]); } catch { const n = $("#d-qn"); if (n) n.textContent = "Histori harga belum tersedia."; return; }
  if (S.ticker !== t || S.dtab !== "gp" || !$("#d-q1")) return;
  const yrs = store.get("gpw", 1), D = ix.d.length, A = d3Align(P.tr || P.c, D), M = d3Align(ix.ihsg, D), i0 = Math.max(A.f0, D - 1 - Math.round(252 * yrs));
  const d = ix.d.slice(i0), a = A.c.slice(i0), m = M.c.slice(i0), a0 = a.find((v) => v > 0), m0 = m.find((v) => v > 0);
  const rel = a.map((v) => (v > 0 ? (v / a0) * 100 : null)), relm = m.map((v) => (v > 0 ? (v / m0) * 100 : null));
  const c1 = qChart($("#d-q1"), S.dcharts, { localization: { priceFormatter: (x) => num(x, 0) } });
  c1.addLineSeries(lineOpt(COL.s2, { lineWidth: 1, lineStyle: 2 })).setData(ser(d, relm));
  c1.addLineSeries(lineOpt("#e6e6e6")).setData(ser(d, rel)); c1.timeScale().fitContent();
  const c2 = qChart($("#d-q2"), S.dcharts); ddArea(c2, ddSeries(a), d); c2.timeScale().fitContent();
  const va = rollVol(A.c, 60).slice(i0), vm = rollVol(M.c, 60).slice(i0);
  const c3 = qChart($("#d-q3"), S.dcharts); c3.addLineSeries(lineOpt(COL.s2, { lineWidth: 1, lineStyle: 2 })).setData(ser(d, vm)); c3.addLineSeries(lineOpt("#e6e6e6")).setData(ser(d, va)); c3.timeScale().fitContent();
  const lastA = rel[rel.length - 1], lastM = relm[relm.length - 1], dd = ddSeries(a), ddNow = dd[dd.length - 1], ddMin = Math.min(...dd.filter((v) => v != null));
  const n = $("#d-qn"); if (n) n.innerHTML = `Dalam ${yrs} tahun: ${t} <b class="${cls(lastA - 100)}">${pct(lastA / 100 - 1, 0)}</b> vs IHSG <span class="${cls(lastM - 100)}">${pct(lastM / 100 - 1, 0)}</span> (garis putus-putus biru = IHSG, tanpa dividen). Sekarang ${num(Math.abs(ddNow), 0)}% di bawah puncak; terdalam ${num(Math.abs(ddMin), 0)}%. Volatilitas 60 hari sekarang ${num(va[va.length - 1], 0)}%/thn vs IHSG ${num(vm[vm.length - 1], 0)}%.`;
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-gpw]"); if (!b || S.dtab !== "gp" || !S.ticker) return; store.set("gpw", +b.dataset.gpw);
  const y = $("#detail").scrollTop; openDetail(S.ticker, false, "gp").then(() => { $("#detail").scrollTop = y; }); });
/* kepemilikan lokal vs asing (engine/ksei.py -> data/ksei.json) */
let KSEI_P = null;
function kseiLoad() {
  if (!KSEI_P) KSEI_P = fetch(`data/ksei.json?v=${encodeURIComponent(S.d.meta.generated_at)}`).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((j) => (j.enc ? decryptEnv(j, S.key) : j)).catch((e) => { KSEI_P = null; throw e; });
  return KSEI_P;
}
function kseiBox(t, K) {
  const x = K && K.s && K.s[t]; if (!x) return `<span class="mut small">Data KSEI belum tersedia untuk ${t}${K && K.asof ? ` (data per ${esc(K.asof)})` : K && K.err ? " — pengambilan data dari KSEI sedang gagal, dicoba lagi otomatis" : ""}.</span>`;
  const h = (K.h || {})[t] || [], ds = K.d || [], n = h.length;
  const ch = (k) => (n > k && h[n - 1] != null && h[n - 1 - k] != null ? h[n - 1] - h[n - 1 - k] : null);
  const pp = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + num(v, 2) + " poin");
  const vals = h.filter((v) => v != null), lo = Math.min(...vals), hi = Math.max(...vals), W = 260, H = 56, bw = W / Math.max(1, n);
  const bars = h.map((v, i) => { if (v == null) return ""; const y = hi > lo ? H - 6 - ((v - lo) / (hi - lo)) * (H - 14) : H / 2; return `<rect x="${(i * bw + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${(H - y).toFixed(1)}" fill="${i === n - 1 ? COL.brand : "#3a3a3a"}"><title>${esc(ds[i] || "")}: asing ${num(v, 2)}%</title></rect>`; }).join("");
  const rows = (K.types || []).map((k, i) => [K.lab[k] || k, x.l[i] || 0, x.a[i] || 0]).filter((r) => r[1] + r[2] >= 0.3).sort((a, b) => b[1] + b[2] - (a[1] + a[2]));
  const mx = Math.max(1, ...rows.map((r) => Math.max(r[1], r[2])));
  const cv = x.cv != null && x.cv < 0.97 && x.cv > 0.05 ? Math.min(1, x.cv) : null;
  return `<div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr))"><div class="tile"><div class="l">Asing${cv ? " (porsi publik)" : ""}</div><div class="v">${num(x.f, 1)}%</div><div class="small mut">${cv ? `= ${num(x.f * cv, 1)}% dari total lembar` : `lokal ${num(100 - x.f, 1)}%`}</div></div>
    ${[[1, "1 bln"], [3, "3 bln"], [12, "12 bln"]].map(([k, l]) => { const v = ch(k); return `<div class="tile"><div class="l">Perubahan ${l}</div><div class="v ${cls(v)}" style="font-size:15px">${pp(v)}</div></div>`; }).join("")}</div>
    ${cv ? `<div class="callout" style="margin:6px 0">Rincian KSEI untuk ${t} hanya mencakup <b>${num(cv * 100, 1)}%</b> lembar saham. Sisanya ±${num((1 - cv) * 100, 0)}% tidak dirinci di file ini — umumnya pemegang saham pengendali. Persentase di bawah adalah komposisi <b>porsi publik</b> tersebut.</div>` : ""}
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:${H}px;margin-top:6px" preserveAspectRatio="none">${bars}</svg>
    <div class="mut small" style="display:flex;justify-content:space-between"><span>${esc(mlab(ds[0] || ""))}</span><span>porsi asing per akhir bulan</span><span>${esc(mlab(ds[n - 1] || ""))}</span></div>
    <table class="small" style="margin-top:6px"><thead><tr><th>Tipe investor</th><th class="r">Lokal</th><th></th><th class="r">Asing</th><th></th></tr></thead><tbody>
    ${rows.map(([l, a, b]) => `<tr><td>${esc(l)}</td><td class="r">${num(a, 1)}%</td><td style="width:22%"><div class="kbar" style="width:${(a / mx) * 100}%"></div></td><td class="r">${num(b, 1)}%</td><td style="width:22%"><div class="kbar as" style="width:${(b / mx) * 100}%"></div></td></tr>`).join("")}</tbody></table>
    <div class="note">Persen dari jumlah lembar yang dirinci KSEI per ${esc(K.asof || "")} (${esc(K.src || "KSEI")}). Data bulanan, jadi tidak menangkap jual-beli harian; kenaikan porsi asing beberapa bulan berturut-turut = akumulasi asing.</div>`;
}
function fundSummary(s, f) {     // ringkasan singkat untuk halaman saham (detail di FA / FS / DCF)
  if (!f) return `<span class="mut">Data fundamental belum tersedia untuk ${s.ticker}.</span>`;
  const up = upside(s), dy = dyield(s, f);
  return `<dl class="kv small">
    <dt>Rating kualitas</dt><dd>${f.rt ? `${rtBadge(f.rt)} <span class="mut">skor ${num(f.rt.s)}</span>` : "–"}</dd>
    <dt>Kapitalisasi</dt><dd>${big(f.mcap, "IDR")}</dd>
    <dt>PER / PBV</dt><dd>${xr(f.pe)} / ${xr(f.pbv, 2)}</dd>
    <dt>ROE / margin laba bersih</dt><dd>${pr(f.roe)} / ${pr(f.npm)}</dd>
    <dt>Utang / ekuitas</dt><dd>${f.der == null ? "–" : num(f.der, 2) + "x"}</dd>
    <dt>Dividend yield</dt><dd>${pr(dy)}</dd>
    <dt>Pertumbuhan pendapatan</dt><dd class="${cls(f.rev_g)}">${pct(f.rev_g, 0)}</dd>
    <dt>Selisih ke harga wajar <span class="mut">(DCF)</span></dt><dd class="${cls(up)}">${up == null ? "–" : (up > 0 ? "+" : "") + num(up, 0) + "%"}</dd></dl>`;
}
function closeDetail(push = true) {
  const el = $("#detail");
  if (el.hidden) return;
  disposeCharts(S.dcharts); disposeCharts(S.qmc || []); p3Purge(el); el.hidden = true; el.innerHTML = ""; document.body.style.overflow = ""; S.ticker = null;
  if (push) { history.pushState(null, "", "#" + S.view); }
  if (!$("#view").innerHTML) renderView();
}

/* ---------------- AI brief (hanya di artifact Claude; otomatis tersembunyi di tempat lain) ---------------- */
async function aiCap() {
  if (S.ai !== null) return S.ai;
  try { S.ai = (window.claude && typeof window.claude.use === "function" ? await window.claude.use("sample") : null) || false; } catch { S.ai = false; }
  return S.ai;
}
async function setupAI(s) {
  const sample = await aiCap();
  if (!sample || S.ticker !== s.ticker) return;
  $("#ai-panel").hidden = false;
  $("#ai-btn").onclick = async () => {
    const out = $("#ai-out"); out.textContent = "Menganalisis…";
    const ctx = { ticker: s.ticker, nama: s.name, sektor: s.sector, harga: s.last, sinyal: s.signal, skor: s.scores, level: s.levels, flow: s.flow, indikator: s.ind,
      alasan: s.reasons.map((r) => r.t), catatan: s.notes, rezim: S.d.market.regime.label, berita: S.d.news.filter((x) => x.tickers.includes(s.ticker)).slice(0, 6).map((x) => x.title),
      mode_data: S.d.meta.mode };
    const prompt = `Kamu analis kuantitatif saham Indonesia. Dari data model berikut (JSON), tulis brief singkat berbahasa Indonesia santai-lugas, maks 140 kata, format:
1) Setup (1 kalimat) 2) Money flow 3) Risiko utama 4) Rencana: entry, stop, target, dan kapan batal (invalidasi).
Jangan mengarang data di luar JSON. ${S.d.meta.mode === "demo" ? "Sebutkan bahwa ini data simulasi." : ""}
${JSON.stringify(ctx)}`;
    try {
      await sample(prompt, { modelTier: "quick", onText: ({ text }) => { out.textContent = text; } });
    } catch (e) {
      out.textContent = e && e.code === "rate_limited" ? "Terlalu sering — coba lagi sebentar." : e && e.code === "not_granted" ? "Izin AI tidak diberikan." : "AI tidak tersedia.";
      if (e && e.code === "not_granted") $("#ai-panel").hidden = true;
    }
  };
}

document.addEventListener("click", (e) => { if (e.target.closest("[data-reload]")) location.reload(); });
/* ---------------- command line & events ---------------- */
function runCmd(raw) {
  if (!S.d) return;
  const v = raw.trim().toUpperCase();
  if (!v) return;
  const toks = v.replace(/[<>,]/g, " ").split(/\s+/).filter((x) => x && !["EQUITY", "IJ", "GO"].includes(x));
  const [a, b, c] = toks;
  if (!a) return;
  if (a === "PEMILIK" || a === "OWNER") { ownerCmd(b); return; }
  if (stock(a) && (b === "JRNL" || b === "BUY" || b === "BELI") && isOwner()) { S.jpre = a; closeDetail(false); go("jrnl"); if (location.hash === "#jrnl") route(); return; }
  const alias = { UPD: "upd", UPDATE: "upd", CHANGELOG: "upd", RIWAYAT: "upd", VERSI: "upd", TRK: "trk", TRACK: "trk", PAPER: "trk", EVTS: "evts", KALENDER: "evts", CACS: "evts", DVD: "evts",
    JRNL: "jrnl", JURNAL: "jrnl", TRADE: "jrnl", TRADES: "jrnl", MAP: "map", IMAP: "map", HEATMAP: "map", MKT: "mkt", PASAR: "mkt", PORT: "porto", PORTO: "porto", RISK: "porto", RISIKO: "porto",
    NEWS: "news", BERITA: "news", SENT: "news", SENTIMEN: "news", NARASI: "news", HELP: "help", METODE: "help", BANTUAN: "help",
    RATING: "rating", RT: "rating", PERINGKAT: "rating", MAKRO: "makro", MACRO: "makro", POLITIK: "makro", RATE: "makro", BIRATE: "makro", SUKU: "makro", ECO: "makro" };
  const gone = ["FLOW", "SIG", "SIGNAL", "SINYAL", "BT", "BTEST", "BACKTEST", "W", "WATCH", "WL", "ALRT", "ALERT", "EQS", "SCREEN", "SCREENER", "SCR", "LP", "PANEL", "PAD", "LAUNCHPAD", "COMP", "CORR", "BANDING", "SEKTOR", "SECT", "PELUANG", "PROB", "FEAR"];
  if (gone.includes(a)) { toast(`Fungsi ${a} sudah dihapus. Money flow ada di halaman tiap saham (ketik kodenya, mis. BBCA).`); return; }
  if (alias[a] && !views().some((x) => x[0] === alias[a])) { toast("Fungsi " + a + " belum tersedia"); return; }
  if (a === "PORT" && b) {
    const eq = parseFloat(b.replace(/\./g, "")); if (eq > 0) { store.set("port", Object.assign(store.get("port", {}), { equity: eq })); }
  }
  if (alias[a]) { closeDetail(false); go(alias[a]); if (location.hash === "#" + alias[a]) route(); return; }
  if (stock(a)) {
    openDetail(a, true, { DES: "des", GP: "gp", G: "gp", FA: "fa", RV: "fa", DVD: "fa", DCF: "val", VAL: "val", CAPM: "capm", BETA: "capm", WACC: "capm", COE: "capm", FS: "fs", LK: "fs", LAPORAN: "fs", DVD: "dvd", DIVIDEN: "dvd", INF: "inf", CHIP: "inf", MODAL: "inf", QM: "qm", QUANT: "qm", MC: "qm", MONTE: "qm", GARCH: "qm", VOL: "qm", VAR: "qm", HMM: "qm", "3D": "d3", D3: "d3", TAHAN: "d3", HOLD: "d3", EE: "ee", PROYEKSI: "ee", FCST: "ee", FORECAST: "ee", CN: "cn", NEWS: "cn" }[b] || "gp"); return;
  }
  toast("Perintah tidak dikenal: " + a);
}
document.addEventListener("click", (e) => {
  const mch = e.target.closest("[data-mch],[data-mcd],[data-qms]"); if (mch && S.ticker && S.dtab === "qm") {
    if (mch.dataset.mch) S.mcH = +mch.dataset.mch; if (mch.dataset.mcd) S.mcDrift = mch.dataset.mcd; if (mch.dataset.qms) S.qms = mch.dataset.qms;
    const s = stock(S.ticker); disposeCharts(S.dcharts); $("#d-body").innerHTML = tabQm(s); qmAfter(s); $("#detail").scrollTop = 0; return; }
  const dt = e.target.closest("[data-dtab]"); if (dt && S.ticker) { openDetail(S.ticker, true, dt.dataset.dtab); return; }
  const mc = e.target.closest("[data-mapc]"); if (mc) { S.mapColor = mc.dataset.mapc; renderView(true); return; }
  const ms = e.target.closest("[data-maps]"); if (ms) { S.mapSize = ms.dataset.maps; renderView(true); return; }
  const m3 = e.target.closest("[data-map3]"); if (m3) { store.set("map3d", m3.dataset.map3 === "1"); renderView(true); return; }
  const ff = e.target.closest("[data-fsfr]"); if (ff && S.ticker) { S.fsfr = ff.dataset.fsfr; openDetail(S.ticker, false, "fs"); return; }
  if (e.target.closest("#e-reset") && S.ticker) { const o = store.get("fc", {}); delete o[S.ticker]; store.set("fc", o); openDetail(S.ticker, false, "ee"); return; }
  if (e.target.closest("#v-reset") && S.ticker) { store.set("val", {}); ["valg", "valcoe", "valw"].forEach((k) => { const g = store.get(k, {}); delete g[S.ticker]; store.set(k, g); }); openDetail(S.ticker, false, "val"); return; }
  // bandingkan / jurnal
  const dpo = e.target.closest("[data-dport]"); if (dpo) { pfAdd(dpo.dataset.dport); closeDetail(false); go("porto"); if (location.hash === "#porto") route(); return; }
  const djr = e.target.closest("[data-djr]"); if (djr) { S.jpre = djr.dataset.djr; closeDetail(false); go("jrnl"); if (location.hash === "#jrnl") route(); return; }
  if (e.target.closest("#j-add")) { jrAdd(); return; }
  if (e.target.closest("#j-undo")) { jrUndo(); return; }
  const jun = e.target.closest("[data-junsell]"); if (jun) { jrUnsell(jun.dataset.junsell); return; }
  const js = e.target.closest("[data-jsell]"); if (js) { S.jsell = +js.dataset.jsell; renderView(true); return; }
  const jok = e.target.closest("[data-jsok]"); if (jok) { jrSell(jok.dataset.jsok); return; }
  if (e.target.closest("[data-jscancel]")) { S.jsell = null; renderView(true); return; }
  const jd = e.target.closest("[data-jdel]"); if (jd) { if (confirmDel()) { const j = jr(), x = j.open.find((p) => String(p.id) === jd.dataset.jdel); j.open = j.open.filter((p) => String(p.id) !== jd.dataset.jdel); jrSave(j, `hapus posisi ${x ? x.t : ""}`); renderView(true); } return; }
  const jcd = e.target.closest("[data-jcdel]"); if (jcd) { if (confirmDel()) { const j = jr(), x = j.closed.find((p) => String(p.id) === jcd.dataset.jcdel); j.closed = j.closed.filter((p) => String(p.id) !== jcd.dataset.jcdel); jrSave(j, `hapus trade ${x ? x.t : ""}`); renderView(true); } return; }
  if (e.target.closest("#j-exp")) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: "idxq-jurnal", v: 1, at: new Date().toISOString(), jrnl: jr() }, null, 1)], { type: "application/json" }));
    a.download = `jurnal-idxq-${today()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); return; }
  const tk = e.target.closest("[data-t]"); if (tk && !e.target.closest("a")) { openDetail(tk.dataset.t); return; }
  const vw = e.target.closest("[data-view]"); if (vw) { closeDetail(false); go(vw.dataset.view); return; }
  const uk = e.target.closest("[data-updk]"); if (uk) { S.updk = uk.dataset.updk; renderView(true); return; }
  const so = e.target.closest("[data-sort]");
  if (so) { const [tab, k] = so.dataset.sort.split(":"); const cur = S.sort[tab]; S.sort[tab] = [k, cur[0] === k ? -cur[1] : (k === "ticker" || k === "sector" || k === "rank" ? 1 : -1)]; renderView(); return; }
  const fs = e.target.closest("[data-fsec]"); if (fs) { go("map"); return; }
  const lq = e.target.closest("[data-liq]"); if (lq) { S.liq = lq.dataset.liq === "1"; S.q = ""; S.cap = 200; renderView(); return; }
  if (e.target.closest("[data-more]")) { S.cap += 300; renderView(true); return; }
  if (e.target.closest("[data-close]")) { closeDetail(); }
  if (e.target.closest("[data-logout]")) { logout(); }
});
document.addEventListener("keydown", (e) => {
  if (!S.d) return;
  const inInput = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if (e.key === "Escape") { if (!$("#detail").hidden) closeDetail(); else document.activeElement.blur(); return; }
  const fk = /^F([1-9]|10)$/.exec(e.key);
  const nk = !inInput && /^[0-9]$/.test(e.key) ? (+e.key || 10) : null;
  if (fk || nk) { e.preventDefault(); closeDetail(false); const fv = views().find((v) => v[1] === "F" + (fk ? +fk[1] : nk)); if (fv) go(fv[0]); return; }
  if (e.key === "/" && !inInput) { e.preventDefault(); $("#cmd").focus(); }
  if (S.view === "jrnl" && !inInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); jrUndo(); }
});
$("#cmd").addEventListener("keydown", (e) => { if (e.key === "Enter") { runCmd(e.target.value); e.target.value = ""; e.target.blur(); } });
window.addEventListener("hashchange", () => { if (S.d) route(); });
$("#nav").addEventListener("wheel", (e) => {      // roda mouse menggulir menu fungsi ke samping
  const n = e.currentTarget; if (n.scrollWidth <= n.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  n.scrollLeft += e.deltaY; e.preventDefault();
}, { passive: false });
const confirmDel = () => { const k = "_del" + Date.now().toString().slice(0, -3); if (S.delArm && Date.now() - S.delArm < 3000) { S.delArm = 0; return true; } S.delArm = Date.now(); toast("Klik ✕ sekali lagi untuk menghapus"); return false; };
document.addEventListener("change", (e) => {      // bandingkan & jurnal
  if (e.target.id === "j-t") { const s = stock((e.target.value || "").trim().toUpperCase()); if (s) { $("#j-px").value = s.last; $("#j-sl").value = s.levels.sl || ""; $("#j-tp").value = s.levels.tp1 || ""; } return; }
  if (e.target.id === "j-imp" && e.target.files[0]) {
    e.target.files[0].text().then((txt) => { const o = JSON.parse(txt), j = o.jrnl || o; if (!Array.isArray(j.open) || !Array.isArray(j.closed)) throw new Error("format");
      const cur = jr(), ids = new Set(cur.open.concat(cur.closed).map((p) => String(p.id)));
      const add = (arr) => arr.filter((p) => p && p.t && p.px > 0 && p.lots > 0 && !ids.has(String(p.id)));
      const no = add(j.open), nc = add(j.closed).filter((p) => p.xpx > 0 && p.xd);
      cur.open = cur.open.concat(no); cur.closed = cur.closed.concat(nc); jrSave(cur, `impor ${no.length + nc.length} catatan`); toast(`Diimpor: ${no.length} posisi terbuka, ${nc.length} trade selesai`); renderView(true); })
      .catch(() => toast("File tidak bisa dibaca sebagai cadangan jurnal"));
  }
});
document.addEventListener("change", (e) => {      // asumsi proyeksi (EE)
  const m = /^e-(g|tg|m)$/.exec(e.target.id || ""); if (!m || !S.ticker) return;
  const v = parseFloat(e.target.value) / 100; if (!(v >= -0.5 && v <= 0.8)) return;
  const o = store.get("fc", {}), cur = o[S.ticker] || {};
  ["g", "tg", "m"].forEach((k) => { const el = $("#e-" + k); if (el && el.value !== "") cur[k] = parseFloat(el.value) / 100; });
  o[S.ticker] = cur; store.set("fc", o);
  const y = $("#detail").scrollTop; openDetail(S.ticker, false, "ee").then(() => { $("#detail").scrollTop = y; });
});
document.addEventListener("change", (e) => {      // asumsi valuasi
  const m = /^v-(w|g|tg|coe)$/.exec(e.target.id || ""); if (!m || !S.ticker) return;
  const v = parseFloat(e.target.value) / 100; if (!(v >= 0 && v <= 0.4)) return;
  if (m[1] === "g") store.set("valg", Object.assign(store.get("valg", {}), { [S.ticker]: v }));
  else if (m[1] === "coe" && store.get("valcoe", {})[S.ticker] != null) store.set("valcoe", { ...store.get("valcoe", {}), [S.ticker]: v });
  else if (m[1] === "w" && store.get("valw", {})[S.ticker] != null) store.set("valw", { ...store.get("valw", {}), [S.ticker]: v });
  else store.set("val", Object.assign(store.get("val", {}), { [m[1]]: v }));
  const y = $("#detail").scrollTop; openDetail(S.ticker, false, "val").then(() => { $("#detail").scrollTop = y; });
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "q") return;
  S.q = e.target.value; S.cap = 200;
  clearTimeout(S.qt); S.qt = setTimeout(() => { S.refocus = true; renderView(); }, 220);
});

/* ---------------- boot ---------------- */
S.view = (location.hash.replace("#", "") || "mkt");
if (!views().some((v) => v[0] === S.view)) S.view = "mkt";
let rzT; window.addEventListener("resize", () => { clearTimeout(rzT); rzT = setTimeout(() => { if (S.d && S.view === "map" && $("#detail").hidden) renderView(true); }, 200); });
load(true);
setInterval(tick, 1000);
if (!window.__DATA__) setInterval(() => load(false), 5 * 60 * 1000);
if ("serviceWorker" in navigator && location.protocol === "https:" && !window.__DATA__) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* tidak didukung */ });
}
})();
