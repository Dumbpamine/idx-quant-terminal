"""Evaluasi menyeluruh dua model (Des 2026). Hasil di log (baris "EVL|") + .cache/eval.json (artefak workflow).

    python -m engine.evalm --cache .cache/panels.pkl      (workflow "Evaluasi Model")
    python -m engine.evalm --demo --np 3 --limit 15       (uji cepat, data simulasi)

A. Model sinyal (momentum + akumulasi, portofolio Rp10 jt, mesin backtest.run yang sama dengan dashboard):
   kinerja vs IHSG, per tahun & sub-periode, jendela bergulir, statistik trade, konsentrasi laba, tanpa saham penyumbang
   terbesar, bootstrap blok, PSR & Deflated Sharpe, placebo pilihan acak (gerbang, filter & aturan keluar sama),
   biaya & keterlambatan eksekusi, ukuran modal & kapasitas, kepekaan parameter, regresi faktor (pasar + WML),
   benchmark momentum sederhana, gerbang pasar & track record live.
B. QM per saham (aturan v0.27: beli saat skor > 0, jual saat < 0): IC skor & per model terhadap return ke depan,
   return per kelompok skor, placebo timing acak per saham (paparan & lama pegang sama), ketahanan dua paruh
   (QM vs tahan terus & vs momentum satu saham), biaya, varian ambang.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import time
from statistics import NormalDist

import numpy as np
import pandas as pd

from . import backtest
from .flowmom import BASE, build, kpi
from .stkbt import KEYS, ROOT, qm_panel, setup

ND = NormalDist()
OUT: dict = {}
GROUP1 = ["PANI", "ARCI", "DSSA", "BRPT", "DEWA", "TPIA", "ANTM", "RAJA", "BRMS", "BBCA", "MEDC", "TAPG", "ENRG"]
N_TRIALS = 800          # perkiraan jumlah varian yang pernah diuji di riset repo ini (flowmom ±600, gateres 50, dst.)


def P(*a):
    print("EVL|", *a, flush=True)


def pc(x, d=1):
    return "–" if x is None or not np.isfinite(x) else f"{x * 100:+.{d}f}%"


def r4(x, d=4):
    return None if x is None or not np.isfinite(x) else round(float(x), d)


# ---------------------------------------------------------------- statistik umum
def eq_stats(eq: pd.Series, rf=0.05):
    eq = eq.dropna()
    r = eq.pct_change().dropna()
    yrs = max((eq.index[-1] - eq.index[0]).days / 365.25, 1e-9)
    ann = len(r) / yrs
    cagr = (eq.iloc[-1] / eq.iloc[0]) ** (1 / yrs) - 1 if eq.iloc[-1] > 0 else -1.0
    dd = eq / eq.cummax() - 1
    vol = r.std() * math.sqrt(ann)
    sh = (r.mean() * ann - rf) / vol if vol > 0 else 0.0
    dn = r[r < 0].std() * math.sqrt(ann)
    so = (r.mean() * ann - rf) / dn if dn > 0 else 0.0
    longest, cur0 = 0, None
    for d, v in dd.items():
        if v < -1e-4:
            cur0 = d if cur0 is None else cur0
            longest = max(longest, (d - cur0).days)
        else:
            cur0 = None
    mdd = float(dd.min())
    return {"cagr": cagr, "mdd": mdd, "vol": vol, "sharpe": sh, "sortino": so, "calmar": cagr / abs(mdd) if mdd < 0 else 0.0, "yrs": yrs,
            "uw_max_days": longest, "uw_now_days": (dd.index[-1] - cur0).days if cur0 is not None else 0, "dd_now": float(dd.iloc[-1]),
            "uw_frac": float((dd < -1e-4).mean()), "ann": ann}


def line(lab, s):
    P(f"  {lab:34s} CAGR {pc(s['cagr'])} | DD {pc(s['mdd'])} | Sharpe {s['sharpe']:.2f} | Sortino {s['sortino']:.2f} | Calmar {s['calmar']:.2f} | "
      f"vol {pc(s['vol'], 0)} | terlama di bawah puncak {s['uw_max_days']} hr")


def pack(s):
    return {k: r4(v) for k, v in s.items() if k != "ann"}


def ols_nw(y, X, lag=5):
    """OLS + galat baku Newey-West."""
    X = np.column_stack([np.ones(len(y)), X])
    b = np.linalg.lstsq(X, y, rcond=None)[0]
    e = y - X @ b
    n = len(y)
    XtX_i = np.linalg.inv(X.T @ X)
    S = (X * e[:, None]).T @ (X * e[:, None])
    for L in range(1, lag + 1):
        w = 1 - L / (lag + 1)
        G = (X[L:] * e[L:, None]).T @ (X[:-L] * e[:-L, None])
        S += w * (G + G.T)
    V = XtX_i @ S @ XtX_i
    se = np.sqrt(np.diag(V))
    r2 = 1 - e.var() / y.var()
    return b, b / se, r2


def psr(x, sr_star):
    """Probabilistic Sharpe Ratio (Bailey & López de Prado), satuan harian."""
    n = len(x)
    sd = x.std(ddof=1)
    sr = x.mean() / sd
    z0 = (x - x.mean()) / x.std(ddof=0)
    g3, g4 = float((z0 ** 3).mean()), float((z0 ** 4).mean())
    den = math.sqrt(max(1e-12, 1 - g3 * sr + (g4 - 1) / 4 * sr ** 2))
    return ND.cdf((sr - sr_star) * math.sqrt(n - 1) / den), sr, g3, g4


def sr_star(var_d, N):
    g = 0.5772156649
    return math.sqrt(var_d) * ((1 - g) * ND.inv_cdf(1 - 1 / N) + g * ND.inv_cdf(1 - 1 / (N * math.e)))


def block_boot(r, yrs, ann, rf, B=2000, blk=21, seed=7):
    rng = np.random.default_rng(seed)
    n = len(r)
    I = np.empty((B, n), dtype=np.int64)
    I[:, 0] = rng.integers(0, n, B)
    for t in range(1, n):
        jump = rng.random(B) < 1 / blk
        I[:, t] = np.where(jump, rng.integers(0, n, B), (I[:, t - 1] + 1) % n)
    R = r[I]
    cum = np.cumprod(1 + R, axis=1)
    cagr = cum[:, -1] ** (1 / yrs) - 1
    mdd = (cum / np.maximum.accumulate(cum, axis=1) - 1).min(axis=1)
    sh = (R.mean(axis=1) * ann - rf) / (R.std(axis=1) * math.sqrt(ann))
    return cagr, mdd, sh


# ---------------------------------------------------------------- A. model sinyal
def part_a(ctx, a):
    F, cfg, reg, comp, cond, ih, idx = (ctx[k] for k in ("F", "cfg", "reg", "comp", "cond", "ih", "idx"))
    rf = float(cfg["backtest"].get("risk_free_rate", 0.05))
    A: dict = {}
    OUT["A"] = A

    def run(cp=comp, cd=cond, cf=cfg, eq0=None):
        _, det = backtest.run(F, cp, cd, reg, cf, equity0=eq0, detail=True)
        return det

    t0 = time.time()
    det = run()
    df, tr = det["df"], det["trades"].copy()
    eq = df["eq"]
    eq0 = float(eq.iloc[0])
    ihs = df["ihsg"] / df["ihsg"].iloc[0] * eq0
    S0, SI = eq_stats(eq, rf), eq_stats(ihs, rf)
    sec_run = time.time() - t0
    P(f"[A1] KINERJA · {eq.index[0].date()} – {eq.index[-1].date()} ({S0['yrs']:.1f} th) · modal Rp{eq0:,.0f} · 1 run {sec_run:.0f} dtk")
    line("Model sinyal", S0)
    line("IHSG", SI)
    P(f"  akhir Rp{eq.iloc[-1]:,.0f} · DD sekarang {pc(S0['dd_now'])} ({S0['uw_now_days']} hr di bawah puncak) · % waktu di bawah puncak {S0['uw_frac'] * 100:.0f}%")
    A["perf"] = {"model": pack(S0), "ihsg": pack(SI), "start": str(eq.index[0].date()), "end": str(eq.index[-1].date()), "final": round(float(eq.iloc[-1]))}

    # beta / capture bulanan
    me, mi = eq.resample("ME").last().pct_change().dropna(), ihs.resample("ME").last().pct_change().dropna()
    beta = float(np.cov(me, mi)[0, 1] / mi.var())
    corr = float(me.corr(mi))
    upc = float(me[mi > 0].mean() / mi[mi > 0].mean())
    dnc = float(me[mi < 0].mean() / mi[mi < 0].mean())
    hit = float((me > mi).mean())
    P(f"  bulanan: beta {beta:.2f} · korelasi {corr:.2f} · up-capture {upc * 100:.0f}% · down-capture {dnc * 100:.0f}% · bulan > IHSG {hit * 100:.0f}% · "
      f"bulan positif {(me > 0).mean() * 100:.0f}%")
    P(f"  paparan: rata-rata investasi {df['inv'].mean() * 100:.0f}% · rata-rata {df['npos'].mean():.1f} posisi · hari tanpa posisi {(df['npos'] == 0).mean() * 100:.0f}%")
    A["mkt"] = {"beta": r4(beta, 3), "corr": r4(corr, 3), "upc": r4(upc, 3), "dnc": r4(dnc, 3), "hit": r4(hit, 3), "pos_month": r4(float((me > 0).mean()), 3),
                "inv": r4(float(df["inv"].mean()), 3), "npos": r4(float(df["npos"].mean()), 2), "flat": r4(float((df["npos"] == 0).mean()), 3)}

    # per tahun
    ye, yi = eq.groupby(eq.index.year).last(), ihs.groupby(ihs.index.year).last()
    yr = pd.concat([pd.Series([eq0]), ye]).pct_change().dropna().values
    yb = pd.concat([pd.Series([eq0]), yi]).pct_change().dropna().values
    rows = []
    for y, r_, b_ in zip(ye.index, yr, yb):
        g = eq[eq.index.year == y]
        rows.append({"y": int(y), "ret": r4(r_), "ihsg": r4(b_), "mdd": r4(float((g / g.cummax() - 1).min()))})
    P("[A2] PER TAHUN: " + " · ".join(f"{x['y']} {pc(x['ret'], 0)} (IHSG {pc(x['ihsg'], 0)})" for x in rows))
    P(f"  tahun negatif {sum(1 for x in rows if x['ret'] < 0)}/{len(rows)} · tahun kalah dari IHSG {sum(1 for x in rows if x['ret'] < x['ihsg'])}/{len(rows)}")
    A["yearly"] = rows

    # sub-periode
    end = eq.index[-1]
    SUB = [("2016–2019", None, "2019-12-31"), ("2020 (COVID)", "2020-01-01", "2020-12-31"), ("2021–2023", "2021-01-01", "2023-12-31"),
           ("2024–sekarang", "2024-01-01", None), ("12 bln terakhir", str((end - pd.Timedelta(days=365)).date()), None),
           ("24 bln terakhir", str((end - pd.Timedelta(days=730)).date()), None)]
    A["sub"] = []
    P("[A3] SUB-PERIODE")
    for lab, s0, s1 in SUB:
        e_ = eq.loc[s0:s1] if s0 or s1 else eq
        b_ = ihs.loc[e_.index]
        if len(e_) < 60:
            continue
        s = eq_stats(e_, rf)
        tot, totb = e_.iloc[-1] / e_.iloc[0] - 1, b_.iloc[-1] / b_.iloc[0] - 1
        P(f"  {lab:16s} total {pc(tot, 0)} (IHSG {pc(totb, 0)}) · CAGR {pc(s['cagr'])} · DD {pc(s['mdd'])} · Sharpe {s['sharpe']:.2f}")
        A["sub"].append({"lab": lab, "tot": r4(tot), "ihsg": r4(totb), "cagr": r4(s["cagr"]), "mdd": r4(s["mdd"]), "sharpe": r4(s["sharpe"], 2)})
    r12, b12 = (eq / eq.shift(252) - 1).dropna(), (ihs / ihs.shift(252) - 1).dropna()
    r36 = ((eq / eq.shift(756)) ** (1 / 3) - 1).dropna()
    P(f"  jendela 12 bln bergulir: negatif {(r12 < 0).mean() * 100:.0f}% · terburuk {pc(r12.min(), 0)} · median {pc(r12.median(), 0)} · > IHSG {(r12 > b12.reindex(r12.index)).mean() * 100:.0f}%"
      f" · CAGR 3 th bergulir terburuk {pc(r36.min()) if len(r36) else '–'}")
    A["roll"] = {"neg12": r4(float((r12 < 0).mean()), 3), "min12": r4(float(r12.min())), "med12": r4(float(r12.median())),
                 "beat12": r4(float((r12 > b12.reindex(r12.index)).mean()), 3), "min36": r4(float(r36.min())) if len(r36) else None}

    # statistik trade
    tr = tr.sort_values("d1").reset_index(drop=True)
    rets = tr["ret"].values
    wins, loss = rets[rets > 0], rets[rets <= 0]
    hold = np.array([np.busday_count(pd.Timestamp(x).date(), pd.Timestamp(y).date()) for x, y in zip(tr["d0"], tr["d1"])]) if len(tr) else np.array([])
    streak = mx = 0
    for r_ in rets:
        streak = streak + 1 if r_ <= 0 else 0
        mx = max(mx, streak)
    why = tr["why"].value_counts(normalize=True).round(3).to_dict() if len(tr) else {}
    P(f"[A4] TRADE: {len(tr)} trade ({len(tr) / S0['yrs']:.0f}/th) · menang {(rets > 0).mean() * 100:.0f}% · rata-rata menang {pc(wins.mean())} · kalah {pc(loss.mean())} · "
      f"payoff {wins.mean() / abs(loss.mean()):.2f} · ekspektasi/trade {pc(rets.mean(), 2)} · median pegang {np.median(hold):.0f} hr bursa · rugi beruntun terpanjang {mx}")
    P("  alasan keluar: " + " · ".join(f"{k} {v * 100:.0f}%" for k, v in why.items()))
    A["trades"] = {"n": int(len(tr)), "per_yr": r4(len(tr) / S0["yrs"], 1), "win": r4(float((rets > 0).mean()), 3), "avg_win": r4(float(wins.mean())),
                   "avg_loss": r4(float(loss.mean())), "payoff": r4(float(wins.mean() / abs(loss.mean())), 2), "exp": r4(float(rets.mean())),
                   "hold_med": int(np.median(hold)) if len(hold) else None, "streak": int(mx), "why": why}

    # konsentrasi laba
    pnl = tr["pnl"].values
    net, gross = float(pnl.sum()), float(pnl[pnl > 0].sum())
    srt = np.sort(pnl)[::-1]
    conc = {}
    for k in (5, 10, 20):
        top = float(srt[:k].sum())
        cg = ((eq.iloc[-1] - top) / eq0) ** (1 / S0["yrs"]) - 1 if eq.iloc[-1] - top > 0 else -1
        conc[k] = {"share_net": r4(top / net, 3), "share_gross": r4(top / gross, 3), "cagr_wo": r4(cg)}
    by_t = tr.groupby("t")["pnl"].sum().sort_values(ascending=False)
    uni = ctx["universe"]
    sec = tr["t"].map(lambda t: (uni.get(t) or {}).get("sector", "?") if isinstance(uni.get(t), dict) else "?")
    by_s = tr.groupby(sec)["pnl"].sum().sort_values(ascending=False)
    P(f"[A5] KONSENTRASI: laba bersih Rp{net:,.0f} · 10 trade terbaik = {conc[10]['share_net'] * 100:.0f}% laba bersih · tanpa 5/10/20 trade terbaik CAGR ≈ "
      f"{pc(conc[5]['cagr_wo'])} / {pc(conc[10]['cagr_wo'])} / {pc(conc[20]['cagr_wo'])}")
    P(f"  {by_t.size} saham pernah dibeli, {(by_t > 0).sum()} untung · penyumbang terbesar: " + ", ".join(f"{t} {v / net * 100:.0f}%" for t, v in by_t.head(8).items()))
    P("  per sektor: " + ", ".join(f"{s_} {v / net * 100:.0f}%" for s_, v in by_s.items()))
    A["conc"] = {"net": round(net), "top": conc, "n_tick": int(by_t.size), "n_pos": int((by_t > 0).sum()),
                 "top_t": [[t, r4(v / net, 3)] for t, v in by_t.head(10).items()], "sector": [[s_, r4(v / net, 3)] for s_, v in by_s.items()]}
    top5 = list(by_t.head(5).index)
    cd = {k: v.copy() for k, v in cond.items() if v is not None}
    cd["entry"].loc[:, top5] = False
    cd["strong"].loc[:, top5] = False
    s_ex = eq_stats(run(cd=cd)["df"]["eq"], rf)
    line(f"tanpa 5 saham terbesar ({','.join(top5)})", s_ex)
    A["conc"]["wo_top5"] = {"tickers": top5, **pack(s_ex)}

    # bootstrap & PSR
    r = eq.pct_change().dropna().values
    cg_b, dd_b, sh_b = block_boot(r, S0["yrs"], S0["ann"], rf, B=400 if a.demo else 2000)
    P(f"[A6] BOOTSTRAP BLOK (21 hr, {len(cg_b)}×): CAGR 5–95% {pc(np.percentile(cg_b, 5))} … {pc(np.percentile(cg_b, 95))} · median {pc(np.median(cg_b))} · "
      f"P(CAGR<0) {(cg_b < 0).mean() * 100:.1f}% · P(CAGR<IHSG {pc(SI['cagr'])}) {(cg_b < SI['cagr']).mean() * 100:.1f}% · "
      f"max DD 5–95% {pc(np.percentile(dd_b, 5))} … {pc(np.percentile(dd_b, 95))} · P(DD lebih dalam dari −30%) {(dd_b < -0.30).mean() * 100:.0f}%")
    A["boot"] = {"cagr": [r4(np.percentile(cg_b, q)) for q in (5, 25, 50, 75, 95)], "mdd": [r4(np.percentile(dd_b, q)) for q in (5, 25, 50, 75, 95)],
                 "sharpe": [r4(np.percentile(sh_b, q), 3) for q in (5, 50, 95)], "p_neg": r4(float((cg_b < 0).mean()), 3),
                 "p_lt_ihsg": r4(float((cg_b < SI["cagr"]).mean()), 3), "p_dd30": r4(float((dd_b < -0.30).mean()), 3)}
    rf_d = rf / S0["ann"]
    x = r - rf_d

    # placebo pilihan acak (gerbang, likuiditas, batas ATR & aturan keluar sama)
    s = cfg["signal"]
    c = F["c"]
    gate = np.ones((len(idx), 1), bool)
    if s.get("market_filter"):
        gate = (reg["ihsg"] > reg[str(s["market_filter"]).lower()]).reindex(idx).fillna(False).values[:, None]
    base_el = F["liquid"].fillna(False).values & ~cond["exit"].fillna(False).values & gate
    if s.get("max_atr_pct"):
        base_el &= (F["atr_pct"] <= float(s["max_atr_pct"])).fillna(False).values
    trend = ((c > F["ma50"]) & (F["ma20"] > F["ma50"])).fillna(False).values
    ent = cond["entry"].fillna(False).values
    res_p = {}
    for lab, el, n_seed in (("acak", base_el, a.np), ("acak + tren naik", base_el & trend, max(2, a.np // 2))):
        rate = ent.sum() / max(1, el.sum())
        rng = np.random.default_rng(11)
        Z = []
        for k in range(n_seed):
            e = el & (rng.random(el.shape) < rate)
            cdp = {"entry": pd.DataFrame(e, index=idx, columns=c.columns), "strong": pd.DataFrame(False, index=idx, columns=c.columns), "exit": cond["exit"]}
            cpp = pd.DataFrame(rng.random(el.shape), index=idx, columns=c.columns)
            d_ = run(cp=cpp, cd=cdp)["df"]
            z = eq_stats(d_["eq"], rf)
            Z.append(z)
        cg = np.array([z["cagr"] for z in Z])
        cm = np.array([z["calmar"] for z in Z])
        shp = np.array([z["sharpe"] for z in Z])
        pct = float((cm < S0["calmar"]).mean())
        P(f"[A7] PLACEBO pilihan {lab} ({n_seed} seed, porsi sinyal {rate * 100:.2f}%/hari): CAGR median {pc(np.median(cg))} (min {pc(cg.min())}, maks {pc(cg.max())}) · "
          f"Calmar median {np.median(cm):.2f} (maks {cm.max():.2f}) · model di persentil {pct * 100:.0f}")
        res_p[lab] = {"n": n_seed, "cagr": [r4(cg.min()), r4(np.median(cg)), r4(cg.max())], "calmar": [r4(cm.min(), 3), r4(np.median(cm), 3), r4(cm.max(), 3)],
                      "sharpe_med": r4(float(np.median(shp)), 3), "model_pct": r4(pct, 3), "mdd_med": r4(float(np.median([z["mdd"] for z in Z])))}
    A["placebo"] = res_p

    # eksekusi: biaya, keterlambatan, ukuran modal & kapasitas
    P("[A8] EKSEKUSI")
    A["exec"] = []
    for lab, slip in (("slippage +0,25%/sisi", 0.0025), ("slippage +0,5%/sisi", 0.005)):
        cf = copy.deepcopy(cfg)
        cf["idx_rules"]["fee_buy"] = float(cf["idx_rules"]["fee_buy"]) + slip
        cf["idx_rules"]["fee_sell"] = float(cf["idx_rules"]["fee_sell"]) + slip
        z = eq_stats(run(cf=cf)["df"]["eq"], rf)
        line(lab, z)
        A["exec"].append({"lab": lab, **pack(z)})
    cdl = {k: cond[k].shift(1).fillna(False).astype(bool) for k in ("entry", "strong", "exit")}
    z = eq_stats(run(cd=cdl)["df"]["eq"], rf)
    line("eksekusi telat 1 hari", z)
    A["exec"].append({"lab": "telat 1 hari", **pack(z)})
    cap = {}
    for e0 in (5e7, 1e8, 1e9):
        d_ = run(eq0=e0)
        z = eq_stats(d_["df"]["eq"], rf)
        line(f"modal Rp{e0 / 1e6:,.0f} jt", z)
        A["exec"].append({"lab": f"modal {e0:.0f}", **pack(z)})
        if e0 == 1e9 and len(d_["trades"]):
            t_ = d_["trades"]
            av = F["avg_val20"]
            ratio = []
            for row in t_.itertuples():
                i0 = idx.searchsorted(pd.Timestamp(row.d0))
                adv = av.iat[max(0, i0 - 1), av.columns.get_loc(row.t)]
                if np.isfinite(adv) and adv > 0:
                    ratio.append(row.w * row.eq0 / adv)
            ratio = np.array(ratio)
            for scale in (1, 10):
                rr = ratio * scale
                cap[scale] = {"med": r4(float(np.median(rr)), 4), "p90": r4(float(np.percentile(rr, 90)), 4), "gt10": r4(float((rr > 0.10).mean()), 3),
                              "gt25": r4(float((rr > 0.25).mean()), 3)}
                P(f"  kapasitas modal Rp{scale:,} M: posisi = median {np.median(rr) * 100:.1f}% nilai transaksi harian (p90 {np.percentile(rr, 90) * 100:.0f}%) · "
                  f"trade > 10% ADV {(rr > 0.10).mean() * 100:.0f}% · > 25% ADV {(rr > 0.25).mean() * 100:.0f}%")
    A["cap"] = cap

    # kepekaan parameter
    P("[A9] KEPEKAAN PARAMETER (Calmar paruh 1 / paruh 2)")
    q0 = kpi(df, len(tr))
    P(f"  {'MODEL SEKARANG':30s} CAGR {pc(q0['cagr'])} | DD {pc(q0['mdd'])} | Calmar {q0['calmar']:.2f} | paruh {q0['h'][0][2]:.2f} / {q0['h'][1][2]:.2f}")
    GRID = [("gerbang flow/mom 50/60", {"gate": "t50/60"}, None), ("gerbang 60/60", {"gate": "t60/60"}, None), ("gerbang 60/80", {"gate": "t60/80"}, None),
            ("gerbang 70/70", {"gate": "t70/70"}, None), ("gerbang 70/80", {"gate": "t70/80"}, None), ("gerbang 50/70", {"gate": "t50/70"}, None),
            ("ambang skor 55", {"buy": 55}, None), ("ambang skor 65", {"buy": 65}, None),
            ("6 posisi", None, ("backtest", "max_positions", 6)), ("10 posisi", None, ("backtest", "max_positions", 10)),
            ("risiko 0,75%", None, ("backtest", "risk_per_trade", 0.0075)), ("risiko 1,25%", None, ("backtest", "risk_per_trade", 0.0125)),
            ("stop awal 1,5 ATR", None, ("signal", "atr_stop_mult", 1.5)), ("stop awal 2,5 ATR", None, ("signal", "atr_stop_mult", 2.5)),
            ("tanpa rem drawdown", None, ("backtest", "dd_brake", None)), ("tanpa gerbang MA200", None, ("signal", "market_filter", None))]
    srs = []
    A["grid"] = []
    both = 0
    for lab, vb, ct in GRID:
        cf, v = cfg, BASE
        if ct:
            cf = copy.deepcopy(cfg)
            cf[ct[0]][ct[1]] = ct[2]
        if vb:
            v = {**BASE, **vb}
        cp, cd = (comp, cond) if (vb is None and ct[0] == "backtest") else build(F, cf, reg, v)
        d_ = run(cp=cp, cd=cd, cf=cf)
        q = kpi(d_["df"], len(d_["trades"]))
        rr = d_["df"]["eq"].pct_change().dropna().values - rf_d
        srs.append(rr.mean() / rr.std())
        b2 = q["h"][0][2] > q0["h"][0][2] and q["h"][1][2] > q0["h"][1][2]
        both += b2
        P(f"  {lab:30s} CAGR {pc(q['cagr'])} | DD {pc(q['mdd'])} | Calmar {q['calmar']:.2f} | paruh {q['h'][0][2]:.2f} / {q['h'][1][2]:.2f}{'  ← lebih baik di dua paruh' if b2 else ''}")
        A["grid"].append({"lab": lab, "cagr": r4(q["cagr"]), "mdd": r4(q["mdd"]), "calmar": r4(q["calmar"], 3), "h": [r4(q["h"][0][2], 3), r4(q["h"][1][2], 3)], "both": bool(b2)})
    cgs = np.array([g["cagr"] for g in A["grid"]])
    P(f"  rentang CAGR tetangga {pc(cgs.min())} … {pc(cgs.max())} · median {pc(np.median(cgs))} · lebih baik di dua paruh {both}/{len(GRID)}")

    # PSR / Deflated Sharpe
    p0, srd, g3, g4 = psr(x, 0.0)
    var_grid = float(np.var(srs + [srd], ddof=1))
    var_broad = (0.30 / math.sqrt(S0["ann"])) ** 2          # sebaran Sharpe tahunan antar-varian ±0,30 (riset flowmom: CAGR 4,6–28%)
    st_g, st_b = sr_star(var_grid, N_TRIALS), sr_star(var_broad, N_TRIALS)
    dsr_g, dsr_b = psr(x, st_g)[0], psr(x, st_b)[0]
    sq = math.sqrt(S0["ann"])
    P(f"[A10] SIGNIFIKANSI: Sharpe tahunan {srd * sq:.2f} (skew {g3:.2f}, kurtosis {g4:.1f}) · PSR(>0) {p0 * 100:.1f}% · "
      f"Deflated Sharpe ({N_TRIALS} uji): ambang Sharpe {st_g * sq:.2f} → DSR {dsr_g * 100:.0f}% (sebaran tetangga) · ambang {st_b * sq:.2f} → DSR {dsr_b * 100:.0f}% (sebaran lebar)")
    A["sig"] = {"sharpe": r4(srd * sq, 3), "skew": r4(g3, 2), "kurt": r4(g4, 2), "psr0": r4(p0, 4), "n_trials": N_TRIALS,
                "sr0_grid": r4(st_g * sq, 3), "dsr_grid": r4(dsr_g, 4), "sr0_broad": r4(st_b * sq, 3), "dsr_broad": r4(dsr_b, 4)}

    # faktor & benchmark momentum sederhana
    L = F["liquid"].fillna(False)
    m12 = F["mom_12_1"]
    rd = c.pct_change(fill_method=None).clip(-0.5, 1.0).fillna(0.0)
    mo = pd.Series(idx.month, index=idx)
    mend = idx[(mo != mo.shift(-1)).values]
    gser = pd.Series(gate[:, 0], index=idx)
    Wl = pd.DataFrame(np.nan, index=mend, columns=c.columns)
    Wn, Wg = Wl.copy(), Wl.copy()
    fee_rt = float(cfg["idx_rules"]["fee_buy"]) + float(cfg["idx_rules"]["fee_sell"])
    for d in mend:
        xx = m12.loc[d][L.loc[d]].dropna()
        if len(xx) < 20:
            continue
        q_ = xx.rank(pct=True)
        w = pd.Series(0.0, index=c.columns)
        w[q_[q_ >= 0.7].index] = 1 / (q_ >= 0.7).sum()
        w[q_[q_ <= 0.3].index] = -1 / (q_ <= 0.3).sum()
        Wl.loc[d] = w.values
        top = xx.sort_values(ascending=False).index[:8]
        w2 = pd.Series(0.0, index=c.columns)
        w2[top] = 1 / 8
        Wn.loc[d] = w2.values
        Wg.loc[d] = (w2 * float(gser.loc[d])).values
    out_b = {}
    for lab, W in (("WML", Wl), ("mom8", Wn), ("mom8g", Wg)):
        Wd = W.reindex(idx).ffill().shift(1).fillna(0.0)
        ret = (Wd * rd).sum(axis=1)
        if lab != "WML":
            to = Wd.diff().abs().sum(axis=1).fillna(0.0)
            ret = ret - to * fee_rt / 2
        out_b[lab] = ret.loc[eq.index]
    wml = out_b["WML"].values[1:]
    mkt = ihs.pct_change().dropna().values
    y = x
    b1, t1_, r2_1 = ols_nw(y, (mkt - rf_d)[:, None])
    b2_, t2_, r2_2 = ols_nw(y, np.column_stack([mkt - rf_d, wml]))
    ann = S0["ann"]
    P(f"[A11] FAKTOR (harian, Newey-West): CAPM alfa {b1[0] * ann * 100:+.1f}%/th (t {t1_[0]:.2f}), beta {b1[1]:.2f}, R² {r2_1:.2f} · "
      f"+WML: alfa {b2_[0] * ann * 100:+.1f}%/th (t {t2_[0]:.2f}), beta pasar {b2_[1]:.2f}, beban WML {b2_[2]:.2f} (t {t2_[2]:.2f}), R² {r2_2:.2f}")
    A["factor"] = {"capm_alpha": r4(b1[0] * ann), "capm_t": r4(t1_[0], 2), "beta": r4(b1[1], 3), "r2": r4(r2_1, 3),
                   "alpha2": r4(b2_[0] * ann), "t2": r4(t2_[0], 2), "beta2": r4(b2_[1], 3), "wml": r4(b2_[2], 3), "wml_t": r4(t2_[2], 2), "r2_2": r4(r2_2, 3)}
    A["bench"] = {}
    for lab, k in (("Momentum 12-1 top-8 bulanan", "mom8"), ("… + gerbang IHSG > MA200", "mom8g"), ("WML long-short (faktor)", "WML")):
        e_ = (1 + out_b[k]).cumprod() * eq0
        z = eq_stats(e_, rf)
        line(lab, z)
        A["bench"][k] = pack(z)
    cr = float(np.corrcoef(r, out_b["mom8g"].values[1:])[0, 1])
    P(f"  korelasi harian model vs momentum sederhana bergerbang {cr:.2f}")
    A["bench"]["corr_mom8g"] = r4(cr, 3)

    # gerbang pasar & live
    gs = gser.loc[eq.index]
    runs, cur = [], 0
    for v in gs.values:
        if not v:
            cur += 1
        elif cur:
            runs.append(cur)
            cur = 0
    closed_now = cur
    if cur:
        runs.append(cur)
    last_open = gs[gs].index[-1] if gs.any() else None
    P(f"[A12] GERBANG IHSG > MA200: tertutup {(~gs).mean() * 100:.0f}% hari · rentang tertutup terpanjang {max(runs) if runs else 0} hr bursa · "
      f"median {int(np.median(runs)) if runs else 0} hr · sekarang {'TERTUTUP ' + str(closed_now) + ' hr bursa (terakhir buka ' + str(last_open.date()) + ')' if closed_now else 'TERBUKA'}")
    A["gate"] = {"closed_frac": r4(float((~gs).mean()), 3), "max_run": int(max(runs)) if runs else 0, "med_run": int(np.median(runs)) if runs else 0,
                 "closed_now": int(closed_now), "last_open": str(last_open.date()) if last_open is not None else None}
    try:
        T = json.loads((ROOT / "track" / "idx.json").read_text())
        pf = T.get("pf", {})
        eqs = pf.get("eq", [])
        P(f"  track record live sejak {T.get('start')}: {len(T.get('days', []))} hari, {len(pf.get('trades', []))} trade, posisi {len(pf.get('pos', {}))}, "
          f"ekuitas Rp{eqs[-1][1]:,.0f}" if eqs else "  track record live: belum ada data")
        A["live"] = {"start": T.get("start"), "days": len(T.get("days", [])), "trades": len(pf.get("trades", [])), "eq": eqs[-1][1] if eqs else None}
    except Exception as e:  # noqa: BLE001
        P("  track record live tidak terbaca", e)


# ---------------------------------------------------------------- B. QM per saham
def part_b(ctx, a):
    F, cfg, idx, liq, comp, cond, reg = (ctx[k] for k in ("F", "cfg", "idx", "liq", "comp", "cond", "reg"))
    B: dict = {}
    OUT["B"] = B
    ir = cfg["idx_rules"]
    fb, fs = float(ir["fee_buy"]), float(ir["fee_sell"])
    T_all = [t for t in F["c"].columns if int(liq[t].sum()) >= 120]
    t0 = time.time()
    Q = qm_panel(ctx, T_all)
    P(f"[B0] skor QM titik-waktu untuk {len(T_all)} saham yang pernah likuid · {time.time() - t0:.0f} dtk")
    S = pd.DataFrame(Q["S"], index=idx, columns=T_all)
    c, o = F["c"][T_all], F["o"][T_all]
    L = liq[T_all]
    px1 = o.shift(-1).where(o.shift(-1) > 0, c.shift(-1))
    f20 = (c.shift(-20) / px1 - 1).clip(-0.95, 5)
    f60 = (c.shift(-60) / px1 - 1).clip(-0.95, 5)
    mid = idx[len(idx) // 2]

    # IC lintas saham
    def ic(X, Y, step):
        out = []
        M = (L & X.notna() & Y.notna()).values
        Xv, Yv = X.values, Y.values
        for i in range(0, len(idx), step):
            m = M[i]
            if m.sum() < 20:
                continue
            x_, y_ = Xv[i, m], Yv[i, m]
            if np.std(x_) == 0:
                continue
            out.append((idx[i], np.corrcoef(pd.Series(x_).rank().values, pd.Series(y_).rank().values)[0, 1]))
        return pd.Series(dict(out), dtype=float)
    B["ic"] = {}
    for lab, Y, h in (("20 hr", f20, 20), ("60 hr", f60, 60)):
        s5 = ic(S, Y, 5)
        sn = ic(S, Y, h)
        tt = sn.mean() / sn.std() * math.sqrt(len(sn)) if len(sn) > 2 else float("nan")
        h1, h2 = s5[s5.index < mid].mean(), s5[s5.index >= mid].mean()
        P(f"[B1] IC skor QM vs return {lab} ke depan: rata-rata {s5.mean():+.3f} · t (tanpa tumpang tindih, n={len(sn)}) {tt:.2f} · paruh {h1:+.3f} / {h2:+.3f} · "
          f"% hari IC > 0 {(s5 > 0).mean() * 100:.0f}%")
        B["ic"][lab] = {"mean": r4(s5.mean()), "t": r4(tt, 2), "h": [r4(h1), r4(h2)], "pos": r4(float((s5 > 0).mean()), 3), "n": int(len(sn))}

    # kelompok skor (return 60 hr di atas rata-rata saham likuid hari itu)
    Lm = L & S.notna() & f60.notna()
    ex60 = f60.where(Lm).sub(f60.where(Lm).mean(axis=1), axis=0)
    samp = np.zeros(len(idx), bool)
    samp[::5] = True
    BK = [("≤ −5", -99, -5), ("−4…−2", -4, -2), ("−1…+1", -1, 1), ("+2…+4", 2, 4), ("≥ +5", 5, 99)]
    B["bucket"] = []
    parts = []
    DT = np.repeat(idx.values[:, None], len(T_all), 1)
    for lab, lo, hi in BK:
        mv = ((S >= lo) & (S <= hi) & Lm).values & samp[:, None]
        v = ex60.values[mv]
        dts = DT[mv]
        v1, v2 = v[dts < np.datetime64(mid)], v[dts >= np.datetime64(mid)]
        raw = f60.values[mv]
        parts.append(f"{lab}: {pc(np.nanmean(v))} (paruh {pc(np.nanmean(v1))}/{pc(np.nanmean(v2))}, n {len(v)}, naik {np.nanmean(raw > 0) * 100:.0f}%)")
        B["bucket"].append({"lab": lab, "ex": r4(float(np.nanmean(v))), "h": [r4(float(np.nanmean(v1))), r4(float(np.nanmean(v2)))], "n": int(len(v)),
                            "up": r4(float(np.nanmean(raw > 0)), 3)})
    P("[B2] RETURN 60 HR DI ATAS RATA-RATA PER KELOMPOK SKOR QM: " + " · ".join(parts))

    # per model
    P("[B3] PER MODEL (return 60 hr di atas rata-rata: vonis Positif − Negatif, paruh 1 / 2)")
    B["models"] = []
    for k in KEYS:
        Vk = pd.DataFrame(Q["V"][k], index=idx, columns=T_all)
        res = []
        for h_ in (idx < mid, idx >= mid):
            mm = Lm.values & samp[:, None] & h_[:, None]
            pv, nv = ex60.values[mm & (Vk.values == 1)], ex60.values[mm & (Vk.values == -1)]
            res.append((np.nanmean(pv) if len(pv) else np.nan, np.nanmean(nv) if len(nv) else np.nan, len(pv), len(nv)))
        d1, d2 = res[0][0] - res[0][1], res[1][0] - res[1][1]
        ok = "searah benar di dua paruh" if d1 > 0 and d2 > 0 else "TERBALIK di dua paruh" if d1 < 0 and d2 < 0 else "tidak konsisten"
        P(f"  {k:8s} Positif−Negatif {pc(d1)} / {pc(d2)} · {ok} · n Positif {res[0][2] + res[1][2]}, Negatif {res[0][3] + res[1][3]}")
        B["models"].append({"k": k, "d": [r4(d1), r4(d2)], "ok": ok})

    # strategi per saham (pendekatan close-to-close, biaya dihitung saat ganti posisi)
    T_now = [t for t in T_all if bool(liq[t].iloc[-1])]
    if a.limit:
        T_now = T_now[:a.limit]
    cv = F["c"][T_now].ffill().values
    rr = np.vstack([np.zeros((1, len(T_now))), cv[1:] / cv[:-1] - 1])
    rr = np.nan_to_num(rr, nan=0.0, posinf=0.0, neginf=0.0)
    Sv = S[T_now].values
    D = len(idx)

    def qpos(sc, thr=1):
        pos = np.zeros(D)
        st = 0
        for t in range(D):
            pos[t] = st
            s_ = sc[t]
            if not np.isfinite(s_):
                continue
            if st == 0 and s_ >= thr:
                st = 1
            elif st == 1 and s_ < 0:
                st = 0
        return pos

    def curve(pos, r_, fee=True):
        ch = np.diff(pos, prepend=0.0)
        cost = np.where(ch > 0, fb, np.where(ch < 0, fs, 0.0)) if fee else 0.0
        return np.cumprod(1 + pos * r_ - cost)

    def cagr(e, i0, i1):
        yrs = (idx[i1] - idx[i0]).days / 365.25
        return (e[i1] / e[i0]) ** (1 / yrs) - 1 if yrs > 0.5 and e[i0] > 0 and e[i1] > 0 else np.nan

    # momentum satu saham (mesin asli) -> kurva ekuitas
    cfg1 = copy.deepcopy(cfg)
    cfg1["backtest"].update({"max_positions": 1, "sizing": "equal"})
    ENT0, STR0 = cond["entry"].fillna(False).values, cond["strong"].fillna(False).values
    cols = list(F["c"].columns)

    def mom_curve(t, start):
        j = cols.index(t)
        e = np.zeros_like(ENT0)
        e[start:, j] = ENT0[start:, j]
        st_ = np.zeros_like(STR0)
        st_[start:, j] = STR0[start:, j]
        c1 = {"entry": pd.DataFrame(e, index=idx, columns=cols), "strong": pd.DataFrame(st_, index=idx, columns=cols), "exit": cond["exit"]}
        _, det = backtest.run(F, comp, c1, reg, cfg1, detail=True)
        return det["df"]["eq"].reindex(idx).values

    rng = np.random.default_rng(5)
    M = 60 if a.demo else 300
    rows = []
    t1 = time.time()
    for j, t in enumerate(T_now):
        sc = Sv[:, j]
        fin = np.where(np.isfinite(sc))[0]
        okc = np.where(np.isfinite(F["c"][t].values))[0]
        if len(fin) < 250:
            continue
        i0, i1 = int(fin[0]), int(okc[-1])
        r_ = rr[:, j].copy()
        r_[:i0 + 1] = 0.0
        pos = qpos(sc)
        eqq, eqg = curve(pos, r_), curve(pos, r_, False)
        eq2, eq4 = curve(qpos(sc, 2), r_), curve(qpos(sc, 4), r_)
        bh = np.cumprod(1 + r_)
        im = i0 + (i1 - i0) // 2
        row = {"t": t, "yrs": (idx[i1] - idx[i0]).days / 365.25, "qm": cagr(eqq, i0, i1), "qm_g": cagr(eqg, i0, i1), "qm2": cagr(eq2, i0, i1), "qm4": cagr(eq4, i0, i1),
               "bh": cagr(bh, i0, i1), "qm_h": (cagr(eqq, i0, im), cagr(eqq, im, i1)), "bh_h": (cagr(bh, i0, im), cagr(bh, im, i1)),
               "expo": float(pos[i0:i1 + 1].mean()), "ntr": int((np.diff(pos[i0:i1 + 1]) > 0).sum())}
        # placebo timing acak: rantai Markov dengan lama pegang & lama kas rata-rata sama dengan QM saham ini
        seg = pos[i0 + 1:i1 + 1]
        if row["ntr"] >= 2 and 0 < seg.mean() < 1:
            chg = np.flatnonzero(np.diff(seg)) + 1
            runs = np.split(seg, chg)
            din = np.mean([len(x) for x in runs if x[0] == 1])
            dout = np.mean([len(x) for x in runs if x[0] == 0])
            st = rng.random(M) < seg.mean()
            n = len(seg)
            Pm = np.empty((M, n))
            for k in range(n):
                Pm[:, k] = st
                u = rng.random(M)
                st = np.where(st, u >= 1 / din, u < 1 / dout)
            rs = r_[i0 + 1:i1 + 1]
            ch = np.diff(np.column_stack([np.zeros(M), Pm]), axis=1)
            cost = np.where(ch > 0, fb, np.where(ch < 0, fs, 0.0))
            ep = np.cumprod(1 + Pm * rs - cost, axis=1)[:, -1]
            yrs = row["yrs"]
            pc_ = np.where(ep > 0, ep ** (1 / yrs) - 1, -1)
            row["plc_pct"] = float((pc_ < row["qm"]).mean())
            row["plc_med"] = float(np.median(pc_))
        try:
            me = mom_curve(t, i0)
            fm = np.where(np.isfinite(me))[0]
            if len(fm):
                ic_ = max(i0, int(fm[0]))                 # jendela bersama (mesin backtest mulai tepat 10 th lalu)
                imc = ic_ + (i1 - ic_) // 2
                row["mom"] = cagr(me, ic_, i1)
                row["qm_c"] = cagr(eqq, ic_, i1)
                row["mom_h"] = (cagr(me, ic_, imc), cagr(me, imc, i1))
                row["qmc_h"] = (cagr(eqq, ic_, imc), cagr(eqq, imc, i1))
        except Exception as ex:  # noqa: BLE001
            P("momentum gagal", t, ex)
        rows.append(row)
    P(f"[B4] simulasi {len(rows)} saham · {time.time() - t1:.0f} dtk")
    R = pd.DataFrame(rows).set_index("t")
    med = lambda s_: float(np.nanmedian(s_))  # noqa: E731
    P(f"  median CAGR: QM {pc(med(R.qm))} (tanpa biaya {pc(med(R.qm_g))}; biaya ≈ {(med(R.qm_g) - med(R.qm)) * 100:.1f} poin/th, median {R.ntr.median():.0f} trade) · "
      f"QM ≥ 2 {pc(med(R.qm2))} · QM ≥ 4 {pc(med(R.qm4))} · tahan terus {pc(med(R.bh))} · momentum 1 saham {pc(med(R.get('mom', pd.Series(dtype=float))))}")
    P(f"  QM > tahan terus {(R.qm > R.bh).mean() * 100:.0f}% saham · QM ≥ 4 > tahan terus {(R.qm4 > R.bh).mean() * 100:.0f}% · paparan QM median {R.expo.median() * 100:.0f}%")
    B["stk"] = {"n": int(len(R)), "qm": r4(med(R.qm)), "qm_gross": r4(med(R.qm_g)), "qm2": r4(med(R.qm2)), "qm4": r4(med(R.qm4)), "bh": r4(med(R.bh)),
                "mom": r4(med(R["mom"])) if "mom" in R else None, "beat_bh": r4(float((R.qm > R.bh).mean()), 3), "beat_bh4": r4(float((R.qm4 > R.bh).mean()), 3),
                "expo": r4(float(R.expo.median()), 3), "ntr": int(R.ntr.median())}
    if "plc_pct" in R:
        pp = R.plc_pct.dropna()
        n_ = len(pp)
        a50, a90 = float((pp > 0.5).mean()), float((pp > 0.9).mean())
        z50 = (a50 - 0.5) / math.sqrt(0.25 / n_)
        z90 = (a90 - 0.1) / math.sqrt(0.09 / n_)
        P(f"[B5] PLACEBO TIMING ACAK ({M} jalur/saham, paparan & lama pegang sama): {n_} saham · persentil QM median {pp.median() * 100:.0f} · "
          f"di atas median placebo {a50 * 100:.0f}% saham (acak = 50%, z {z50:.1f}) · di atas p90 {a90 * 100:.0f}% (acak = 10%, z {z90:.1f})")
        B["placebo"] = {"n": n_, "pct_med": r4(float(pp.median()), 3), "above50": r4(a50, 3), "z50": r4(z50, 2), "above90": r4(a90, 3), "z90": r4(z90, 2)}

    # ketahanan dua paruh
    def persist(diff_h):
        d1 = np.array([x[0] for x in diff_h])
        d2 = np.array([x[1] for x in diff_h])
        ok = np.isfinite(d1) & np.isfinite(d2)
        d1, d2 = d1[ok], d2[ok]
        rho = float(pd.Series(d1).rank().corr(pd.Series(d2).rank())) if len(d1) > 5 else float("nan")
        w1 = d1 > 0
        p = float((d2[w1] > 0).mean()) if w1.any() else float("nan")
        return rho, p, float((d2 > 0).mean()), int(w1.sum()), int(len(d1))
    dbh = [(q[0] - b[0], q[1] - b[1]) for q, b in zip(R.qm_h, R.bh_h)]
    rho, p, base, nw, n_ = persist(dbh)
    P(f"[B6] DUA PARUH · QM − tahan terus: korelasi peringkat paruh1 vs paruh2 {rho:+.2f} · menang di paruh 1 ({nw}/{n_}) lalu menang lagi di paruh 2 {p * 100:.0f}% (rata-rata semua saham {base * 100:.0f}%)")
    B["halves"] = {"bh": {"rho": r4(rho, 3), "p_repeat": r4(p, 3), "base": r4(base, 3), "n": n_}}
    if "mom_h" in R:
        dm = [(q[0] - m[0], q[1] - m[1]) if isinstance(m, tuple) else (np.nan, np.nan) for q, m in zip(R.qmc_h, R.mom_h)]
        P(f"  jendela bersama: median CAGR QM {pc(med(R.qm_c))} vs momentum 1 saham {pc(med(R['mom']))} · QM > momentum {(R.qm_c > R['mom']).mean() * 100:.0f}% saham")
        rho, p, base, nw, n_ = persist(dm)
        P(f"  QM − momentum: korelasi {rho:+.2f} · menang di paruh 1 ({nw}/{n_}) lalu menang lagi {p * 100:.0f}% (rata-rata {base * 100:.0f}%)")
        B["halves"]["mom"] = {"rho": r4(rho, 3), "p_repeat": r4(p, 3), "base": r4(base, 3), "n": n_}
        g = []
        for t in GROUP1:
            if t in R.index and isinstance(R.at[t, "mom_h"], tuple):
                q_, m_ = R.at[t, "qmc_h"], R.at[t, "mom_h"]
                d1, d2 = q_[0] - m_[0], q_[1] - m_[1]
                g.append({"t": t, "d": [r4(d1), r4(d2)], "both": bool(d1 > 0 and d2 > 0), "plc": r4(R.at[t, "plc_pct"], 3) if "plc_pct" in R else None})
        P("  13 saham grup 1 (QM − momentum paruh 1 / 2, persentil placebo): " + " · ".join(
            f"{x['t']} {pc(x['d'][0], 0)}/{pc(x['d'][1], 0)}{'✓' if x['both'] else ''} p{(x['plc'] or 0) * 100:.0f}" for x in g))
        P(f"  menang di dua paruh: {sum(x['both'] for x in g)}/{len(g)}")
        B["group1"] = g


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache")
    ap.add_argument("--demo", action="store_true")
    ap.add_argument("--np", type=int, default=20, help="jumlah seed placebo model sinyal")
    ap.add_argument("--limit", type=int, default=0, help="batasi jumlah saham untuk uji per saham")
    ap.add_argument("--skip", default="", help="a / b untuk melewati bagian")
    a = ap.parse_args(argv)
    ctx = setup(a.demo, a.cache)
    P(f"DATA {ctx['F']['c'].shape[1]} saham · {ctx['idx'][0].date()}–{ctx['idx'][-1].date()} · setup {time.time() - ctx['T0']:.0f} dtk")
    if "a" not in a.skip:
        part_a(ctx, a)
    if "b" not in a.skip:
        part_b(ctx, a)
    p = ROOT / ".cache" / "eval.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(OUT, default=lambda x: None))
    P(f"SELESAI {(time.time() - ctx['T0']) / 60:.1f} menit")


if __name__ == "__main__":
    main()
