"""F4 MAKRO — suku bunga, inflasi, rupiah & tekanan politik Indonesia.

Sumber (semua publik, tanpa API key):
  BIS        suku bunga kebijakan BI & Fed (WS_CBPOL, harian & bulanan), inflasi IHK Indonesia yoy (WS_LONG_CPI 771)
  OECD       Economic Outlook terbaru: proyeksi suku bunga BI per kuartal, inflasi & PDB tahunan
  Yahoo      USD/IDR, yield AS 10 th, futures Fed funds (ZQ), EIDO & EEM, minyak, emas
  narasi     histori nada berita per topik (engine/narasi) untuk komponen politik

Arah BI Rate 3 bulan: aturan sederhana 5 pendorong (inflasi vs sasaran, rupiah, arah Fed, selisih BI−Fed, arah BI 3 bulan
terakhir), diuji mundur bulanan sejak 2008 dengan data yang tersedia saat itu (inflasi tertunda 1 bulan).
Hasil di-cache sekali per hari di .cache/makro.json.
"""
from __future__ import annotations

import html as _html
import io
import json
import re
import logging
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import requests

log = logging.getLogger("makro")
WIB = timezone(timedelta(hours=7))
UA = {"User-Agent": "Mozilla/5.0 (compatible; DumbpamineTerminal/1.0)"}
TARGET = (1.5, 3.5)            # sasaran inflasi BI 2,5% ± 1%
MONTHS = "FGHJKMNQUVXZ"


def _f(x, d=3):
    try:
        x = float(x)
        return None if not math.isfinite(x) else round(x, d)
    except Exception:  # noqa: BLE001
        return None


ADB_URL = "https://asianbondsonline.adb.org/economy/?economy=ID"
SBN_TRACK = Path(__file__).resolve().parents[1] / "track" / "sbn.json"


def sbn_yields() -> dict:
    """Yield SBN (obligasi pemerintah rupiah) 2/5/10 tahun dari tabel AsianBondsOnline (ADB), halaman publik."""
    r = requests.get(ADB_URL, headers=UA, timeout=40)
    r.raise_for_status()
    txt = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", r.text)))
    i0 = txt.find("Govt. Bond Yields")
    seg = txt[i0:i0 + 1500] if i0 >= 0 else txt
    out = {}
    for ten in ("2", "5", "10"):
        m = re.search(rf"\b{ten} Year\s+(\d{{1,2}}\.\d{{1,4}})", seg)
        if m:
            out["y" + ten] = float(m.group(1))
    d = re.search(r"Close of ([A-Z][a-z]+ \d{1,2}, \d{4})", txt)
    out["asof"] = datetime.strptime(d.group(1), "%B %d, %Y").date().isoformat() if d else None
    if not (2 < (out.get("y10") or 0) < 25):
        raise ValueError("yield 10 tahun tidak terbaca dari halaman ADB")
    return out


def sbn_track(y: dict | None, today: str) -> dict:
    """Simpan riwayat harian yield SBN di track/sbn.json (di-commit workflow) lalu kembalikan blok untuk makro.json."""
    try:
        tr = json.loads(SBN_TRACK.read_text())
    except Exception:  # noqa: BLE001
        tr = {"h": []}
    if y:
        d = y.get("asof") or today
        tr["h"] = [r for r in tr["h"] if r[0] != d] + [[d, y.get("y2"), y.get("y5"), y.get("y10")]]
        tr["h"] = sorted(tr["h"])[-1500:]
        SBN_TRACK.parent.mkdir(parents=True, exist_ok=True)
        SBN_TRACK.write_text(json.dumps(tr, separators=(",", ":")))
    if not tr["h"]:
        return {}
    last = tr["h"][-1]
    return {"now": last[3], "y2": last[1], "y5": last[2], "asof": last[0], "hist": [[r[0], r[3]] for r in tr["h"]][-500:],
            "stale": not bool(y), "src": "AsianBondsOnline (ADB), yield SBN rupiah 10 tahun"}


def _csv(url, timeout=40) -> pd.DataFrame:
    r = requests.get(url, headers=UA, timeout=timeout)
    r.raise_for_status()
    return pd.read_csv(io.StringIO(r.text))


def bis(flow, key, start) -> pd.DataFrame:
    df = _csv(f"https://stats.bis.org/api/v1/data/{flow}/{key}?format=csv&startPeriod={start}")
    return df[["REF_AREA", "TIME_PERIOD", "OBS_VALUE"]].dropna()


def oecd_eo() -> dict:
    out = {}
    q = _csv("https://sdmx.oecd.org/public/rest/data/OECD.ECO.MAD,DSD_EO@DF_EO,/IDN.IRCB.Q?startPeriod=2025&format=csvfilewithlabels")
    out["ircb"] = [[r.TIME_PERIOD, _f(r.OBS_VALUE, 2)] for r in q.sort_values("TIME_PERIOD").itertuples()]
    out["edition"] = str(q["STRUCTURE_NAME"].iloc[0]) if len(q) else None
    a = _csv("https://sdmx.oecd.org/public/rest/data/OECD.ECO.MAD,DSD_EO@DF_EO,/IDN.CPI_YTYPCT+GDPV_ANNPCT.A?startPeriod=2024&format=csvfilewithlabels")
    for m, k in (("CPI_YTYPCT", "cpi"), ("GDPV_ANNPCT", "gdp")):
        x = a[a["MEASURE"] == m].sort_values("TIME_PERIOD")
        out[k] = [[int(r.TIME_PERIOD), _f(r.OBS_VALUE, 2)] for r in x.itertuples()]
    return out


def yahoo(syms, start) -> pd.DataFrame:
    import yfinance as yf
    df = yf.download(syms, start=start, interval="1d", auto_adjust=False, progress=False, threads=True)["Close"]
    if isinstance(df, pd.Series):
        df = df.to_frame(syms[0])
    df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
    return df


def zq_symbols(now, n=13):
    out = []
    y, m = now.year, now.month
    for _ in range(n):
        out.append((f"{y}-{m:02d}", f"ZQ{MONTHS[m - 1]}{str(y)[2:]}.CBT"))
        m += 1
        if m > 12:
            m, y = 1, y + 1
    return out


# ------------------------------------------------------------------ arah BI Rate
def drivers(infl, infl_chg, fx3, fed_chg, spread, bi_chg):
    """-> list (kunci, nilai, skor −1/0/+1, penjelasan). Skor negatif = mendorong turun, positif = mendorong naik."""
    D = []
    s = -1 if infl < TARGET[0] else 1 if infl > TARGET[1] else 0
    D.append(("Inflasi vs sasaran 1,5–3,5%", infl, s, "di bawah sasaran: ada ruang turun" if s < 0 else "di atas sasaran: tekanan naik" if s > 0 else "di dalam sasaran"))
    s = 1 if fx3 > 3 else -1 if fx3 < -1 else 0
    D.append(("Rupiah 3 bulan (USD/IDR)", fx3, s, "rupiah melemah tajam: BI cenderung menahan / menaikkan" if s > 0 else "rupiah menguat: ruang longgar" if s < 0 else "rupiah relatif stabil"))
    s = -1 if fed_chg <= -0.2 else 1 if fed_chg >= 0.2 else 0
    D.append(("Arah Fed (realisasi/pasar)", fed_chg, s, "Fed turun: ruang BI ikut turun" if s < 0 else "Fed naik: tekanan BI naik" if s > 0 else "Fed datar"))
    s = 1 if spread < 1.5 else -1 if spread > 3.5 else 0
    D.append(("Selisih BI − Fed", spread, s, "selisih tipis: sulit turun lagi" if s > 0 else "selisih lebar: ada ruang turun" if s < 0 else "selisih wajar"))
    s = -1 if bi_chg < 0 else 1 if bi_chg > 0 else 0
    D.append(("Arah BI 3 bulan terakhir", bi_chg, s, "siklus penurunan berjalan" if s < 0 else "siklus kenaikan berjalan" if s > 0 else "BI menahan"))
    if infl_chg is not None and abs(infl_chg) >= 0.75:
        D[0] = (D[0][0], infl, D[0][2], D[0][3] + (" · inflasi naik cepat" if infl_chg > 0 else " · inflasi turun cepat"))
    return D


def label(score):
    return "TURUN" if score <= -2 else "NAIK" if score >= 2 else "TETAP"


def outlook(bi_m: pd.Series, fed_m: pd.Series, cpi_m: pd.Series, fx_m: pd.Series, fed_mkt_chg=None, cur: dict | None = None) -> dict:
    df = pd.concat({"bi": bi_m, "fed": fed_m, "cpi": cpi_m.shift(1), "fx": fx_m}, axis=1).dropna(subset=["bi", "fed", "fx"])
    df["cpi"] = df["cpi"].ffill()
    rows = []
    for i in range(3, len(df)):
        r = df.iloc[i]
        if not np.isfinite(r.cpi):
            continue
        D = drivers(r.cpi, r.cpi - df["cpi"].iloc[i - 3], (r.fx / df["fx"].iloc[i - 3] - 1) * 100, r.fed - df["fed"].iloc[i - 3], r.bi - r.fed, r.bi - df["bi"].iloc[i - 3])
        sc = sum(x[2] for x in D)
        fut = df["bi"].iloc[i + 3] - r.bi if i + 3 < len(df) else None
        act = None if fut is None else "TURUN" if fut <= -0.125 else "NAIK" if fut >= 0.125 else "TETAP"
        rows.append((df.index[i], sc, label(sc), act, D))
    H = [x for x in rows if x[3] is not None and x[0] >= pd.Timestamp("2008-01-01")]
    acc = float(np.mean([x[2] == x[3] for x in H])) if H else None
    base = float(np.mean([x[3] == "TETAP" for x in H])) if H else None
    conf = {}
    for p in ("TURUN", "TETAP", "NAIK"):
        sub = [x for x in H if x[2] == p]
        conf[p] = {"n": len(sub), "hit": _f(np.mean([x[3] == p for x in sub]), 3) if sub else None,
                   "dist": {a: sum(1 for x in sub if x[3] == a) for a in ("TURUN", "TETAP", "NAIK")}}
    # sekarang: pakai ekspektasi pasar untuk Fed bila ada
    last = df.iloc[-1]
    c = dict(cpi=last.cpi, cpi3=df["cpi"].iloc[-4], fx=last.fx, fx3=df["fx"].iloc[-4], fed=last.fed, fed3=df["fed"].iloc[-4], bi=last.bi, bi3=df["bi"].iloc[-4], asof=str(df.index[-1].date()))
    c.update({k: v for k, v in (cur or {}).items() if v is not None})          # nilai harian terbaru bila ada
    fed_chg = fed_mkt_chg if fed_mkt_chg is not None else c["fed"] - c["fed3"]
    D = drivers(c["cpi"], c["cpi"] - c["cpi3"], (c["fx"] / c["fx3"] - 1) * 100, fed_chg, c["bi"] - c["fed"], c["bi"] - c["bi3"])
    sc = sum(x[2] for x in D)
    return {"score": sc, "label": label(sc), "asof": c["asof"], "fed_src": "pasar (futures)" if fed_mkt_chg is not None else "realisasi 3 bulan",
            "drivers": [{"k": k, "v": _f(v, 2), "s": s, "txt": t} for k, v, s, t in D],
            "bt": {"n": len(H), "acc": _f(acc, 3), "base": _f(base, 3), "start": str(H[0][0].date()) if H else None, "conf": conf},
            "hist": [[str(x[0].date())[:7], x[1], x[3]] for x in rows[-120:]]}


# ------------------------------------------------------------------ tekanan politik
def _pct(s: pd.Series, win=756, minp=120):
    return s.rolling(win, min_periods=minp).rank(pct=True)


def pressure(px: pd.DataFrame, ihsg: pd.Series, nar_days: list[dict]) -> dict:
    idx = px.index
    comp = {}
    fx = px["IDR=X"].ffill()
    comp["fx"] = ("Rupiah melemah (1 bulan)", _pct(fx / fx.shift(21) - 1))
    rel = (px["EIDO"] / px["EIDO"].shift(21)) / (px["EEM"] / px["EEM"].shift(21))
    comp["eido"] = ("Saham Indonesia tertinggal dari pasar berkembang (EIDO vs EEM)", _pct(-(rel - 1)))
    ih = ihsg.reindex(idx).ffill()
    comp["vol"] = ("Volatilitas IHSG 20 hari", _pct(np.log(ih).diff().rolling(20).std()))
    if nar_days:
        def pol(x):
            p_ = (x.get("t") or {}).get("politik") or [0, 0.0, 0]
            return {"d": pd.Timestamp(x["d"]), "n": p_[0], "s": p_[1], "u": p_[2] if len(p_) > 2 else 0}
        nd = pd.DataFrame([pol(x) for x in nar_days]).set_index("d").sort_index()
        nd = nd.reindex(pd.date_range(nd.index[0], max(nd.index[-1], idx[-1]))).fillna(0)
        n30, s30, u30 = nd["n"].rolling(30, min_periods=7).sum(), (nd["n"] * nd["s"]).rolling(30, min_periods=7).sum(), nd["u"].rolling(30, min_periods=7).sum()
        tone = (s30 / n30.replace(0, np.nan))
        unc = u30 / n30.replace(0, np.nan)
        comp["tone"] = ("Nada berita politik memburuk (30 hari)", (-tone).rolling(365, min_periods=60).rank(pct=True).reindex(idx, method="ffill"))
        comp["unc"] = ("Berita politik bernada ketidakpastian / gejolak (30 hari)", unc.rolling(365, min_periods=60).rank(pct=True).reindex(idx, method="ffill"))
    P = pd.concat({k: v[1] for k, v in comp.items()}, axis=1)
    idxv = (P.mean(axis=1, skipna=True) * 100).where(P.notna().sum(axis=1) >= 2)
    s = idxv.dropna()
    if s.empty:
        return {}
    now = float(s.iloc[-1])
    lab = "TINGGI" if now >= 70 else "RENDAH" if now <= 30 else "SEDANG"
    tail = s.iloc[-756:]
    wk = tail.resample("W-FRI").last().dropna()
    news_start = next((str(x.date()) for x in P.index if "tone" in P and np.isfinite(P.at[x, "tone"])), None)
    return {"now": _f(now, 1), "label": lab, "chg20": _f(now - float(s.iloc[-21]), 1) if len(s) > 21 else None,
            "comp": [{"k": k, "lab": comp[k][0], "pct": _f(P[k].dropna().iloc[-1] * 100, 0) if P[k].notna().any() else None} for k in comp],
            "hist": [[str(d.date()), _f(v, 1)] for d, v in wk.items()], "news_start": news_start,
            "pctl": _f((s.iloc[-1260:] < now).mean() * 100, 0)}


# ------------------------------------------------------------------ utama
def build(cache_dir=None, now=None, demo=False, ihsg: pd.Series | None = None, narasi: dict | None = None) -> dict:
    now = now or datetime.now(WIB)
    cp = Path(cache_dir) / "makro.json" if cache_dir else None
    today = now.date().isoformat()
    if cp and cp.exists():
        try:
            c = json.loads(cp.read_text())
            nn = len((narasi or {}).get("days") or [])
            if c.get("v") == 3 and c.get("day") == today and c.get("ok") and abs((c.get("nar_n") or 0) - nn) <= 5:
                return c
        except Exception:  # noqa: BLE001
            pass
    if demo:
        return demo_payload(now)
    out = {"v": 3, "day": today, "asof": now.isoformat(timespec="minutes"), "src": {}, "warn": [], "nar_n": len((narasi or {}).get("days") or [])}
    bi_m = fed_m = cpi_m = None
    cur: dict = {}
    try:
        R = bis("WS_CBPOL", "M.ID+US", "2005-01")
        R["t"] = pd.PeriodIndex(R["TIME_PERIOD"], freq="M").to_timestamp("M")
        bi_m = R[R.REF_AREA == "ID"].set_index("t")["OBS_VALUE"].astype(float)
        fed_m = R[R.REF_AREA == "US"].set_index("t")["OBS_VALUE"].astype(float)
        Dd = bis("WS_CBPOL", "D.ID+US", (now - timedelta(days=800)).date().isoformat())
        Dd["t"] = pd.to_datetime(Dd["TIME_PERIOD"])
        rates = {}
        for area, k in (("ID", "bi"), ("US", "fed")):
            s = Dd[Dd.REF_AREA == area].set_index("t")["OBS_VALUE"].astype(float).sort_index()
            ch = s[s.diff() != 0]
            last_chg = ch.index[-1] if len(ch) > 1 else s.index[0]
            prev = float(s[s.index < last_chg].iloc[-1]) if (s.index < last_chg).any() else None
            rates[k] = {"now": _f(s.iloc[-1], 2), "asof": str(s.index[-1].date()), "since": str(last_chg.date()), "prev": _f(prev, 2),
                        "hist": [[str(d.date())[:7], _f(v, 2)] for d, v in (bi_m if k == "bi" else fed_m).iloc[-180:].items()]}
        rates["spread"] = _f(rates["bi"]["now"] - rates["fed"]["now"], 2)
        dly = {a: Dd[Dd.REF_AREA == a].set_index("t")["OBS_VALUE"].astype(float).sort_index() for a in ("ID", "US")}
        ago = lambda s_, d: float(s_[s_.index <= s_.index[-1] - timedelta(days=d)].iloc[-1]) if (s_.index <= s_.index[-1] - timedelta(days=d)).any() else None  # noqa: E731
        cur = {"bi": float(dly["ID"].iloc[-1]), "bi3": ago(dly["ID"], 91), "fed": float(dly["US"].iloc[-1]), "fed3": ago(dly["US"], 91), "asof": str(dly["ID"].index[-1].date())}
        out["rates"] = rates
        out["src"]["rates"] = "BIS Central bank policy rates (WS_CBPOL)"
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"suku bunga BIS gagal: {e}")
    try:
        C = bis("WS_LONG_CPI", "M.ID.771", "2004-01")
        cpi_m = pd.Series(C["OBS_VALUE"].astype(float).values, index=pd.PeriodIndex(C["TIME_PERIOD"], freq="M").to_timestamp("M"))
        out["infl"] = {"now": _f(cpi_m.iloc[-1], 2), "ym": str(cpi_m.index[-1].date())[:7], "prev": _f(cpi_m.iloc[-2], 2), "target": list(TARGET),
                       "hist": [[str(d.date())[:7], _f(v, 2)] for d, v in cpi_m.iloc[-120:].items()]}
        out["src"]["infl"] = "BIS Consumer prices (WS_LONG_CPI), inflasi tahunan"
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"inflasi BIS gagal: {e}")
    try:
        out["oecd"] = oecd_eo()
        out["src"]["oecd"] = "OECD " + (out["oecd"].get("edition") or "Economic Outlook")
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"OECD gagal: {e}")
    px = None
    try:
        zq = zq_symbols(now)
        px = yahoo(["IDR=X", "^TNX", "EIDO", "EEM", "CL=F", "GC=F", "^JKSE"] + [s for _, s in zq], "2008-01-01")
        mk = []
        for ym, s in zq:
            if s in px and px[s].notna().any():
                mk.append([ym, _f(100 - float(px[s].dropna().iloc[-1]), 3)])
        out["fed_path"] = mk
        mkt = {}
        for s, k in (("IDR=X", "usdidr"), ("^TNX", "us10y"), ("CL=F", "oil"), ("GC=F", "gold")):
            c = px[s].dropna()
            if len(c) > 260:
                mkt[k] = {"now": _f(c.iloc[-1], 3), "chg1m": _f(c.iloc[-1] / c.iloc[-22] - 1, 4), "chg3m": _f(c.iloc[-1] / c.iloc[-64] - 1, 4),
                          "chg1y": _f(c.iloc[-1] / c.iloc[-253] - 1, 4), "hist": [[str(d.date()), _f(v, 3)] for d, v in c.iloc[-1260:].resample("W-FRI").last().dropna().items()]}
        out["mkt"] = mkt
        out["src"]["mkt"] = "Yahoo Finance (USD/IDR, US 10Y, Brent/WTI, emas, futures Fed funds ZQ)"
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"Yahoo gagal: {e}")
    try:
        if bi_m is not None and cpi_m is not None and px is not None:
            fx_m = px["IDR=X"].dropna().resample("ME").mean()
            fed_mkt = None
            if out.get("fed_path") and out.get("rates"):
                far = [v for ym, v in out["fed_path"] if v is not None]
                if len(far) >= 7:
                    fed_mkt = far[6] - out["rates"]["fed"]["now"]       # ekspektasi pasar ±6 bulan ke depan
            fxd = px["IDR=X"].dropna()
            cur.update({"fx": float(fxd.iloc[-1]), "fx3": float(fxd.iloc[-64]), "cpi": float(cpi_m.iloc[-1]), "cpi3": float(cpi_m.iloc[-4])})
            out["outlook"] = outlook(bi_m, fed_m, cpi_m, fx_m, fed_mkt, cur)
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"arah BI Rate gagal: {e}")
    try:
        if px is not None:
            ih = ihsg if ihsg is not None else px["^JKSE"]
            pr = pressure(px[["IDR=X", "EIDO", "EEM"]].ffill(), ih, (narasi or {}).get("days") or [])
            heads = [x for x in (narasi or {}).get("items", []) if "politik" in (x.get("tp") or [])]
            heads.sort(key=lambda x: (x.get("u") is not True, x.get("score", 0)))
            pr["heads"] = heads[:8]
            out["press"] = pr
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"tekanan politik gagal: {e}")
    y = None
    try:
        y = sbn_yields()
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"yield SBN gagal: {e}")
    try:
        sb = sbn_track(y, today)
        if sb:
            out["sbn"] = sb
            out["src"]["sbn"] = sb["src"]
    except Exception as e:  # noqa: BLE001
        out["warn"].append(f"riwayat yield SBN gagal: {e}")
    out["ok"] = bool(out.get("rates")) and bool(out.get("outlook")) and bool(out.get("press"))
    log.info("Makro: SBN 10 th %s (%s)", (out.get("sbn") or {}).get("now"), (out.get("sbn") or {}).get("asof"))
    log.info("Makro: BI %s, Fed %s, inflasi %s, arah BI %s, tekanan politik %s | peringatan: %s",
             (out.get("rates") or {}).get("bi", {}).get("now"), (out.get("rates") or {}).get("fed", {}).get("now"), (out.get("infl") or {}).get("now"),
             (out.get("outlook") or {}).get("label"), (out.get("press") or {}).get("now"), "; ".join(out["warn"]) or "-")
    try:
        o, pr_ = out.get("outlook") or {}, out.get("press") or {}
        log.info("Makro detail: BI sejak %s (dari %s) | pendorong %s | uji mundur %s | OECD BI %s | Fed tersirat %s | tekanan %s",
                 (out.get("rates") or {}).get("bi", {}).get("since"), (out.get("rates") or {}).get("bi", {}).get("prev"),
                 [(d["k"][:14], d["v"], d["s"]) for d in o.get("drivers", [])], json.dumps(o.get("bt")), (out.get("oecd") or {}).get("ircb"),
                 (out.get("fed_path") or [])[:13:3], [(c["k"], c["pct"]) for c in pr_.get("comp", [])])
    except Exception:  # noqa: BLE001
        pass
    if cp:
        cp.parent.mkdir(parents=True, exist_ok=True)
        cp.write_text(json.dumps(out, separators=(",", ":"), default=lambda x: None))
    return out


def demo_payload(now) -> dict:
    rnd = np.random.default_rng(4)
    months = pd.date_range(end=now.date(), periods=180, freq="ME")
    bi = np.clip(np.round((5.5 + np.cumsum(rnd.normal(0, 0.08, 180))) * 4) / 4, 3.5, 7.75)
    fed = np.clip(np.round((2 + np.cumsum(rnd.normal(0, 0.08, 180))) * 4) / 4, 0.25, 5.5)
    cpi = np.clip(3 + np.cumsum(rnd.normal(0, 0.25, 180)) * 0.3, -0.5, 7)
    wk = pd.date_range(end=now.date(), periods=260, freq="W-FRI")
    ser = lambda base, sd: [[str(d.date()), round(float(v), 2)] for d, v in zip(wk, base * np.exp(np.cumsum(rnd.normal(0, sd, 260))))]  # noqa: E731
    D = drivers(cpi[-2], cpi[-2] - cpi[-5], 2.1, -0.25, bi[-1] - fed[-1], bi[-1] - bi[-4])
    sc = sum(x[2] for x in D)
    return {"day": now.date().isoformat(), "asof": now.isoformat(timespec="minutes"), "ok": True, "warn": ["SIMULASI"], "src": {"demo": "data simulasi"},
            "sbn": {"now": round(float(bi[-1]) + 1.4, 2), "y2": round(float(bi[-1]) + 0.6, 2), "y5": round(float(bi[-1]) + 1.0, 2), "asof": str(now.date()), "stale": False,
                    "hist": [[str(d.date()), round(float(v) + 1.4, 2)] for d, v in zip(months, bi)], "src": "data simulasi"},
            "rates": {"bi": {"now": float(bi[-1]), "asof": str(now.date()), "since": str(months[-4].date()), "prev": float(bi[-5]), "hist": [[str(d.date())[:7], float(v)] for d, v in zip(months, bi)]},
                      "fed": {"now": float(fed[-1]), "asof": str(now.date()), "since": str(months[-8].date()), "prev": float(fed[-9]), "hist": [[str(d.date())[:7], float(v)] for d, v in zip(months, fed)]},
                      "spread": float(bi[-1] - fed[-1])},
            "infl": {"now": round(float(cpi[-1]), 2), "ym": str(months[-1].date())[:7], "prev": round(float(cpi[-2]), 2), "target": list(TARGET),
                     "hist": [[str(d.date())[:7], round(float(v), 2)] for d, v in zip(months[-120:], cpi[-120:])]},
            "oecd": {"edition": "Economic Outlook (simulasi)", "ircb": [["2026-Q1", 4.75], ["2026-Q2", 5.0], ["2026-Q3", 5.0], ["2026-Q4", 5.0], ["2027-Q1", 4.75], ["2027-Q2", 4.75]],
                     "cpi": [[2025, 1.9], [2026, 3.1], [2027, 2.6]], "gdp": [[2025, 5.0], [2026, 4.8], [2027, 5.0]]},
            "fed_path": [[f"{(now.year + (now.month + i - 1) // 12)}-{(now.month + i - 1) % 12 + 1:02d}", round(float(fed[-1] - 0.02 * i), 3)] for i in range(13)],
            "mkt": {"usdidr": {"now": 16850, "chg1m": 0.012, "chg3m": 0.021, "chg1y": 0.05, "hist": ser(16000, 0.008)}, "us10y": {"now": 4.3, "chg1m": -0.01, "chg3m": 0.02, "chg1y": -0.05, "hist": ser(4.2, 0.02)},
                    "oil": {"now": 70.1, "chg1m": 0.03, "chg3m": -0.05, "chg1y": -0.1, "hist": ser(75, 0.03)}, "gold": {"now": 2650, "chg1m": 0.02, "chg3m": 0.06, "chg1y": 0.25, "hist": ser(2000, 0.015)}},
            "outlook": {"score": sc, "label": label(sc), "asof": str(months[-1].date()), "fed_src": "simulasi", "drivers": [{"k": k, "v": round(float(v), 2), "s": s, "txt": t} for k, v, s, t in D],
                        "bt": {"n": 200, "acc": 0.58, "base": 0.52, "start": "2008-04-30", "conf": {"TURUN": {"n": 40, "hit": 0.55, "dist": {"TURUN": 22, "TETAP": 16, "NAIK": 2}},
                               "TETAP": {"n": 130, "hit": 0.6, "dist": {"TURUN": 25, "TETAP": 78, "NAIK": 27}}, "NAIK": {"n": 30, "hit": 0.5, "dist": {"TURUN": 3, "TETAP": 12, "NAIK": 15}}}},
                        "hist": []},
            "press": {"now": 58.0, "label": "SEDANG", "chg20": 6.0, "pctl": 64, "news_start": str((now - timedelta(days=360)).date()),
                      "comp": [{"k": "fx", "lab": "Rupiah melemah (1 bulan)", "pct": 71}, {"k": "eido", "lab": "Saham Indonesia tertinggal dari pasar berkembang (EIDO vs EEM)", "pct": 55},
                               {"k": "vol", "lab": "Volatilitas IHSG 20 hari", "pct": 48}, {"k": "tone", "lab": "Nada berita politik memburuk (30 hari)", "pct": 62},
                               {"k": "unc", "lab": "Berita politik bernada ketidakpastian / gejolak (30 hari)", "pct": 54}],
                      "hist": [[d, round(float(v), 1)] for d, v in zip([x[0] for x in ser(1, 0.01)], np.clip(50 + np.cumsum(rnd.normal(0, 3, 260)), 5, 95))],
                      "heads": [{"title": "[SIMULASI] Contoh judul berita politik", "source": "demo", "link": "", "ts": now.isoformat(timespec="minutes"), "score": -0.4, "tp": ["politik"], "u": True}]}}
