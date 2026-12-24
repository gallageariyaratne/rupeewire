#!/usr/bin/env python3
"""
RupeeWire CSE fetcher (Python standard library only).

Pulls the latest corporate announcements from the Colombo Stock Exchange
public website API and writes clean JSON for the static site:

    data/announcements.json   the wire, newest first
    data/companies.json       listed security codes for search / ticker list
    data/market.json          ASPI and S&P SL20 index values
    data/raw/*.json           untouched snapshots of every response

Source: https://www.cse.lk/api/*  This is the undocumented API that powers
the cse.lk website. It is unofficial and can change or break without notice.
Use it read-only, at a low rate (this script makes 5 requests, with pauses),
cache the results, and always attribute CSE and link to the source filing.
Before any public launch, ask CSE for permission to use their announcement
data. See README.md.

Usage:
    python3 scripts/fetch_cse.py            # fetch live, then rebuild JSON
    python3 scripts/fetch_cse.py --from-raw # rebuild JSON from data/raw only
"""

import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = SITE_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
COLOMBO = timezone(timedelta(hours=5, minutes=30))

BASE = "https://www.cse.lk/api"
USER_AGENT = "RupeeWire/1.0 (+https://rupeewire.com)"

# endpoint -> (method, raw filename)
# Note, learned 24 Dec 2026: POST endpoints want NO request body.
# Sending a JSON body such as {} makes approvedAnnouncement hang.
# allSecurityCode is GET; POST returns 405.
ENDPOINTS = {
    "approvedAnnouncement": ("POST", "approvedAnnouncement.json"),
    "getFinancialAnnouncement": ("POST", "getFinancialAnnouncement.json"),
    "allSecurityCode": ("GET", "allSecurityCode.json"),
    # Index endpoints, verified live 24 Dec 2026: POST with no body returns
    # {value, lowValue, highValue, change, percentage, sectorId, timestamp}.
    "aspiData": ("POST", "aspiData.json"),
    "snpData": ("POST", "snpData.json"),
}

INDICES = [
    ("aspiData", "ASPI", "All Share Price Index"),
    ("snpData", "S&P SL20", "S&P Sri Lanka 20 Index"),
]

# Map raw CSE categories to RupeeWire wire types (filter chips on the site).
TYPE_MAP = [
    (r"DIVIDEND", "Dividends"),
    (r"RIGHTS|DEBENTURE|CAPITAL|ALLOTMENT|SUBDIVISION|CONSOLIDATION", "Rights and Debentures"),
    (r"APPOINTMENT|RESIGNATION|DIRECTOR.*CHANGE|BOARD", "Board Changes"),
    (r"DEALINGS BY DIRECTORS|DEALINGS BY CEO", "Director Dealings"),
    (r"TRADING HALT|TRADING SUSPEND", "Trading Halts"),
    (r"ANNUAL GENERAL|EXTRAORDINARY GENERAL|AGM|EGM", "AGMs and EGMs"),
    (r"ACQUISITION|MERGER|AMALGAMATION|TAKEOVER|DISPOSAL|RELATED PARTY", "Deals and Acquisitions"),
    (r"FINANCIAL|INTERIM|ANNUAL REPORT|PROSPECTUS|TRUST DEED", "Financial Reports"),
]

# Plain English verb phrase per raw category, used to build headlines.
HEADLINE_PHRASE = {
    "APPOINTMENT OF DIRECTORS": "appoints a director",
    "RESIGNATION OF DIRECTORS": "announces a director resignation",
    "DEALINGS BY DIRECTORS": "discloses share dealings by a director",
    "DEBENTURE ISSUE": "announces a debenture issue",
    "RIGHTS ISSUE": "announces a rights issue",
    "EXTRAORDINARY GENERAL MEETING": "calls an extraordinary general meeting",
    "EXTRAORDINARY GENERAL MEETING (INITIAL)": "calls an extraordinary general meeting",
    "ANNUAL GENERAL MEETING": "calls its annual general meeting",
    "CASH DIVIDEND": "declares a cash dividend",
    "TRADING HALT LIFTED": "trading halt is lifted",
    "TRADING HALTED": "trading is halted",
    "CIRCULAR TO SHAREHOLDERS": "sends a circular to shareholders",
    "RELATED PARTY TRANSACTION": "discloses a related party transaction",
    "CORPORATE DISCLOSURE": "makes a corporate disclosure",
}

# One line "what this means" per wire type. Factual only, never advice.
WHAT_IT_MEANS = {
    "Dividends": "Shareholders on the register on the record date receive the payment. Check the filing for the amount per share and payment date.",
    "Rights and Debentures": "The company is raising money from shareholders or debt investors. Existing shareholders should check whether they can or must take part, and by when.",
    "Board Changes": "A change in who sits on the board. The filing names the person, their role and the effective date.",
    "Director Dealings": "A director or a connected party has bought or sold shares. The filing shows the number of shares and the price.",
    "Trading Halts": "Trading in the shares was paused or has resumed. Halts usually surround price sensitive news, so read the related filing.",
    "AGMs and EGMs": "Shareholders are being asked to vote. The filing lists the resolutions and the meeting date.",
    "Deals and Acquisitions": "The company is buying, selling or restructuring a business or stake. The filing gives the value and any approvals still needed.",
    "Financial Reports": "A financial document has been filed with the Exchange. Open the source document for the full numbers.",
    "Corporate Disclosures": "A formal disclosure to the Exchange under the Listing Rules. The filing itself is the authoritative version.",
}


def fetch(name):
    method, filename = ENDPOINTS[name]
    last_error = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                f"{BASE}/{name}", method=method,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read()
            parsed = json.loads(body)
            RAW_DIR.mkdir(parents=True, exist_ok=True)
            (RAW_DIR / filename).write_bytes(body)
            return parsed
        except Exception as error:
            last_error = error
            print(f"{name}: attempt {attempt + 1} failed: {error}")
            if attempt < 2:
                time.sleep(5)
    raise last_error


def load_raw(name):
    _, filename = ENDPOINTS[name]
    return json.loads((RAW_DIR / filename).read_text())


def title_company(name):
    """'SAMPATH BANK PLC' -> 'Sampath Bank PLC'. Keeps common abbreviations."""
    keep = {"PLC", "LOLC", "DFCC", "HNB", "NDB", "CIC", "ACL", "AEL", "SLT", "USA", "UK"}
    small = {"OF", "AND", "THE", "FOR", "&"}
    words = []
    for i, w in enumerate(re.split(r"(\s+)", name.strip())):
        if w.isspace() or not w:
            words.append(w)
        elif w.upper().strip(".,()") in keep:
            words.append(w.upper())
        elif i > 0 and w.upper() in small:
            words.append(w.lower())
        else:
            words.append(w.capitalize())
    return "".join(words)


def sentence_case(text):
    letters = [c for c in text if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.7:
        text = text.lower()
    return text[0].upper() + text[1:] if text else text


def classify(category, remarks=""):
    text = f"{category} {remarks}".upper()
    for pattern, wire_type in TYPE_MAP:
        if re.search(pattern, text):
            return wire_type
    return "Corporate Disclosures"


def colombo_time(epoch_ms):
    if not epoch_ms:
        return None
    dt = datetime.fromtimestamp(epoch_ms / 1000, tz=COLOMBO)
    return dt.strftime("%d %b %Y, %I:%M %p") + " Colombo time", dt.isoformat()


def build():
    from_raw = "--from-raw" in sys.argv
    data = {}
    for i, name in enumerate(ENDPOINTS):
        if from_raw:
            try:
                data[name] = load_raw(name)
            except FileNotFoundError:
                print(f"{name}: no raw snapshot, skipping")
                continue
        else:
            if i:
                time.sleep(2)  # be gentle: 5 requests total, spaced out
            try:
                data[name] = fetch(name)
            except Exception as error:
                if name in ("aspiData", "snpData"):
                    print(f"{name}: unavailable after retries ({error}), "
                          "keeping previous market data for this index")
                    continue
                raise
        print(f"{name}: ok")

    # Companies: active security codes, base ticker without the .N0000 suffix.
    companies, by_name = [], {}
    for row in data["allSecurityCode"]:
        if not row.get("active"):
            continue
        symbol_full = row["symbol"]
        ticker = symbol_full.split(".")[0]
        company = {
            "ticker": ticker,
            "symbol": symbol_full,
            "name": title_company(row["name"]),
            "name_raw": row["name"],
        }
        companies.append(company)
        by_name[row["name"].strip().upper()] = company
    companies.sort(key=lambda c: c["ticker"])

    items, seen = [], set()

    for a in data["approvedAnnouncement"].get("approvedAnnouncements", []):
        ann_id = a.get("announcementId")
        key = f"cse-{ann_id}"
        if key in seen:
            continue
        seen.add(key)
        category = (a.get("announcementCategory") or "CORPORATE DISCLOSURE").strip()
        remarks = re.sub(r"\s+", " ", (a.get("remarks") or "")).strip()
        company_raw = (a.get("company") or "").strip()
        match = by_name.get(company_raw.upper())
        wire_type = classify(category, remarks)
        phrase = HEADLINE_PHRASE.get(category.upper(), "files an announcement")
        display = title_company(company_raw)
        headline = f"{display} {phrase}"
        if remarks and category.upper() == "CORPORATE DISCLOSURE":
            headline = f"{display}: {sentence_case(remarks)}"
        summary = (
            f"{display} filed a {category.lower()} announcement with the "
            f"Colombo Stock Exchange"
            + (f" on {a['dateOfAnnouncement']}" if a.get("dateOfAnnouncement") else "")
            + (f". Filing note: {remarks}" if remarks else "")
            + "."
        )
        when = colombo_time(a.get("createdDate"))
        items.append({
            "id": key,
            "ticker": match["ticker"] if match else None,
            "company": display,
            "company_raw": company_raw,
            "type": wire_type,
            "category_raw": category,
            "headline": headline,
            "summary": summary,
            "what_it_means": WHAT_IT_MEANS.get(wire_type, ""),
            "date": a.get("dateOfAnnouncement"),
            "published_colombo": when[0] if when else a.get("dateOfAnnouncement"),
            "published_iso": when[1] if when else None,
            "source_name": "Colombo Stock Exchange",
            "source_url": f"https://www.cse.lk/general-announcements?id={ann_id}",
            "paid": False,
        })

    for f in data["getFinancialAnnouncement"].get("reqFinancialAnnouncemnets", []):
        key = f"cse-fin-{f.get('id')}"
        if key in seen:
            continue
        seen.add(key)
        display = title_company(f.get("name") or "")
        doc = (f.get("fileText") or "Financial document").strip()
        path = f.get("path") or ""
        items.append({
            "id": key,
            "ticker": (f.get("symbol") or "").split(".")[0] or None,
            "company": display,
            "company_raw": f.get("name"),
            "type": "Financial Reports",
            "category_raw": "FINANCIAL ANNOUNCEMENT",
            "headline": f"{display} files: {doc}",
            "summary": f"{display} filed \"{doc}\" with the Colombo Stock Exchange"
                       + (f" on {f['uploadedDate']}" if f.get("uploadedDate") else "") + ".",
            "what_it_means": WHAT_IT_MEANS["Financial Reports"],
            "date": (f.get("uploadedDate") or "")[:11] or None,
            "published_colombo": (f.get("authorizedDate") or f.get("uploadedDate") or "")
                                 + " Colombo time",
            "published_iso": None,
            "source_name": "Colombo Stock Exchange (PDF)",
            "source_url": f"https://cdn.cse.lk/{path}" if path else "https://www.cse.lk",
            "paid": False,
        })

    items.sort(key=lambda x: x["published_iso"] or "", reverse=True)
    # Financial items have no ISO time; keep CSE order after dated items by
    # stable sort on date string is unreliable, so dated items stay on top.

    generated = datetime.now(COLOMBO).strftime("%d %b %Y, %I:%M %p") + " Colombo time"
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "announcements.json").write_text(json.dumps({
        "generated_colombo": generated,
        "source": "Colombo Stock Exchange (cse.lk), unofficial public API, read-only",
        "count": len(items),
        "announcements": items,
    }, indent=1, ensure_ascii=False))
    (DATA_DIR / "companies.json").write_text(json.dumps({
        "generated_colombo": generated,
        "count": len(companies),
        "companies": companies,
    }, indent=1, ensure_ascii=False))
    previous_indices = {}
    market_path = DATA_DIR / "market.json"
    if market_path.exists():
        try:
            for old in json.loads(market_path.read_text()).get("indices", []):
                previous_indices[old.get("name")] = old
        except Exception:
            pass
    indices = []
    for endpoint, short, full in INDICES:
        row = data.get(endpoint)
        if not isinstance(row, dict) or row.get("value") is None:
            if short in previous_indices:
                indices.append(previous_indices[short])
            continue
        when = colombo_time(row.get("timestamp"))
        indices.append({
            "name": short,
            "full_name": full,
            "value": row.get("value"),
            "change": row.get("change"),
            "change_percent": row.get("percentage"),
            "low": row.get("lowValue"),
            "high": row.get("highValue"),
            "timestamp_colombo": when[0] if when else None,
            "timestamp_iso": when[1] if when else None,
            "source": "Colombo Stock Exchange (cse.lk)",
            "source_endpoint": f"https://www.cse.lk/api/{endpoint}",
        })
    if indices:
        (DATA_DIR / "market.json").write_text(json.dumps({
            "generated_colombo": generated,
            "source": "Colombo Stock Exchange (cse.lk), unofficial public API, read-only",
            "indices": indices,
        }, indent=1, ensure_ascii=False))
        for idx in indices:
            print(f"index {idx['name']}: {idx['value']} ({idx['change']}, "
                  f"{idx['change_percent']}%) at {idx['timestamp_colombo']}")
    else:
        print("index data: none fetched, market.json not written")

    dates = [i["date"] for i in items if i["date"]]
    print(f"announcements: {len(items)}  companies: {len(companies)}")
    if dates:
        print(f"date range in feed: {dates[-1]} to {dates[0]} (newest first)")


if __name__ == "__main__":
    if "--help" in sys.argv or "-h" in sys.argv:
        print(__doc__)
    else:
        build()
