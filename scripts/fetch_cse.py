#!/usr/bin/env python3
"""
RupeeWire CSE fetcher (Python standard library only).

Pulls the latest corporate announcements from the Colombo Stock Exchange
public website API and writes clean JSON for the static site:

    data/announcements.json   the wire, newest first
    data/archive/YYYY-MM.json permanent monthly archive, merged by id
    data/archive/index.json   archive months, counts and id locations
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
import html as html_lib
from email.utils import format_datetime
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = SITE_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
ARCHIVE_DIR = DATA_DIR / "archive"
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

# Full announcement detail. The CSE site itself loads each general
# announcement from POST /api/getAnnouncementById (form field
# announcementId), which returns reqBaseAnnouncement (all structured
# fields) and reqAnnouncementDocs (PDFs on cdn.cse.lk, embeddable).
# Verified live 24 Dec 2026. Details are cached in data/raw/detail/ so
# each run only fetches announcements it has not seen before.
DETAIL_DIR = RAW_DIR / "detail"
CDN = "https://cdn.cse.lk"

DETAIL_SKIP = {
    "id", "dType", "cbApproved", "cbApprovedReceived", "cbApprovedNotRequired",
    "cbApprovedPending", "approveStatus", "approveStatusDisplay", "cseComment",
    "createdDate", "updatedDate", "company", "profile", "announcementDocuments",
    "dirId", "logoUrl",
}
DETAIL_LABELS = {
    "remarks": "Announcement", "dateOfAnnouncement": "Date of announcement",
    "symbol": "Ticker", "companyName": "Company",
    "dirList": "Director appointed", "anuResDirectors": "Director resigned",
    "directorTransactions": "Director transactions",
    "dircetorsName": "Director", "natureOfDir": "Nature of directorship",
    "relInterestAccountName": "Related interest account",
    "dateOfNotification": "Date of notification",
    "recordDate": "Record date", "paymentDate": "Payment date",
    "agmDate": "AGM date", "dateOfAgm": "EGM date",
    "dateOfAgmInitial": "Date of initial AGM announcement",
    "dateOfEgm": "EGM date", "time": "Time", "venue": "Venue",
    "resToBePassed": "Resolutions to be passed",
    "resolutionApproved": "Resolutions approved",
    "perposeOfTheIssue": "Purpose of the issue",
    "numOfVotingShrsIssued": "Voting shares to be issued",
    "votingShrsPropToBeIssued": "Proportion", "votingShareConsideration": "Consideration per share (LKR)",
    "curStatCapOfEntity": "Current stated capital (LKR)",
    "allotment": "Allotment", "xr": "XR date", "xc": "XC date", "xd": "XD date",
    "tradingCommencement": "Trading commencement", "tradingSuspended": "Trading suspended",
    "type": "Type",
}


def detail_label(key):
    if key in DETAIL_LABELS:
        return DETAIL_LABELS[key]
    text = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", key)
    text = text.replace("_", " ").strip()
    return text[:1].upper() + text[1:]


def detail_value(value):
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, (int, float)):
        if float(value).is_integer():
            return f"{int(value):,}"
        return f"{value:,.2f}".rstrip("0").rstrip(".")
    return re.sub(r"\s+", " ", str(value)).strip()


def flatten_details(base):
    """Structured CSE fields -> ordered [{label, value}] for the reader."""
    details = []
    for key, value in (base or {}).items():
        if key in DETAIL_SKIP or value in (None, "", [], {}):
            continue
        label = detail_label(key)
        if isinstance(value, list):
            entries = []
            for entry in value:
                if isinstance(entry, dict):
                    parts = [f"{detail_label(k)}: {detail_value(v)}"
                             for k, v in entry.items()
                             if k not in DETAIL_SKIP and v not in (None, "", [], {})]
                    if parts:
                        entries.append("; ".join(parts))
                elif entry not in (None, ""):
                    entries.append(detail_value(entry))
            for i, entry in enumerate(entries):
                details.append({"label": label if len(entries) == 1 else f"{label} {i + 1}",
                                "value": entry})
        elif isinstance(value, dict):
            parts = [f"{detail_label(k)}: {detail_value(v)}"
                     for k, v in value.items()
                     if k not in DETAIL_SKIP and v not in (None, "", [], {})]
            if parts:
                details.append({"label": label, "value": "; ".join(parts)})
        else:
            details.append({"label": label, "value": detail_value(value)})
    return details


def fetch_detail(announcement_id):
    """Cached full announcement detail, or None if CSE will not give it."""
    cache = DETAIL_DIR / f"{announcement_id}.json"
    if cache.exists():
        try:
            return json.loads(cache.read_text())
        except Exception:
            pass
    if "--from-raw" in sys.argv:
        return None
    body = urllib.parse.urlencode({"announcementId": announcement_id}).encode()
    # Two CSE detail endpoints by announcement template: portal filings
    # answer on getAnnouncementById, general filings on
    # getGeneralAnnouncementById. The wrong one returns an empty body.
    for endpoint in ("getAnnouncementById", "getGeneralAnnouncementById"):
        for attempt in range(2):
            try:
                req = urllib.request.Request(
                    f"{BASE}/{endpoint}", data=body,
                    headers={"User-Agent": USER_AGENT,
                             "Content-Type": "application/x-www-form-urlencoded",
                             "Accept": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=60) as resp:
                    text = resp.read()
                if not text.strip():
                    break  # wrong endpoint for this template, try the other
                parsed = json.loads(text)
                if not parsed.get("reqBaseAnnouncement"):
                    break  # wrong endpoint for this template, try the other
                DETAIL_DIR.mkdir(parents=True, exist_ok=True)
                cache.write_text(json.dumps(parsed))
                time.sleep(0.5)  # be gentle with the CSE site
                return parsed
            except Exception as error:
                print(f"detail {announcement_id} via {endpoint}: "
                      f"attempt {attempt + 1} failed: {error}")
                if attempt == 0:
                    time.sleep(3)
    return None


def documents_from(detail):
    docs = []
    for doc in (detail or {}).get("reqAnnouncementDocs") or []:
        path = doc.get("fileUrl") or ""
        if not path:
            continue
        base = doc.get("baseUrl") or (CDN + "/")
        docs.append({
            "name": doc.get("fileOriginalName") or doc.get("fileName") or "Announcement document",
            "url": base + urllib.parse.quote(path),
            "size": doc.get("fileSize"),
        })
    return docs


def logo_url(raw):
    # Logos live under cdn.cse.lk/cmt/<logoUrl>; the bare path returns 403.
    return f"{CDN}/cmt/{urllib.parse.quote(raw)}" if raw else None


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



def parse_announcement_datetime(item):
    """Best publication datetime for sorting and archive month placement."""
    iso = item.get("published_iso")
    if iso:
        try:
            return datetime.fromisoformat(iso)
        except ValueError:
            pass
    for value in (item.get("published_colombo"), item.get("date")):
        if not value:
            continue
        text = str(value).replace(" Colombo time", "").strip()
        for fmt in ("%d %b %Y, %I:%M %p", "%d %b %Y %I:%M:%S %p",
                    "%d %b %Y %I:%M %p", "%d %b %Y"):
            try:
                return datetime.strptime(text, fmt).replace(tzinfo=COLOMBO)
            except ValueError:
                continue
    return None


def archive_month(item):
    when = parse_announcement_datetime(item)
    return when.strftime("%Y-%m") if when else None


def sorted_announcements(items):
    epoch = datetime.min.replace(tzinfo=COLOMBO)
    return sorted(items, key=lambda x: (
        parse_announcement_datetime(x) or epoch, str(x.get("id") or "")),
        reverse=True)


def update_archive(current_items, generated):
    """Merge items into permanent monthly archive files, never deleting.

    Existing archive items are kept. If an id appears again, the newest
    version wins and moves to its correct month if its date changed.
    Returns (total, month_count).
    """
    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    months = {}
    for path in sorted(ARCHIVE_DIR.glob("[0-9][0-9][0-9][0-9]-[0-9][0-9].json")):
        payload = json.loads(path.read_text())
        month = payload.get("month") or path.stem
        months[month] = {item["id"]: item
                         for item in payload.get("announcements", [])
                         if item.get("id")}

    # Previous wire first, then current items, so current versions win.
    for item in current_items:
        if not item.get("id"):
            continue
        month = archive_month(item)
        if not month:
            print(f"archive: no date for {item['id']}, skipped")
            continue
        for existing in months.values():
            existing.pop(item["id"], None)
        months.setdefault(month, {})[item["id"]] = item

    index_months = []
    total = 0
    for month in sorted(months, reverse=True):
        announcements = sorted_announcements(months[month].values())
        if not announcements:
            continue
        total += len(announcements)
        year, month_number = (int(part) for part in month.split("-"))
        label = datetime(year, month_number, 1).strftime("%B %Y")
        path = ARCHIVE_DIR / f"{month}.json"
        old = None
        if path.exists():
            try:
                old = json.loads(path.read_text())
            except Exception:
                old = None
        if not old or old.get("announcements") != announcements:
            path.write_text(json.dumps({
                "month": month,
                "label": label,
                "generated_colombo": generated,
                "count": len(announcements),
                "announcements": announcements,
            }, indent=1, ensure_ascii=False))
        index_months.append({
            "month": month,
            "year": year,
            "month_number": month_number,
            "label": label,
            "count": len(announcements),
            "file": f"data/archive/{month}.json",
            "ids": [item["id"] for item in announcements],
        })

    years = {}
    for entry in index_months:
        years[entry["year"]] = years.get(entry["year"], 0) + entry["count"]
    index = {
        "generated_colombo": generated,
        "total": total,
        "years": [{"year": year, "count": years[year]}
                  for year in sorted(years, reverse=True)],
        "months": index_months,
    }
    index_path = ARCHIVE_DIR / "index.json"
    old_index = None
    if index_path.exists():
        try:
            old_index = json.loads(index_path.read_text())
        except Exception:
            old_index = None
    # Permanent archive guard: never write a smaller archive.
    if old_index and total < int(old_index.get("total") or 0):
        raise RuntimeError(
            f"archive shrink guard: {total} < {old_index.get('total')}, not writing")
    comparable = {k: v for k, v in index.items() if k != "generated_colombo"}
    old_comparable = ({k: v for k, v in old_index.items()
                       if k != "generated_colombo"} if old_index else None)
    if comparable != old_comparable:
        index_path.write_text(json.dumps(index, indent=1, ensure_ascii=False))
    print(f"archive: {total} announcements in {len(index_months)} month(s)")
    return total, len(index_months)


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
            f"{display} filed an announcement with the Colombo Stock Exchange"
            + (f" on {a['dateOfAnnouncement']}" if a.get("dateOfAnnouncement") else "")
            + f": {category.title()}"
            + (f". {sentence_case(remarks)}" if remarks else "")
            + "."
        )
        when = colombo_time(a.get("createdDate"))
        detail = fetch_detail(ann_id)
        base = (detail or {}).get("reqBaseAnnouncement") or {}
        documents = documents_from(detail)
        details = flatten_details(base)
        if not details:
            # CSE detail unavailable: fall back to the list record fields.
            details = flatten_details({k: a.get(k) for k in (
                "remarks", "recordDate", "paymentDate", "agmDate",
                "dateOfAgmInitial", "allotment", "xr", "xc", "xd",
                "tradingCommencement", "tradingSuspended")})
        items.append({
            "id": key,
            "ticker": (match["ticker"] if match else None) or base.get("symbol") or a.get("symbol"),
            "company": display,
            "company_raw": company_raw,
            "type": wire_type,
            "category_raw": category,
            "headline": headline,
            "summary": summary,
            "remarks": remarks or base.get("remarks"),
            "details": details,
            "documents": documents,
            "document_url": documents[0]["url"] if documents else None,
            "logo_url": logo_url(a.get("logoUrl")),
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
        fin_when = parse_announcement_datetime({
            "published_colombo": f.get("authorizedDate") or f.get("uploadedDate"),
            "date": (f.get("uploadedDate") or "")[:11] or None,
        })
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
            "remarks": doc,
            "details": flatten_details({
                "Document": doc, "uploadedDate": f.get("uploadedDate"),
                "authorizedDate": f.get("authorizedDate"),
                "symbol": (f.get("symbol") or "").split(".")[0] or None}),
            "documents": ([{"name": doc,
                            "url": f"{CDN}/{urllib.parse.quote(path)}",
                            "size": None}] if path else []),
            "document_url": f"{CDN}/{urllib.parse.quote(path)}" if path else None,
            "logo_url": logo_url(f.get("logoUrl")),
            "date": (f.get("uploadedDate") or "")[:11] or None,
            "published_colombo": (f.get("authorizedDate") or f.get("uploadedDate") or "")
                                 + " Colombo time",
            "published_iso": fin_when.isoformat() if fin_when else None,
            "source_name": "Colombo Stock Exchange (PDF)",
            "source_url": f"{CDN}/{urllib.parse.quote(path)}" if path else "https://www.cse.lk",
            "paid": False,
        })

    items = sorted_announcements(items)

    generated = datetime.now(COLOMBO).strftime("%d %b %Y, %I:%M %p") + " Colombo time"
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    previous_items = []
    previous_path = DATA_DIR / "announcements.json"
    if previous_path.exists():
        try:
            previous_items = json.loads(
                previous_path.read_text()).get("announcements", [])
        except Exception as error:
            print(f"archive: previous wire unreadable ({error}), "
                  "archiving current items only")
    update_archive(previous_items + items, generated)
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

    update_index_history(indices, generated, from_raw)
    write_rss(items, generated)
    update_analytics(items, generated, from_raw)
    with_docs = sum(1 for i in items if i.get("documents"))
    print(f"full document embedded: {with_docs} of {len(items)}; "
          f"structured details only: {len(items) - with_docs}")
    dates = [i["date"] for i in items if i["date"]]
    print(f"announcements: {len(items)}  companies: {len(companies)}")
    if dates:
        print(f"date range in feed: {dates[-1]} to {dates[0]} (newest first)")


def update_index_history(indices, generated, from_raw):
    """Archive one ASPI/SL20 point per trading day, never deleted.
    Latest run of the day updates that day. Tolerant of missing indices."""
    by_name = {i.get("name"): i for i in indices}
    aspi, sl20 = by_name.get("ASPI"), by_name.get("S&P SL20")
    if not aspi or not sl20:
        print("index history: missing index, skipped")
        return
    stamp = aspi.get("timestamp_iso") or sl20.get("timestamp_iso") or ""
    date = stamp[:10]
    if not date:
        print("index history: no timestamp date, skipped")
        return
    path = PRICES_DIR / "index-history.json"
    points = []
    if path.exists():
        try:
            points = json.loads(path.read_text()).get("points", [])
        except Exception:
            points = []
    old_point_count = len(points)
    point = {
        "date": date,
        "aspi": aspi.get("value"),
        "aspi_change_percent": aspi.get("change_percent"),
        "sl20": sl20.get("value"),
        "sl20_change_percent": sl20.get("change_percent"),
    }
    by_date = {pt.get("date"): pt for pt in points if pt.get("date")}
    backfilled = None
    if path.exists():
        try:
            backfilled = json.loads(path.read_text()).get("backfilled_colombo")
        except Exception:
            backfilled = None
    # Backfill one year of ASPI (chartId 1) and S&P SL20 (chartId 40)
    # from CSE chartData, verified 29 Dec 2026. Refresh weekly.
    stale = True
    if backfilled:
        try:
            stale = (datetime.now(COLOMBO).date() - datetime.strptime(
                backfilled[:10], "%Y-%m-%d").date()).days >= 7
        except ValueError:
            stale = True
    if not from_raw and (len(by_date) < 200 or stale):
        try:
            series = {}
            for chart_id, key in ((1, "aspi"), (40, "sl20")):
                payload = post_form("chartData", {"chartId": chart_id, "period": 5})
                time.sleep(0.4)
                for item in payload or []:
                    if not item.get("d") or item.get("v") is None:
                        continue
                    day = datetime.fromtimestamp(item["d"] / 1000, tz=COLOMBO).strftime("%Y-%m-%d")
                    series.setdefault(day, {})[key] = item["v"]
                    series[day][key + "_change_percent"] = item.get("pc")
            for day, values in series.items():
                if day >= date:
                    continue
                merged = {**values, **{k: v for k, v in by_date.get(day, {}).items() if v is not None}}
                merged["date"] = day
                by_date[day] = merged
            backfilled = generated
            print(f"index history: backfilled {len(series)} day(s) from CSE chartData")
        except Exception as error:
            print(f"index history backfill failed: {error}")
    by_date[date] = point
    points = [by_date[day] for day in sorted(by_date)]
    if len(points) < old_point_count:
        raise RuntimeError(
            f"index archive shrink guard: {len(points)} < {old_point_count}, not writing")
    PRICES_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "generated_colombo": generated,
        "backfilled_colombo": backfilled,
        "source": "Colombo Stock Exchange (cse.lk), unofficial public API, read-only",
        "points": points,
    }, indent=1, ensure_ascii=False))
    print(f"index history: {len(points)} day(s), latest {date}")


def write_rss(items, generated):
    """rss.xml at site root from latest announcements, newest first."""
    def esc_text(value):
        return html_lib.escape(str(value or "").replace("\u2013", "-").replace("\u2014", "-"), quote=True)
    entries = []
    for item in items[:50]:
        link = f"https://rupeewire.com/#announcement/{item['id']}"
        pub = ""
        iso = item.get("published_iso")
        if iso:
            try:
                pub = format_datetime(datetime.fromisoformat(iso))
            except Exception:
                pub = ""
        entries.append(
            "  <item>\n"
            f"    <title>{esc_text(item.get('headline'))}</title>\n"
            f"    <link>{esc_text(link)}</link>\n"
            f"    <guid isPermaLink=\"false\">{esc_text(item['id'])}</guid>\n"
            + (f"    <pubDate>{pub}</pubDate>\n" if pub else "")
            + f"    <description>{esc_text(item.get('summary'))}</description>\n"
            "  </item>")
    rss = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0">\n<channel>\n'
        "  <title>RupeeWire</title>\n"
        "  <link>https://rupeewire.com/</link>\n"
        "  <description>Sri Lankan listed company announcements in plain English.</description>\n"
        "  <language>en-lk</language>\n"
        + "\n".join(entries)
        + "\n</channel>\n</rss>\n")
    (SITE_DIR / "rss.xml").write_text(rss)
    print(f"rss: {min(len(items), 50)} items")


# --- Ticker analytics: trade summary, beta, price history archive ---
PRICES_DIR = DATA_DIR / "prices"
BETA_DIR = RAW_DIR / "beta"


def post_form(endpoint, params, timeout=30):
    body = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(
        f"{BASE}/{endpoint}", data=body,
        headers={"User-Agent": USER_AGENT,
                 "Content-Type": "application/x-www-form-urlencoded",
                 "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def fetch_trade_summary(from_raw):
    """All-securities trade summary, tolerant: None keeps previous data."""
    raw_path = RAW_DIR / "tradeSummary.json"
    if from_raw:
        if raw_path.exists():
            try:
                return json.loads(raw_path.read_text())
            except Exception:
                return None
        return None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                f"{BASE}/tradeSummary", method="POST",
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read()
            parsed = json.loads(body)
            RAW_DIR.mkdir(parents=True, exist_ok=True)
            raw_path.write_bytes(body)
            return parsed
        except Exception as error:
            print(f"tradeSummary: attempt {attempt + 1} failed: {error}")
            if attempt < 2:
                time.sleep(5)
    return None


def symbol_for_ticker(ticker, symbols):
    """Announcement ticker (base, e.g. SEYB) -> trade summary symbol.

    Prefers voting .N0000, then non-voting .X0000, then any other class
    (debenture .D0000, rights .R0000). Exact full symbol wins first.
    """
    if not ticker:
        return None
    if ticker in symbols:
        return ticker
    base = ticker.split(".")[0]
    for suffix in (".N0000", ".X0000"):
        if base + suffix in symbols:
            return base + suffix
    matches = sorted(s for s in symbols if s.split(".")[0] == base)
    return matches[0] if matches else None


def fetch_beta(symbol, from_raw):
    cache = BETA_DIR / f"{symbol}.json"
    if from_raw:
        if cache.exists():
            try:
                return json.loads(cache.read_text())
            except Exception:
                return None
        return None
    try:
        parsed = post_form("companyInfoSummery", {"symbol": symbol})
        BETA_DIR.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(parsed))
        time.sleep(0.4)
        return parsed
    except Exception as error:
        print(f"beta {symbol}: failed: {error}")
        return None


def beta_value(payload):
    info = (payload or {}).get("reqSymbolBetaInfo") or {}
    for key in ("betaValueSPSL", "triASIBetaValue"):
        value = info.get(key)
        if isinstance(value, (int, float)):
            return round(value, 2)
    return None


def load_price_months():
    months = {}
    if PRICES_DIR.exists():
        for path in sorted(PRICES_DIR.glob("[0-9][0-9][0-9][0-9]-[0-9][0-9].json")):
            try:
                payload = json.loads(path.read_text())
            except Exception:
                continue
            months[payload.get("month") or path.stem] = payload
    return months


def price_points(months, symbol):
    """{date: [close, volume]} for one symbol across month files."""
    points = {}
    for payload in months.values():
        dates = payload.get("dates", [])
        series = (payload.get("symbols") or {}).get(symbol) or []
        for date, point in zip(dates, series):
            if point:
                points[date] = point
    return points


def merge_price_point(months, symbol, date, close, volume, overwrite=True,
                      high=None, low=None, open_price=None):
    month = date[:7]
    payload = months.setdefault(month, {"month": month, "dates": [], "symbols": {}})
    if date not in payload["dates"]:
        payload["dates"].append(date)
        payload["dates"].sort()
        idx = payload["dates"].index(date)
        for series in payload["symbols"].values():
            series.insert(idx, None)
    idx = payload["dates"].index(date)
    series = payload["symbols"].setdefault(
        symbol, [None] * len(payload["dates"]))
    while len(series) < len(payload["dates"]):
        series.append(None)
    # Point format: [close, volume, high, low, open]. Older files may
    # hold only [close, volume]; missing fields stay null, never invented.
    existing = series[idx] or []
    merged = [close, volume, high, low, open_price]
    for i in range(5):
        if merged[i] is None and i < len(existing):
            merged[i] = existing[i]
    if overwrite or not series[idx] or any(
            merged[i] is not None and (i >= len(existing) or existing[i] is None)
            for i in range(5)):
        series[idx] = merged


def write_price_months(months, generated):
    PRICES_DIR.mkdir(parents=True, exist_ok=True)
    index = []
    for month in sorted(months):
        payload = months[month]
        if not payload["dates"]:
            continue
        path = PRICES_DIR / f"{month}.json"
        old = None
        if path.exists():
            try:
                old = json.loads(path.read_text())
            except Exception:
                pass
        # Permanent price archive guard: dates and points never shrink.
        if old:
            old_points = sum(1 for series in (old.get("symbols") or {}).values()
                             for point in series if point)
            new_points = sum(1 for series in payload["symbols"].values()
                             for point in series if point)
            if len(payload["dates"]) < len(old.get("dates") or []) or new_points < old_points:
                raise RuntimeError(
                    f"price archive shrink guard {month}: "
                    f"{len(payload['dates'])} dates/{new_points} points < "
                    f"{len(old.get('dates') or [])}/{old_points}, not writing")
        comparable = {k: payload[k] for k in ("month", "dates", "symbols")}
        old_comparable = ({k: old.get(k) for k in ("month", "dates", "symbols")}
                          if old else None)
        if comparable != old_comparable:
            path.write_text(json.dumps(
                {**comparable, "generated_colombo": generated},
                separators=(",", ":"), ensure_ascii=False))
        index.append({"month": month, "file": f"data/prices/{month}.json",
                      "dates": len(payload["dates"]),
                      "symbols": len(payload["symbols"])})
    (PRICES_DIR / "index.json").write_text(json.dumps(
        {"generated_colombo": generated, "months": index},
        indent=1, ensure_ascii=False))
    return index


def downsample(points, cap):
    if len(points) <= cap:
        return points
    step = (len(points) - 1) / (cap - 1)
    picked = [points[round(i * step)] for i in range(cap)]
    seen, out = set(), []
    for point in picked:
        if point[0] not in seen:
            seen.add(point[0])
            out.append(point)
    return out


def update_analytics(items, generated, from_raw):
    """Write data/analytics.json, data/prices/*.json. Tolerant throughout:
    any CSE failure keeps the previous files untouched."""
    summary = fetch_trade_summary(from_raw)
    rows = (summary or {}).get("reqTradeSummery") or []
    if not rows:
        print("analytics: no trade summary, keeping previous analytics")
        return
    symbols = {}
    trading_date = None
    for row in rows:
        symbol = row.get("symbol")
        if not symbol or not row.get("price"):
            continue
        symbols[symbol] = {
            "symbol": symbol,
            "ticker": symbol.split(".")[0],
            "name": title_company(row.get("name") or ""),
            "id": row.get("id"),
            "price": row.get("price"),
            "previous_close": row.get("previousClose"),
            "change": row.get("change"),
            "pct": row.get("percentageChange"),
            "open": row.get("open") or None,
            "high": row.get("high") or None,
            "low": row.get("low") or None,
            "volume": row.get("sharevolume"),
            "trades": row.get("tradevolume"),
            "turnover": row.get("turnover"),
            "market_cap": row.get("marketCap") or None,
        }
        if row.get("lastTradedTime"):
            day = datetime.fromtimestamp(
                row["lastTradedTime"] / 1000, tz=COLOMBO).strftime("%Y-%m-%d")
            trading_date = max(trading_date or day, day)
    if not trading_date:
        trading_date = datetime.now(COLOMBO).strftime("%Y-%m-%d")

    # Beta: only tickers on the current wire, cached, refreshed weekly.
    needed = {}
    for item in items:
        symbol = symbol_for_ticker(item.get("ticker"), symbols)
        if symbol:
            needed[symbol] = True
    previous = {}
    analytics_path = DATA_DIR / "analytics.json"
    if analytics_path.exists():
        try:
            previous = json.loads(analytics_path.read_text()).get("symbols", {})
        except Exception:
            previous = {}
    today = datetime.now(COLOMBO).date()
    for symbol in sorted(needed):
        old = previous.get(symbol) or {}
        beta, beta_asof = old.get("beta"), old.get("beta_asof")
        stale = True
        if beta is not None and beta_asof:
            try:
                stale = (today - datetime.strptime(
                    beta_asof, "%Y-%m-%d").date()).days >= 7
            except ValueError:
                stale = True
        if stale:
            value = beta_value(fetch_beta(symbol, from_raw))
            if value is not None:
                beta, beta_asof = value, today.isoformat()
        if beta is not None:
            symbols[symbol]["beta"] = beta
            symbols[symbol]["beta_asof"] = beta_asof

    analytics_path.write_text(json.dumps({
        "generated_colombo": generated,
        "trading_date": trading_date,
        "source": "Colombo Stock Exchange (cse.lk), unofficial public API, read-only",
        "count": len(symbols),
        "symbols": symbols,
    }, separators=(",", ":"), ensure_ascii=False))

    # Daily price archive: today for every symbol, never deleted.
    months = load_price_months()
    for symbol, row in symbols.items():
        merge_price_point(months, symbol, trading_date,
                          row["price"], row.get("volume"),
                          high=row.get("high"), low=row.get("low"),
                          open_price=row.get("open"))

    # Historical backfill via companyChartDataByStock period 5: about
    # 1 year of daily high/low/close/volume, verified 29 Dec 2026.
    # CSE publishes no open in this series, so open stays null for
    # backfilled days. Wire tickers first, then every symbol, max 40
    # per run. Attempts recorded so illiquid symbols retry weekly.
    backfilled = 0
    if not from_raw:
        state_path = PRICES_DIR / "backfill.json"
        attempts = {}
        if state_path.exists():
            try:
                attempts = json.loads(state_path.read_text()).get("attempts", {})
            except Exception:
                attempts = {}
        today_date = datetime.now(COLOMBO).date()
        queue = sorted(needed) + [sym for sym in sorted(symbols) if sym not in needed]
        for symbol in queue:
            if backfilled >= 40:
                break
            last_try = attempts.get(symbol)
            if last_try:
                try:
                    if (today_date - datetime.strptime(last_try, "%Y-%m-%d").date()).days < 7:
                        continue
                except ValueError:
                    pass
            stock_id = symbols[symbol].get("id")
            if not stock_id:
                continue
            attempts[symbol] = today_date.isoformat()
            try:
                payload = post_form("companyChartDataByStock",
                                    {"stockId": stock_id, "period": 5})
                time.sleep(0.4)
            except Exception as error:
                print(f"history {symbol}: failed: {error}")
                continue
            added = 0
            for point in payload.get("chartData") or []:
                if not point.get("t") or not point.get("p"):
                    continue
                date = datetime.fromtimestamp(
                    point["t"] / 1000, tz=COLOMBO).strftime("%Y-%m-%d")
                if date >= trading_date:
                    continue
                merge_price_point(months, symbol, date, point["p"],
                                  point.get("q"), overwrite=False,
                                  high=point.get("h"), low=point.get("l"),
                                  open_price=point.get("o"))
                added += 1
            backfilled += 1
            if added:
                print(f"history {symbol}: backfilled {added} daily points")
        PRICES_DIR.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps({
            "generated_colombo": generated,
            "attempts": attempts,
        }, indent=1, ensure_ascii=False))
    index = write_price_months(months, generated)

    # Intraday snapshots for the 1D chart, current trading day only.
    intraday_path = PRICES_DIR / "intraday.json"
    intraday = {"date": trading_date, "symbols": {}}
    if intraday_path.exists():
        try:
            old = json.loads(intraday_path.read_text())
            if old.get("date") == trading_date:
                intraday = old
        except Exception:
            pass
    now_time = datetime.now(COLOMBO).strftime("%H:%M")
    for symbol, row in symbols.items():
        points = intraday["symbols"].setdefault(symbol, [])
        if points and points[-1][0] == now_time:
            points[-1][1] = row["price"]
        elif not points or points[-1][1] != row["price"] or len(points) < 2:
            points.append([now_time, row["price"]])
        intraday["symbols"][symbol] = downsample(points, 60)
    # Seed wire tickers from CSE intraday trades (period 1) when thin.
    if not from_raw:
        for symbol in sorted(needed):
            if len(intraday["symbols"].get(symbol, [])) >= 5:
                continue
            stock_id = symbols[symbol].get("id")
            if not stock_id:
                continue
            try:
                payload = post_form("companyChartDataByStock",
                                    {"stockId": stock_id, "period": 1})
                time.sleep(0.4)
            except Exception as error:
                print(f"intraday {symbol}: failed: {error}")
                continue
            seeded = []
            for point in payload.get("chartData") or []:
                if not point.get("t") or not point.get("p"):
                    continue
                when = datetime.fromtimestamp(point["t"] / 1000, tz=COLOMBO)
                if when.strftime("%Y-%m-%d") == trading_date:
                    seeded.append([when.strftime("%H:%M"), point["p"]])
            if seeded:
                merged = {t: p for t, p in seeded}
                for t, p in intraday["symbols"].get(symbol, []):
                    merged[t] = p
                intraday["symbols"][symbol] = downsample(
                    sorted(merged.items()), 60)
    intraday["generated_colombo"] = generated
    intraday_path.write_text(json.dumps(
        intraday, separators=(",", ":"), ensure_ascii=False))
    print(f"analytics: {len(symbols)} symbols, trading date {trading_date}, "
          f"price months {len(index)}, backfilled {backfilled}")


if __name__ == "__main__":
    if "--help" in sys.argv or "-h" in sys.argv:
        print(__doc__)
    else:
        build()
