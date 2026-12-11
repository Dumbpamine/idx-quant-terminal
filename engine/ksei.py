"""Kepemilikan saham lokal vs asing per emiten dari KSEI (data "Kepemilikan Efek (Lokal-Asing)", bulanan).

Sumber: https://web.ksei.co.id/archive_download/holding_composition — satu ZIP per akhir bulan berisi jumlah efek yang
dipegang investor lokal & asing per tipe investor (IS asuransi, CP korporasi, PF dana pensiun, IB lembaga keuangan,
ID individu, MF reksa dana, SC perusahaan efek, FD yayasan, OT lainnya). Kolom dibaca dari header file, jadi urutan kolom
tidak penting. Riwayat % asing per bulan disimpan di track/ksei.json (di-commit workflow), arsip dicek maksimal sekali sehari.
"""
from __future__ import annotations

import io
import json
import logging
import re
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests

log = logging.getLogger("ksei")
WIB = timezone(timedelta(hours=7))
ARCH = "https://web.ksei.co.id/archive_download/holding_composition"
DL = "https://web.ksei.co.id/Download/BalanceposEfek{}.zip"
TRACK = Path(__file__).resolve().parents[1] / "track" / "ksei.json"
UA = {"User-Agent": "Mozilla/5.0 (compatible; DumbpamineTerminal/1.0; +https://dumbpamine.github.io/idx-quant-terminal/)"}
TYPES = ["IS", "CP", "PF", "IB", "ID", "MF", "SC", "FD", "OT"]
LAB = {"IS": "Asuransi", "CP": "Korporasi", "PF": "Dana pensiun", "IB": "Lembaga keuangan", "ID": "Individu",
       "MF": "Reksa dana", "SC": "Perusahaan efek", "FD": "Yayasan", "OT": "Lainnya"}
KEEP_MONTHS = 25
PV = 2          # versi parser: naikkan untuk memaksa semua bulan dibaca ulang


def _num(x: str) -> float:
    x = x.strip().replace(",", "")
    try:
        return float(x) if x else 0.0
    except ValueError:
        return 0.0


def parse(raw: bytes, keep: set | None = None, meta: dict | None = None) -> dict:
    """Satu file Balancepos -> {kode: {"f": % asing, "l": [% per tipe lokal], "a": [% per tipe asing]}} (persen dari total lembar).
    Semua kolom "Local XX"/"Foreign XX" di header dipakai (KSEI bisa menambah tipe investor); urutan tipe disimpan di meta["types"]."""
    txt = raw.decode("utf-8-sig", "replace")
    lines = [ln for ln in txt.splitlines() if ln.strip()]
    hi = next((i for i, ln in enumerate(lines[:20]) if re.search(r"(?i)\bcode\b", ln) and re.search(r"(?i)foreign", ln)), None)
    if hi is None:
        raise ValueError("header tidak dikenali: " + " / ".join(lines[:2])[:300])
    delim = max(["|", ";", "\t", ","], key=lines[hi].count)
    H = [h.strip() for h in lines[hi].split(delim)]
    ci = next(i for i, h in enumerate(H) if re.fullmatch(r"(?i)(sec\.?\s*)?code|kode", h))
    ti = next((i for i, h in enumerate(H) if h.lower() == "type"), None)
    cols, types = {}, []
    for i, h in enumerate(H):
        m = re.fullmatch(r"(?i)(local|foreign|lokal|asing)[\s_.-]*([a-z]{1,4})", h)
        if m and m.group(2).lower() not in ("tot", "total"):
            k = m.group(2).upper()
            cols[("l" if m.group(1).lower() in ("local", "lokal") else "f", k)] = i
            if k not in types:
                types.append(k)
    if len(cols) < 6:
        raise ValueError(f"kolom lokal/asing tidak ditemukan; header: {H[:40]}")
    si = next((i for i, h in enumerate(H) if re.fullmatch(r"(?i)sec\.?\s*num(ber)?", h)), None)
    if meta is not None:
        meta["types"], meta["hdr"] = types, H
    out = {}
    for ln in lines[hi + 1:]:
        p = ln.split(delim)
        if len(p) < len(H) - 1:
            continue
        code = p[ci].strip().upper()
        if not code or (keep is not None and code not in keep):
            continue
        if ti is not None and p[ti].strip() and "EQUITY" not in p[ti].upper() and "SAHAM" not in p[ti].upper():
            continue
        L = [_num(p[cols[("l", t)]]) if ("l", t) in cols else 0.0 for t in types]
        A = [_num(p[cols[("f", t)]]) if ("f", t) in cols else 0.0 for t in types]
        tot = sum(L) + sum(A)
        if tot <= 0:
            continue
        rec = {"f": round(100 * sum(A) / tot, 2), "l": [round(100 * x / tot, 2) for x in L], "a": [round(100 * x / tot, 2) for x in A]}
        if si is not None and _num(p[si]) > 0:
            rec["cv"] = round(tot / _num(p[si]), 3)       # porsi lembar yang tercakup kolom lokal+asing (cek kelengkapan)
        out[code] = rec
    if not out:
        raise ValueError("tidak ada baris saham terbaca; contoh baris: " + (lines[hi + 1][:200] if len(lines) > hi + 1 else "-"))
    return out


def _load() -> dict:
    try:
        return json.loads(TRACK.read_text())
    except Exception:  # noqa: BLE001
        return {"m": {}, "last": None, "checked": None}


def _payload(tr: dict) -> dict:
    ds = sorted(tr.get("m", {}))[-13:]
    last = tr.get("last") or {}
    types = last.get("types") or TYPES
    h = {}
    for t in (last.get("s") or {}):
        h[t] = [tr["m"][d].get(t) for d in ds]
    return {"asof": last.get("d"), "types": types, "lab": LAB, "s": last.get("s") or {}, "d": ds, "h": h,
            "src": "KSEI — Kepemilikan Efek (Lokal-Asing), bulanan", "err": tr.get("err")}


def update(tickers: list[str], now=None, demo: bool = False) -> dict:
    now = now or datetime.now(WIB)
    if demo:
        return demo_payload(tickers, now)
    keep = set(tickers)
    tr = _load()
    if tr.get("pv") != PV:                      # parser berubah -> baca ulang semua bulan
        tr = {"m": {}, "last": None, "checked": None, "pv": PV}
    today = now.date().isoformat()
    if tr.get("checked") != today:
        try:
            r = requests.get(ARCH, headers=UA, timeout=40)
            r.raise_for_status()
            dates = sorted(set(re.findall(r"BalanceposEfek(\d{8})\.zip", r.text)))
            want = dates[-13:]
            got = 0
            for d in want:
                iso = f"{d[:4]}-{d[4:6]}-{d[6:]}"
                if iso in tr["m"] and not (d == want[-1] and (tr.get("last") or {}).get("d") != iso):
                    continue
                z = requests.get(DL.format(d), headers=UA, timeout=90)
                z.raise_for_status()
                zf = zipfile.ZipFile(io.BytesIO(z.content))
                name = max(zf.namelist(), key=lambda n: zf.getinfo(n).file_size)
                meta: dict = {}
                rec = parse(zf.read(name), keep, meta)
                tr["m"][iso] = {t: v["f"] for t, v in rec.items()}
                if d == want[-1]:
                    tr["last"] = {"d": iso, "s": rec, "types": meta.get("types"), "hdr": meta.get("hdr")}
                    cvs = sorted(v["cv"] for v in rec.values() if "cv" in v)
                    log.info("KSEI %s: header %s | tipe %s | cakupan lembar median %s", iso, meta.get("hdr"), meta.get("types"), cvs[len(cvs) // 2] if cvs else None)
                got += 1
            tr["m"] = {k: tr["m"][k] for k in sorted(tr["m"])[-KEEP_MONTHS:]}
            tr["checked"] = today
            tr["err"] = None
            TRACK.parent.mkdir(parents=True, exist_ok=True)
            TRACK.write_text(json.dumps(tr, separators=(",", ":")))
            log.info("KSEI: %d file baru diunduh | bulan tersimpan %s | terakhir %s (%d saham)", got, len(tr["m"]),
                     (tr.get("last") or {}).get("d"), len((tr.get("last") or {}).get("s") or {}))
        except Exception as e:  # noqa: BLE001
            tr["err"] = f"{type(e).__name__}: {str(e)[:400]}"
            log.warning("KSEI gagal diperbarui (%s) — memakai data tersimpan %s", tr["err"], (tr.get("last") or {}).get("d"))
    return _payload(tr)


def demo_payload(tickers: list[str], now) -> dict:
    rnd = np.random.default_rng(11)
    import pandas as pd
    ends = [str(d.date()) for d in pd.date_range(end=now.replace(day=1).date() - timedelta(days=1), periods=13, freq="ME")]
    s, h = {}, {}
    for t in tickers:
        base = float(rnd.uniform(2, 70))
        path = np.clip(base + np.cumsum(rnd.normal(0, 1.2, len(ends))), 0.2, 95)
        f = float(path[-1])
        a = rnd.dirichlet(np.ones(9)) * f
        l_ = rnd.dirichlet(np.ones(9) * 0.8) * (100 - f)
        s[t] = {"f": round(f, 2), "l": [round(float(x), 2) for x in l_], "a": [round(float(x), 2) for x in a]}
        h[t] = [round(float(x), 2) for x in path]
    return {"asof": ends[-1], "types": TYPES, "lab": LAB, "s": s, "d": ends, "h": h, "src": "SIMULASI"}
