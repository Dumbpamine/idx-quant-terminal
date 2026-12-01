"""Uji sekali: sumber data mana yang bisa diakses dari GitHub Actions (MAKRO & narasi)."""
import requests, sys
U = {
 "bis_cbpol_v1": "https://stats.bis.org/api/v1/data/WS_CBPOL/M.ID?format=csv&startPeriod=2024-01",
 "bis_cbpol_v2": "https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/M.ID?format=csv&c[TIME_PERIOD]=ge:2024-01",
 "bis_cbpol_d": "https://stats.bis.org/api/v1/data/WS_CBPOL/D.ID+US?format=csv&startPeriod=2026-10-01",
 "bis_cpi": "https://stats.bis.org/api/v1/data/WS_LONG_CPI/M.ID.771?format=csv&startPeriod=2025-01",
 "oecd_eo_idn": "https://sdmx.oecd.org/public/rest/data/OECD.ECO.MAD,DSD_EO@DF_EO,/IDN.IRS+IRL+CPI_YTYPCT+CPIH_YTYPCT+GDPV_ANNPCT+UNR.A?startPeriod=2024&format=csvfilewithlabels",
 "oecd_eo_idn_q": "https://sdmx.oecd.org/public/rest/data/OECD.ECO.MAD,DSD_EO@DF_EO,/IDN..Q?startPeriod=2026&format=csvfilewithlabels",
 "wb_gep": "https://api.worldbank.org/v2/country/IDN/indicator/NYGDPMKTPKDZ?source=27&format=json&date=2024:2028",
 "wb_cpi": "https://api.worldbank.org/v2/country/IDN/indicator/FP.CPI.TOTL.ZG?format=json&date=2020:2026",
 "gnews_after": "https://news.google.com/rss/search?q=politik+indonesia+after:2026-03-01+before:2026-03-08&hl=id&gl=ID&ceid=ID:id",
 "gnews_birate": "https://news.google.com/rss/search?q=%22BI+Rate%22+when:7d&hl=id&gl=ID&ceid=ID:id",
 "gdelt_tl": "https://api.gdeltproject.org/api/v2/doc/doc?query=indonesia%20(protest%20OR%20demonstration)&mode=timelinevolraw&timespan=6m&format=json",
 "gdelt_tone": "https://api.gdeltproject.org/api/v2/doc/doc?query=sourcecountry:indonesia%20politik&mode=timelinetone&timespan=12m&format=json",
 "fred": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=FEDFUNDS",
 "bi_web": "https://www.bi.go.id/id/statistik/indikator/bi-rate.aspx",
}
for k, u in U.items():
    try:
        r = requests.get(u, timeout=25, headers={"User-Agent": "Mozilla/5.0 (compatible; IDXQuantTerminal/1.0)"})
        body = r.text
        print(f"PRB| {k:16s} {r.status_code} len={len(body)} :: {body[:300].replace(chr(10),' | ')}")
        if k.startswith("gnews"):
            print(f"PRB|   items={body.count('<item>')}")
        if k.startswith("oecd") and r.ok:
            lines = body.splitlines()
            print("PRB|   header:", lines[0][:300]); [print("PRB|  ", l[:260]) for l in lines[1:25]]
    except Exception as e:
        print(f"PRB| {k:16s} ERR {e}")
import yfinance as yf
for s in ["^IRX", "^FVX", "^TNX", "IDR=X", "EIDO", "EEM", "ZQ=F", "ZQZ26.CBT", "ZQF27.CBT", "ZQH27.CBT", "ZQM27.CBT", "MTF=F", "CL=F", "GC=F", "^JKSE"]:
    try:
        h = yf.Ticker(s).history(period="1mo")
        print(f"PRB| yf {s:10s} n={len(h)} last={None if h.empty else round(float(h['Close'].iloc[-1]),4)}")
    except Exception as e:
        print(f"PRB| yf {s:10s} ERR {e}")
