"""Label anggota indeks (IDX30, LQ45, IDX80, MSCI) + perkiraan kandidat masuk / rawan keluar indeks BEI.

Konstituen dari engine/indices.json (diperbarui manual tiap evaluasi). Kandidat = perkiraan kasar meniru kriteria
utama BEI: likuiditas 12 bulan (rata-rata nilai transaksi harian, jumlah hari bertransaksi) dan kapitalisasi pasar
free float. Saham dengan free float < 10% ditandai (berpotensi masuk daftar konsentrasi kepemilikan tinggi / HSC,
yang tidak dimasukkan BEI ke indeks). MSCI tidak dihitung kandidatnya karena MSCI membekukan penambahan saham Indonesia.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd

log = logging.getLogger("indices")
SRC = Path(__file__).with_name("indices.json")
BEI = (("IDX30", 30), ("LQ45", 45), ("IDX80", 80))


def load() -> dict:
    return json.loads(SRC.read_text())


def build(F: dict, fund: dict, tickers: list[str]) -> tuple[dict, dict]:
    """Return (per_saham, ringkasan). per_saham[t] = {"m": [indeks anggota], "c": {indeks: "in"|"out"}, "r": peringkat}."""
    cfg = load()
    mem = {k: set(v["saham"]) for k, v in cfg["idx"].items()}
    hsc = set((cfg.get("hsc") or {}).get("saham", []))
    val = (F["c"] * F["v"]).iloc[-250:]
    adv = val.mean()
    tdays = (F["v"].iloc[-250:] > 0).sum()
    hist = F["c"].notna().sum()
    last = F["c"].ffill().iloc[-1]
    rows = []
    for t in tickers:
        q = fund.get(t) or {}
        fl, sh = q.get("float"), q.get("shares")
        px = last.get(t)
        if not (fl and sh and px and np.isfinite(px)) or hist.get(t, 0) < 63:
            continue
        ffr = float(fl) / float(sh) if sh else None
        rows.append({"t": t, "adv": float(adv.get(t, np.nan)), "ffmc": float(fl) * float(px), "ffr": ffr,
                     "days": float(tdays.get(t, 0)) / max(1.0, min(250.0, float(hist.get(t, 0))))})
    D = pd.DataFrame(rows).set_index("t") if rows else pd.DataFrame(columns=["adv", "ffmc", "ffr", "days"])
    D = D[(D["adv"] > 0) & (D["days"] >= 0.75)]
    D["rv"] = D["adv"].rank(ascending=False)
    D["rm"] = D["ffmc"].rank(ascending=False)
    D["rank"] = ((D["rv"] + D["rm"]) / 2).rank(method="first")
    D["lowff"] = D["ffr"] < 0.10
    D["hsc"] = [t in hsc for t in D.index]
    per: dict = {}
    for t in tickers:
        m = [k for k in ("IDX30", "LQ45", "IDX80", "MSCI", "MSCIS") if t in mem.get(k, ())]
        if m:
            per.setdefault(t, {})["m"] = m
    cand = {}
    for k, n in BEI:
        ins, outs = [], []
        for t, r in D.iterrows():
            isin = t in mem[k]
            if k == "IDX30" and t not in mem["LQ45"]:   # IDX30 dipilih dari anggota LQ45
                continue
            # masuk: kuat di KEDUA ukuran (likuiditas & kapitalisasi free float), bukan HSC, free float memadai
            if not isin and r["rank"] <= n * 0.85 and r["rv"] <= n and r["rm"] <= n and not r["lowff"] and not r["hsc"]:
                ins.append((t, int(r["rank"])))
            # rawan keluar: masuk daftar HSC, atau lemah di KEDUA ukuran (satu ukuran saja bisa karena data free float Yahoo meleset)
            elif isin and (r["hsc"] or (r["rv"] > n * 1.3 and r["rm"] > n * 1.3)):
                outs.append((t, int(r["rank"]), "masuk daftar HSC" if r["hsc"] else "likuiditas & kapitalisasi free float sama-sama turun"))
        for t, rk in ins:
            per.setdefault(t, {}).setdefault("c", {})[k] = "in"
        for t, rk, why in outs:
            per.setdefault(t, {}).setdefault("c", {})[k] = "out"
        cand[k] = {"in": sorted(ins, key=lambda x: x[1])[:12], "out": sorted(outs, key=lambda x: -x[1])[:12]}
    for t, r in D.iterrows():
        per.setdefault(t, {})["r"] = int(r["rank"])
        if r["lowff"]:
            per[t]["ff"] = round(float(r["ffr"]) * 100, 1)
        if r["hsc"]:
            per[t]["hsc"] = 1
    summ = {"idx": {k: {kk: v.get(kk) for kk in ("nama", "n", "berlaku", "sampai", "catatan", "sebagian")} | {"jumlah": len(v["saham"])}
                    for k, v in cfg["idx"].items()},
            "jadwal": cfg.get("jadwal", {}), "cand": cand, "ranked": int(len(D)), "hsc": len(hsc), "hsc_note": (cfg.get("hsc") or {}).get("catatan")}
    log.info("Indeks: anggota %s | kandidat masuk %s | rawan keluar %s | %d saham diperingkat",
             {k: len(v["saham"]) for k, v in cfg["idx"].items()}, {k: [x[0] for x in v["in"]] for k, v in cand.items()},
             {k: [x[0] for x in v["out"]] for k, v in cand.items()}, len(D))
    return per, summ
