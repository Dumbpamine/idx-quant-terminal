"""Arah narasi berita (F3 SENT) + bahan indeks tekanan politik (F4 MAKRO).

Judul berita Google News (bahasa Indonesia) dari 6 kueri topik, diberi skor dengan kamus kata keuangan
(engine.sentiment.score_text) dan ditandai topik dengan daftar kata yang sama dengan site/app.js (TOPICS).
Agregat harian per topik disimpan permanen di track/narasi.json (hari yang sudah lewat ≥ 2 hari),
hari ini & kemarin + judul terbaru di .cache/narasi_live.json.

    python -m engine.narasi --backfill 365      (sekali: isi mundur ±12 bulan, jendela 3 hari)
"""
from __future__ import annotations

import argparse
import json
import logging
import random
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote_plus

from .sentiment import _parse_feed, score_text

log = logging.getLogger("narasi")
ROOT = Path(__file__).resolve().parents[1]
HIST = ROOT / "track" / "narasi.json"
WIB = timezone(timedelta(hours=7))

TOPICS = {   # sama dengan TOPICS di site/app.js
    "bunga": ["bi rate", "bi-rate", "suku bunga", "bunga acuan", "bank indonesia", "the fed", "fed ", "fomc", "inflasi", "inflation", "yield",
              "obligasi", "sbn", "srbi", "rate cut", "rate hike", "interest rate"],
    "rupiah": ["rupiah", "kurs", "dolar", "dollar", "valas", "asing", "foreign", "net sell", "net buy", "outflow", "inflow", "capital flight"],
    "politik": ["presiden", "prabowo", "dpr", "menteri", "kabinet", "reshuffle", "kebijakan", "regulasi", "pemerintah", "pajak", "apbn", "danantara",
                "politik", "demo", "unjuk rasa", "ojk", "pilkada", "pemilu", "undang-undang", "ruu", "perpres", "korupsi", "kpk", "fiskal"],
    "komoditas": ["batu bara", "batubara", "coal", "nikel", "nickel", "cpo", "sawit", "minyak", "crude", "emas", "gold", "timah", "tembaga", "komoditas", "harga gas"],
    "global": ["wall street", "china", "tiongkok", "amerika serikat", "global", "eropa", "trump", "perang", "geopolitik", "resesi", "tarif impor", "nasdaq", "dow jones"],
    "emiten": ["laba", "rugi", "kinerja", "dividen", "pendapatan", "penjualan", "ipo", "rights issue", "buyback", "akuisisi", "ekspansi", "kontrak"],
}
# kata ketidakpastian / tekanan (gaya Economic Policy Uncertainty, Baker-Bloom-Davis)
UNC = ["ketidakpastian", "tidak pasti", "gejolak", "krisis", "ricuh", "rusuh", "kerusuhan", "demo", "unjuk rasa", "darurat", "mundur", "reshuffle",
       "polemik", "kontroversi", "gugatan", "pemakzulan", "tekanan", "sanksi", "boikot", "mogok", "protes", "kisruh", "ancaman", "mosi"]
QUERIES = {
    "pasar": 'IHSG OR saham OR "bursa efek"',
    "bunga": '"suku bunga" OR "BI Rate" OR inflasi OR "The Fed"',
    "rupiah": 'rupiah OR "dana asing" OR "investor asing"',
    "politik": 'politik OR DPR OR presiden OR menteri OR "kebijakan pemerintah"',
    "komoditas": '"batu bara" OR nikel OR CPO OR "harga minyak" OR "harga emas"',
    "global": '"Wall Street" OR geopolitik OR "perang dagang" OR tarif OR resesi',
}


def topics_of(title: str) -> list[str]:
    t = " " + title.lower() + " "
    return [k for k, kw in TOPICS.items() if any(w in t for w in kw)]


def is_unc(title: str) -> bool:
    t = " " + title.lower() + " "
    return any(w in t for w in UNC)


def _url(q, after=None, before=None, when=None):
    s = q + (f" after:{after}" if after else "") + (f" before:{before}" if before else "") + (f" when:{when}" if when else "")
    return f"https://news.google.com/rss/search?q={quote_plus(s)}&hl=id&gl=ID&ceid=ID:id"


def fetch(after=None, before=None, when=None, pause=0.6) -> list[dict]:
    seen, out = set(), []
    for q in QUERIES.values():
        for it in _parse_feed(_url(q, after, before, when)):
            key = it["title"].lower()[:90]
            if not it["title"] or key in seen or not it.get("ts"):
                continue
            seen.add(key)
            out.append(it)
        time.sleep(pause)
    return out


def tag(items: list[dict]) -> list[dict]:
    out = []
    for it in items:
        d = it["ts"].astimezone(WIB)
        out.append({"title": it["title"], "source": it.get("source", ""), "link": it.get("link", ""), "ts": d.isoformat(timespec="minutes"),
                    "d": d.date().isoformat(), "score": round(score_text(it["title"]), 3), "tp": topics_of(it["title"]), "u": is_unc(it["title"])})
    return out


def aggregate(items: list[dict]) -> dict:
    """-> {hari: {n, s (rata-rata skor), u (jumlah judul ketidakpastian), t: {topik: [n, s, u]}}}"""
    by: dict = {}
    for it in items:
        b = by.setdefault(it["d"], {"n": 0, "s": 0.0, "u": 0, "t": {}})
        b["n"] += 1
        b["s"] += it["score"]
        b["u"] += int(it["u"])
        for k in it["tp"]:
            x = b["t"].setdefault(k, [0, 0.0, 0])
            x[0] += 1
            x[1] += it["score"]
            x[2] += int(it["u"])
    for b in by.values():
        b["s"] = round(b["s"] / b["n"], 4)
        b["t"] = {k: [n, round(s / n, 4), u] for k, (n, s, u) in b["t"].items()}
    return by


def _load(p: Path) -> dict:
    try:
        return json.loads(p.read_text())
    except Exception:  # noqa: BLE001
        return {}


def merge(src: Path):
    """Gabungkan hasil isi-mundur ke track/narasi.json tanpa menimpa hari yang sudah ada."""
    B, H = _load(Path(src)), _load(HIST)
    H.setdefault("days", {})
    n0 = len(H["days"])
    for d, v in (B.get("days") or {}).items():
        H["days"].setdefault(d, v)
    H["days"] = dict(sorted(H["days"].items()))
    H["method"] = B.get("method") or H.get("method")
    HIST.parent.mkdir(parents=True, exist_ok=True)
    HIST.write_text(json.dumps(H, separators=(",", ":")))
    log.info("merge: %d -> %d hari", n0, len(H["days"]))


def backfill(days=365, step=3, pause=1.0, out: Path | None = None):
    H = {"days": {}}
    today = datetime.now(WIB).date()
    end = today - timedelta(days=1)
    d0 = today - timedelta(days=days)
    n_req = 0
    while d0 < end:
        d1 = min(end, d0 + timedelta(days=step))
        items = tag(fetch(after=d0.isoformat(), before=d1.isoformat(), pause=pause))
        n_req += len(QUERIES)
        agg = aggregate([x for x in items if d0.isoformat() <= x["d"] < d1.isoformat()])
        for d, v in agg.items():
            if d <= (today - timedelta(days=2)).isoformat():
                H["days"][d] = v
        log.info("backfill %s..%s: %d judul, %d hari", d0, d1, len(items), len(agg))
        d0 = d1
        time.sleep(pause * random.uniform(0.5, 1.5))
    H["days"] = dict(sorted(H["days"].items()))
    H["method"] = "Google News RSS (id-ID), 6 kueri topik, jendela 3 hari, skor kamus kata keuangan"
    out = Path(out) if out else HIST
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(H, separators=(",", ":")))
    log.info("SELESAI: %d hari tersimpan (%d permintaan)", len(H["days"]), n_req)


def update(cache_dir: Path | None, demo=False) -> dict:
    """Ambil berita 3 hari terakhir, simpan hari yang sudah final ke track/narasi.json -> payload untuk site/data/narasi.json."""
    if demo:
        return demo_payload()
    H = _load(HIST)
    H.setdefault("days", {})
    today = datetime.now(WIB).date()
    final = (today - timedelta(days=2)).isoformat()
    live_p = Path(cache_dir) / "narasi_live.json" if cache_dir else None
    L = _load(live_p) if live_p else {}
    items = []
    try:
        items = tag(fetch(when="3d"))
    except Exception as e:  # noqa: BLE001
        log.warning("narasi: gagal ambil berita: %s", e)
    if items:
        agg = aggregate(items)
        changed = False
        for d, v in agg.items():
            if d <= final and d not in H["days"] and d >= (today - timedelta(days=3)).isoformat():
                H["days"][d] = v
                changed = True
        if changed:
            H["days"] = dict(sorted(H["days"].items()))
            HIST.parent.mkdir(parents=True, exist_ok=True)
            HIST.write_text(json.dumps(H, separators=(",", ":")))
        L = {"days": {d: v for d, v in agg.items() if d > final}, "items": sorted(items, key=lambda x: x["ts"], reverse=True)[:200],
             "updated": datetime.now(WIB).isoformat(timespec="minutes")}
        if live_p:
            live_p.parent.mkdir(parents=True, exist_ok=True)
            live_p.write_text(json.dumps(L, separators=(",", ":")))
    days = {**H["days"], **L.get("days", {})}
    out = [{"d": d, **v} for d, v in sorted(days.items())][-420:]
    log.info("Narasi: %d hari histori, %d judul terbaru", len(out), len(L.get("items", [])))
    return {"days": out, "items": L.get("items", [])[:150], "updated": L.get("updated"),
            "src": f"Google News · {len(out)} hari" + (f" sejak {out[0]['d']}" if out else "")}


def demo_payload(n=365, seed=3) -> dict:
    rnd = random.Random(seed)
    today = datetime.now(WIB).date()
    days, lvl = [], {k: 0.0 for k in TOPICS}
    for i in range(n, 0, -1):
        d = (today - timedelta(days=i)).isoformat()
        t = {}
        for k in TOPICS:
            lvl[k] = 0.92 * lvl[k] + rnd.gauss(0, 0.04)
            m = rnd.randint(3, 30)
            t[k] = [m, round(lvl[k] + rnd.gauss(0, 0.08), 3), rnd.randint(0, m // 4)]
        nn = sum(v[0] for v in t.values())
        days.append({"d": d, "n": nn, "s": round(sum(v[0] * v[1] for v in t.values()) / nn, 4), "u": sum(v[2] for v in t.values()), "t": t})
    items = [{"title": f"[SIMULASI] Contoh judul berita topik {k}", "source": "demo", "link": "", "ts": (datetime.now(WIB) - timedelta(hours=i)).isoformat(timespec="minutes"),
              "d": today.isoformat(), "score": round(rnd.uniform(-0.6, 0.6), 2), "tp": [k], "u": rnd.random() < 0.2} for i, k in enumerate(list(TOPICS) * 4)]
    return {"days": days, "items": items, "updated": datetime.now(WIB).isoformat(timespec="minutes"), "src": "SIMULASI"}


def main(argv=None):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--backfill", type=int, default=365)
    ap.add_argument("--out", help="tulis hasil isi-mundur ke file ini (bukan langsung ke track/narasi.json)")
    ap.add_argument("--merge", help="gabungkan file hasil isi-mundur ke track/narasi.json")
    a = ap.parse_args(argv)
    if a.merge:
        merge(a.merge)
    else:
        backfill(a.backfill, out=a.out)


if __name__ == "__main__":
    main()
