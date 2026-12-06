"""Rating Kualitas Dumbpamine (AAA–CCC) untuk saham BEI — rating internal kualitas fundamental, BUKAN peringkat kredit.

Skor 0–100 dari 6 pilar, tiap ukuran diberi nilai dengan ambang absolut (interpolasi linear) supaya rating tidak bergeser
hanya karena saham lain berubah:
  Kesehatan neraca 25%   utang/ekuitas, utang bersih/EBITDA, current ratio, ekuitas/aset
  Profitabilitas   25%   ROE, ROA, margin operasi, margin laba bersih
  Pertumbuhan      15%   CAGR pendapatan, CAGR laba bersih (dibatasi ±30%/th), konsistensi pertumbuhan pendapatan
  Kualitas laba    15%   arus kas operasi ÷ laba, tahun FCF positif, akrual (Sloan 1996)
  Stabilitas       10%   tahun laba positif, gejolak pertumbuhan pendapatan, gejolak margin laba
  Skala & likuiditas 10% kapitalisasi pasar, nilai transaksi harian
Keuangan (bank, asuransi, multifinance, sekuritas): tanpa pilar kualitas laba & rasio utang; neraca = ekuitas/aset,
bobot profitabilitas 35%. Data NPL & CAR tidak tersedia di Yahoo.
Rem mutlak: ekuitas negatif → CCC · rugi 2 tahun beruntun → maks B · rugi tahun terakhir → maks BB ·
utang/ekuitas > 3 → maks BB · FCF negatif 3 tahun beruntun → maks BBB · data < 3 tahun → maks A.
"""
from __future__ import annotations

import math

import numpy as np

SCALE = [("AAA", 85), ("AA", 75), ("A", 65), ("BBB", 55), ("BB", 45), ("B", 35), ("CCC", -1)]
ORDER = [s for s, _ in SCALE]
W = {"neraca": 25, "profit": 25, "growth": 15, "quality": 15, "stab": 10, "scale": 10}
W_FIN = {"neraca": 20, "profit": 35, "growth": 15, "quality": 0, "stab": 15, "scale": 15}
FIN_SECTORS = {"Financials", "Keuangan"}


def interp(x, pts):
    """pts: [(nilai, skor), ...] urut menurut nilai; di luar rentang = skor ujung."""
    if x is None or not math.isfinite(x):
        return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    if xs[0] > xs[-1]:
        xs, ys = xs[::-1], ys[::-1]
    return float(np.interp(x, xs, ys))


def _arr(b, k):
    v = b.get(k) or []
    return [None if x is None or not math.isfinite(float(x)) else float(x) for x in v]


def _last(a):
    for x in reversed(a):
        if x is not None:
            return x
    return None


def _cagr(a, cap=0.30):
    v = [x for x in a if x is not None]
    if len(v) < 3:
        return None
    first, last, n = v[0], v[-1], len(v) - 1
    if first <= 0 or last <= 0:
        return None
    return max(-cap, min(cap, (last / first) ** (1 / n) - 1))


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def grade(score):
    for g, lo in SCALE:
        if score >= lo:
            return g
    return "CCC"


def cap_to(g, maxg):
    return g if ORDER.index(g) >= ORDER.index(maxg) else maxg


def rate_one(q: dict, sector: str | None, adv: float | None) -> dict | None:
    b = (q.get("fs") or {}).get("a") or {}
    rev, ni, op, eq, ta, tl = (_arr(b, k) for k in ("rev", "ni", "op", "eq", "ta", "tl"))
    debt, cash, ca, cl, ocf, fcf, ebitda = (_arr(b, k) for k in ("debt", "cash", "ca", "cl", "ocf", "fcf", "ebitda"))
    ny = sum(1 for x in ni if x is not None)
    if ny < 2 and q.get("roe") is None:
        return None
    fin = (sector or "") in FIN_SECTORS
    m, notes = {}, []
    eq_l, ta_l, ni_l = _last(eq), _last(ta), _last(ni)
    # ---------------- ukuran
    m["der"] = (_last(debt) / eq_l) if (_last(debt) is not None and eq_l and eq_l > 0) else (q.get("der") if q.get("der") is not None else None)
    eb = _last(ebitda) or q.get("ebitda")
    nd = ((_last(debt) or 0) - (_last(cash) or 0)) if _last(debt) is not None else None
    m["nd_ebitda"] = None if nd is None or eb is None else (nd / eb if eb > 0 else (99.0 if nd > 0 else -1.0))
    m["cr"] = (_last(ca) / _last(cl)) if (_last(ca) is not None and _last(cl)) else q.get("cr")
    m["eq_ta"] = (eq_l / ta_l) if (eq_l is not None and ta_l) else None
    eq_avg = _mean([x for x in eq[-2:] if x is not None and x > 0]) if eq else None
    m["roe"] = (ni_l / eq_avg) if (ni_l is not None and eq_avg) else q.get("roe")
    m["roa"] = (ni_l / ta_l) if (ni_l is not None and ta_l) else q.get("roa")
    rv_l = _last(rev)
    m["opm"] = (_last(op) / rv_l) if (_last(op) is not None and rv_l and rv_l > 0) else q.get("opm")
    m["npm"] = (ni_l / rv_l) if (ni_l is not None and rv_l and rv_l > 0) else q.get("npm")
    m["rev_cagr"] = _cagr(rev)
    m["ni_cagr"] = _cagr(ni)
    nin = [x for x in ni if x is not None]
    turn = len(nin) >= 3 and nin[0] <= 0 < nin[-1]
    rg = [(b2 / a2 - 1) for a2, b2 in zip(rev[:-1], rev[1:]) if a2 and b2 is not None and a2 > 0]
    m["rev_up"] = (sum(1 for g in rg if g > 0) / len(rg)) if rg else None
    pairs = [(o, n) for o, n in zip(ocf, ni) if o is not None and n is not None]
    sn, so = sum(n for _, n in pairs), sum(o for o, _ in pairs)
    m["cash_conv"] = (so / sn) if pairs and sn > 0 else None
    fcv = [x for x in fcf if x is not None]
    m["fcf_pos"] = (sum(1 for x in fcv if x > 0) / len(fcv)) if fcv else None
    m["accrual"] = ((ni_l - _last(ocf)) / ta_l) if (ni_l is not None and _last(ocf) is not None and ta_l) else None
    m["ni_pos"] = (sum(1 for x in nin if x > 0) / len(nin)) if nin else None
    m["rev_vol"] = float(np.std(rg)) if len(rg) >= 2 else None
    npms = [n / r for n, r in zip(ni, rev) if n is not None and r and r > 0]
    m["npm_vol"] = float(np.std(npms)) if len(npms) >= 3 else None
    m["mcap"] = q.get("mcap")
    m["adv"] = adv
    m["years"] = ny
    # ---------------- nilai per ukuran
    S = {}
    S["der"] = None if fin else (0.0 if eq_l is not None and eq_l <= 0 else interp(m["der"], [(0.3, 100), (0.5, 85), (1.0, 65), (1.5, 45), (2.0, 30), (3.0, 0)]))
    S["nd_ebitda"] = None if fin else interp(m["nd_ebitda"], [(0, 100), (1, 85), (2, 65), (3, 45), (4, 25), (5, 0)])
    S["cr"] = None if fin else interp(m["cr"], [(0.6, 0), (0.8, 20), (1.0, 40), (1.2, 60), (1.5, 80), (2.0, 100)])
    S["eq_ta"] = interp(m["eq_ta"], [(0.05, 0), (0.08, 40), (0.10, 60), (0.12, 80), (0.15, 100)] if fin else [(0.0, 0), (0.1, 20), (0.25, 50), (0.4, 75), (0.6, 100)])
    S["roe"] = interp(m["roe"], [(-0.10, 0), (0.0, 15), (0.05, 35), (0.10, 55), (0.15, 75), (0.20, 90), (0.25, 100)])
    S["roa"] = interp(m["roa"], [(0.0, 10), (0.005, 30), (0.01, 50), (0.015, 70), (0.02, 85), (0.025, 100)] if fin else [(-0.05, 0), (0.0, 15), (0.02, 40), (0.05, 65), (0.08, 85), (0.12, 100)])
    S["opm"] = None if fin else interp(m["opm"], [(-0.10, 0), (0.0, 20), (0.06, 45), (0.12, 65), (0.20, 85), (0.30, 100)])
    S["npm"] = interp(m["npm"], [(-0.10, 0), (0.0, 20), (0.04, 45), (0.08, 65), (0.12, 80), (0.20, 100)])
    gsc = [(-0.15, 0), (-0.05, 20), (0.0, 40), (0.06, 65), (0.12, 85), (0.20, 100)]
    S["rev_cagr"] = interp(m["rev_cagr"], gsc)
    S["ni_cagr"] = interp(m["ni_cagr"], gsc) if m["ni_cagr"] is not None else (50.0 if turn else (0.0 if ni_l is not None and ni_l <= 0 else None))
    S["rev_up"] = None if m["rev_up"] is None else m["rev_up"] * 100
    if not fin:
        S["cash_conv"] = interp(m["cash_conv"], [(0.2, 0), (0.5, 35), (0.8, 65), (1.0, 85), (1.2, 100)]) if m["cash_conv"] is not None else \
            (None if not pairs else (40.0 if so > 0 else 0.0))
        S["fcf_pos"] = None if m["fcf_pos"] is None else m["fcf_pos"] * 100
        S["accrual"] = interp(m["accrual"], [(-0.05, 100), (0.0, 75), (0.05, 45), (0.10, 15), (0.15, 0)])
    S["ni_pos"] = None if m["ni_pos"] is None else m["ni_pos"] * 100
    S["rev_vol"] = interp(m["rev_vol"], [(0.05, 100), (0.10, 75), (0.20, 45), (0.35, 15), (0.50, 0)])
    S["npm_vol"] = interp(m["npm_vol"], [(0.02, 100), (0.05, 70), (0.10, 35), (0.20, 0)])
    lg = lambda v: None if not v or v <= 0 else math.log10(v)  # noqa: E731
    S["mcap"] = interp(lg(m["mcap"]), [(math.log10(5e10), 0), (math.log10(2.5e11), 25), (12, 45), (math.log10(5e12), 65), (math.log10(2e13), 85), (14, 100)])
    S["adv"] = interp(lg(adv), [(math.log10(5e7), 0), (math.log10(2e8), 20), (9, 40), (math.log10(5e9), 60), (math.log10(2e10), 80), (11, 100)])
    P = {"neraca": _mean([S.get(k) for k in ("der", "nd_ebitda", "cr", "eq_ta")]),
         "profit": _mean([S.get(k) for k in ("roe", "roa", "opm", "npm")]),
         "growth": _mean([S.get(k) for k in ("rev_cagr", "ni_cagr", "rev_up")]),
         "quality": None if fin else _mean([S.get(k) for k in ("cash_conv", "fcf_pos", "accrual")]),
         "stab": _mean([S.get(k) for k in ("ni_pos", "rev_vol", "npm_vol")]),
         "scale": _mean([S.get(k) for k in ("mcap", "adv")])}
    w = W_FIN if fin else W
    have = {k: v for k, v in P.items() if v is not None and w[k] > 0}
    if len(have) < 4:
        return None
    score = sum(v * w[k] for k, v in have.items()) / sum(w[k] for k in have)
    g0 = grade(score)
    g, why = g0, []
    if eq_l is not None and eq_l <= 0:
        g, why = "CCC", why + ["ekuitas negatif"]
    if len(nin) >= 2 and nin[-1] <= 0 and nin[-2] <= 0:
        g2 = cap_to(g, "B")
        why += ["rugi 2 tahun beruntun → maks B"] if g2 != g else []
        g = g2
    elif ni_l is not None and ni_l <= 0:
        g2 = cap_to(g, "BB")
        why += ["rugi tahun terakhir → maks BB"] if g2 != g else []
        g = g2
    if not fin and m["der"] is not None and m["der"] > 3:
        g2 = cap_to(g, "BB")
        why += ["utang/ekuitas > 3x → maks BB"] if g2 != g else []
        g = g2
    if not fin and len(fcv) >= 3 and all(x <= 0 for x in fcv[-3:]):
        g2 = cap_to(g, "BBB")
        why += ["FCF negatif 3 tahun beruntun → maks BBB"] if g2 != g else []
        g = g2
    if ny < 3:
        g2 = cap_to(g, "A")
        why += ["laporan < 3 tahun → maks A"] if g2 != g else []
        g = g2
    if fin:
        notes.append("Keuangan: tanpa NPL & CAR (tidak tersedia), neraca diukur dengan ekuitas/aset")
    if q.get("cur") and q.get("cur") != "IDR":
        notes.append(f"laporan dalam {q.get('cur')}")
    r = lambda x, d=4: None if x is None or not math.isfinite(x) else round(float(x), d)  # noqa: E731
    return {"r": g, "r0": g0, "s": round(score, 1), "p": {k: r(v, 1) for k, v in P.items()}, "w": w, "fin": fin, "cap": why, "notes": notes,
            "m": {k: r(v) for k, v in m.items()}, "sc": {k: r(v, 0) for k, v in S.items()}, "y": (b.get("p") or [None])[-1]}


def rate(fund: dict, universe: dict, adv: dict | None = None) -> dict:
    out = {}
    for t, q in fund.items():
        try:
            x = rate_one(q, (universe.get(t) or {}).get("sector"), (adv or {}).get(t))
            if x:
                out[t] = x
        except Exception:  # noqa: BLE001 — satu saham bermasalah tidak menggagalkan yang lain
            continue
    return out


def summary(R: dict, vol: dict | None = None, mdd: dict | None = None) -> dict:
    """Sebaran rating + rata-rata volatilitas & drawdown 12 bulan per rating (cek kewajaran, deskriptif — bukan uji prediksi)."""
    dist = {g: 0 for g in ORDER}
    for x in R.values():
        dist[x["r"]] += 1
    risk = {}
    for g in ORDER:
        ts = [t for t, x in R.items() if x["r"] == g]
        v = [vol[t] for t in ts if vol and vol.get(t) is not None and math.isfinite(vol[t])]
        d = [mdd[t] for t in ts if mdd and mdd.get(t) is not None and math.isfinite(mdd[t])]
        risk[g] = {"n": len(ts), "vol": round(float(np.median(v)), 4) if v else None, "mdd": round(float(np.median(d)), 4) if d else None}
    return {"n": len(R), "dist": dist, "risk": risk}
