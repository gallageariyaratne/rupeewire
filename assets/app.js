"use strict";
const state = { announcements: [], companies: [], type: "All", query: "",
  archiveIndex: null, archiveCache: new Map(), archiveYear: "all",
  archiveMonth: "all", archiveQuery: "", archiveItems: [],
  analytics: null, aspiPct: null, priceIndex: null,
  priceMonths: new Map(), intraday: null };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Views and nav */
function showView(name) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + name));
  document.querySelectorAll(".mainnav a").forEach((a) => {
    const isActive = !a.dataset.noactive && a.dataset.view === name &&
      (name !== "wire" || (a.dataset.type || "All") === state.type);
    a.classList.toggle("active", isActive);
  });
  const isWire = name === "wire";
  $("#rail").style.display = isWire ? "" : "none";
  $("#latestCol").style.display = isWire ? "" : "none";
  $("#layout").classList.toggle("single", !isWire);
}
function route() {
  const name = (location.hash || "#wire").slice(1);
  if (name.startsWith("announcement/")) {
    renderReader(decodeURIComponent(name.slice("announcement/".length)));
    showView("reader");
    window.scrollTo({ top: 0 });
    return;
  }
  const view = ["wire", "companies", "archive", "submit", "about"].includes(name) ? name : "wire";
  showView(view);
  if (view === "archive") loadArchive();
}
window.addEventListener("hashchange", route);

document.querySelectorAll("[data-view]").forEach((a) =>
  a.addEventListener("click", () => {
    if (a.dataset.type !== undefined) {
      state.type = a.dataset.type;
      renderFilters(); renderWire();
    }
    showView(a.dataset.view);
  }));

/* Filters */
function renderFilters() {
  const types = ["All", ...new Set(state.announcements.map((a) => a.type))];
  if (state.type !== "All" && !types.includes(state.type)) types.push(state.type);
  $("#filters").innerHTML = types.map((t) =>
    `<button class="chip${t === state.type ? " active" : ""}" data-type="${esc(t)}">${esc(t)}</button>`
  ).join("");
  document.querySelectorAll(".chip").forEach((chip) =>
    chip.addEventListener("click", () => {
      state.type = chip.dataset.type; renderFilters(); renderWire(); showView("wire");
    }));
}

function matches(a) {
  if (state.type !== "All" && a.type !== state.type) return false;
  const q = state.query.trim().toLowerCase();
  if (!q) return true;
  return [a.ticker, a.company, a.headline, a.category_raw]
    .some((f) => (f || "").toLowerCase().includes(q));
}

function setTickerQuery(ticker) {
  state.query = ticker; $("#search").value = ticker;
  state.type = "All"; renderFilters(); renderWire();
  location.hash = "#wire"; showView("wire"); window.scrollTo({ top: 0 });
}

/* Story images: sector illustration by company keywords, Colombo fallback.
   Generated illustrations, captioned honestly on the lead story. */
const STORY_IMAGES = [
  { match: /plantation|tea|rubber|agri|foods|farms|estates/i,
    src: "assets/img/plantations-tea.jpg",
    alt: "Tea plantation hills in Sri Lanka" },
  { match: /bank|finance|financial|capital|leasing|insurance|credit|merchant|securities/i,
    src: "assets/img/banking-finance.jpg",
    alt: "Modern bank headquarters interior" },
  { match: /port|shipping|logistics|hotel|tourism|leisure|resorts|airlines/i,
    src: "assets/img/port-logistics.jpg",
    alt: "Container terminal at Colombo port" },
];
const FALLBACK_IMAGE = {
  src: "assets/img/colombo-financial-district.jpg",
  alt: "Colombo financial district and twin towers by the ocean",
};
function storyImage(a) {
  const text = `${a.company || ""} ${a.headline || ""}`;
  return STORY_IMAGES.find((img) => img.match.test(text)) || FALLBACK_IMAGE;
}

/* Wire */
function renderWire() {
  const list = state.announcements.filter(matches);
  $("#wireHeading").textContent = state.type === "All"
    ? "Latest CSE announcements" : state.type;
  $("#wireList").innerHTML = list.map((a, i) => {
    const img = i === 0 ? FALLBACK_IMAGE : storyImage(a);
    const panel = i < 20 ? analyticsPanelHTML(a) : "";
    const figure = i === 0
      ? `<figure class="lead-figure">
           <img src="${img.src}" alt="${esc(img.alt)}" width="1200" height="675" fetchpriority="high">
           <figcaption>Colombo's financial district. RupeeWire illustration.</figcaption>
         </figure>`
      : i < 8 && !panel
        ? `<img class="story-thumb" src="${img.src}" alt="${esc(img.alt)}" width="1200" height="675" loading="lazy">`
        : "";
    return `
    <article class="story${i === 0 ? " lead" : ""}${i > 0 && i < 8 && !panel ? " has-thumb" : ""}${panel ? " has-panel" : ""}">
      <div class="story-main">
      ${i > 0 ? figure : ""}
      <div class="kicker">${esc(a.type)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
      <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
      ${i === 0 ? figure : ""}
      <p class="byline">${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; <a href="#wire" class="ticker-link" data-ticker="${esc(a.ticker)}">${esc(a.ticker)}</a>` : ""}
        ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
      <p class="summary">${esc(a.summary)}</p>
      <p class="read-full"><a href="#announcement/${encodeURIComponent(a.id)}">Read the full announcement</a></p>
      </div>
      ${panel}
    </article>`;
  }).join("");
  $("#wireEmpty").hidden = list.length > 0;
  /* Left column: timestamped latest list, same filtered feed */
  $("#latestList").innerHTML = list.slice(0, 14).map((a) => {
    const when = (a.published_colombo || a.date || "").replace(" Colombo time", "");
    const parts = when.split(", ");
    const time = parts.length > 1 ? parts[1] : when;
    const day = parts.length > 1 ? parts[0] : "";
    return `<li>
      <span class="latest-time">${esc(day)} ${esc(time)}${a.ticker ? `<span class="lt-ticker">${esc(a.ticker)}</span>` : ""}</span>
      <a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a>
    </li>`;
  }).join("");
  document.querySelectorAll(".ticker-link").forEach((b) =>
    b.addEventListener("click", (e) => { e.preventDefault(); setTickerQuery(b.dataset.ticker); }));
}

/* Reader: the full announcement, on RupeeWire. Documents are the
   company's own PDFs from the CSE filing, embedded in the page. */
function fmtSize(bytes) {
  if (!bytes) return "";
  return bytes > 1048576
    ? ` (${(bytes / 1048576).toFixed(1)} MB)`
    : ` (${Math.max(1, Math.round(bytes / 1024))} KB)`;
}
async function findAnnouncement(id) {
  const current = state.announcements.find((x) => x.id === id);
  if (current) return current;
  const index = await loadArchiveIndex();
  if (!index) return null;
  const located = (index.months || []).find((m) => (m.ids || []).includes(id));
  const months = located ? [located.month]
    : (index.months || []).map((m) => m.month);
  for (const month of months) {
    const items = await loadArchiveMonth(month);
    const found = items.find((x) => x.id === id);
    if (found) return found;
  }
  return null;
}
async function renderReader(id) {
  const body = $("#readerBody");
  body.innerHTML = `<p class="lede">Loading announcement...</p>`;
  const a = await findAnnouncement(id);
  if ((location.hash || "") !== `#announcement/${encodeURIComponent(id)}`) return;
  if (!a) {
    body.innerHTML = `<h2>Announcement not found</h2>`;
    return;
  }
  document.title = `${a.headline} | RupeeWire`;
  const docs = a.documents || (a.document_url
    ? [{ name: "Announcement document", url: a.document_url }] : []);
  const details = (a.details || []).filter((d) => d.label && d.value);
  body.innerHTML = `
    <div class="kicker">${esc(a.type)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
    <h2 class="reader-headline">${esc(a.headline)}</h2>
    <p class="byline">${a.logo_url ? `<img class="reader-logo" src="${esc(a.logo_url)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      ${esc(a.published_colombo || a.date || "")}
      ${a.ticker ? `&middot; <a href="#wire" class="ticker-link" data-ticker="${esc(a.ticker)}">${esc(a.ticker)}</a>` : ""}
      ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
    <p class="lede">${esc(a.summary)}</p>
    ${analyticsPanelHTML(a) ? `<div class="reader-panel">${analyticsPanelHTML(a)}</div>` : ""}
    ${details.length ? `<h3>Announcement details</h3>
    <table class="details-table"><tbody>
      ${details.map((d) => `<tr><th scope="row">${esc(d.label)}</th><td>${esc(d.value)}</td></tr>`).join("")}
    </tbody></table>` : ""}
    ${docs.length ? `<h3>Full announcement</h3>
    <div class="doc-frame"><iframe src="${esc(docs[0].url)}" title="Full announcement document from ${esc(a.company || "the company")}" loading="lazy"></iframe></div>
    <ul class="doc-list">
      ${docs.map((d) => `<li><a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)}</a>${esc(fmtSize(d.size))}</li>`).join("")}
    </ul>` : ""}`;
  body.querySelectorAll(".ticker-link").forEach((b) =>
    b.addEventListener("click", (e) => { e.preventDefault(); setTickerQuery(b.dataset.ticker); }));
}


/* Archive: permanent monthly files under data/archive/. */
async function loadArchiveIndex() {
  if (state.archiveIndex) return state.archiveIndex;
  try {
    const r = await fetch("data/archive/index.json");
    if (!r.ok) return null;
    state.archiveIndex = await r.json();
    return state.archiveIndex;
  } catch (e) { return null; }
}
async function loadArchiveMonth(month) {
  if (state.archiveCache.has(month)) return state.archiveCache.get(month);
  try {
    const r = await fetch(`data/archive/${month}.json`);
    if (!r.ok) return [];
    const data = await r.json();
    const items = data.announcements || [];
    state.archiveCache.set(month, items);
    return items;
  } catch (e) { return []; }
}
function archiveMonthsForYear() {
  const months = (state.archiveIndex && state.archiveIndex.months) || [];
  return state.archiveYear === "all" ? months
    : months.filter((m) => String(m.year) === state.archiveYear);
}
function renderArchiveControls() {
  const index = state.archiveIndex;
  if (!index) return;
  $("#archiveYear").innerHTML =
    `<option value="all">All years (${index.total})</option>` +
    (index.years || []).map((y) =>
      `<option value="${y.year}">${y.year} (${y.count})</option>`).join("");
  $("#archiveYear").value = state.archiveYear;
  const months = archiveMonthsForYear();
  const monthTotal = months.reduce((sum, m) => sum + m.count, 0);
  $("#archiveMonth").innerHTML =
    `<option value="all">All months (${monthTotal})</option>` +
    months.map((m) =>
      `<option value="${m.month}">${esc(m.label)} (${m.count})</option>`).join("");
  if (!months.some((m) => m.month === state.archiveMonth)) state.archiveMonth = "all";
  $("#archiveMonth").value = state.archiveMonth;
}
async function refreshArchiveItems() {
  const months = state.archiveMonth === "all"
    ? archiveMonthsForYear().map((m) => m.month)
    : [state.archiveMonth];
  const groups = await Promise.all(months.map(loadArchiveMonth));
  const byId = new Map();
  groups.flat().forEach((a) => byId.set(a.id, a));
  state.archiveItems = [...byId.values()].sort((a, b) =>
    String(b.published_iso || b.date || "").localeCompare(
      String(a.published_iso || a.date || "")));
  renderArchiveList();
}
function renderArchiveList() {
  const q = state.archiveQuery.trim().toLowerCase();
  const list = state.archiveItems.filter((a) => !q ||
    [a.headline, a.company, a.ticker].some((f) =>
      (f || "").toLowerCase().includes(q)));
  $("#archiveCount").textContent =
    `${list.length} announcement${list.length === 1 ? "" : "s"}`;
  $("#archiveList").innerHTML = list.map((a) => `
    <article class="archive-story">
      <div class="kicker">${esc(a.type)}</div>
      <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
      <p class="byline">${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; ${esc(a.ticker)}` : ""}
        ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
      <p class="summary">${esc(a.summary)}</p>
    </article>`).join("");
  $("#archiveEmpty").hidden = list.length > 0;
}
async function loadArchive() {
  const index = await loadArchiveIndex();
  if (!index) {
    $("#archiveCount").textContent = "";
    $("#archiveList").innerHTML = "";
    $("#archiveEmpty").hidden = false;
    return;
  }
  if (!state.archiveLoaded) {
    state.archiveLoaded = true;
    const latest = (index.years || [])[0];
    if (latest) state.archiveYear = String(latest.year);
  }
  renderArchiveControls();
  await refreshArchiveItems();
}

/* Right rail */
function renderRail() {
  const byTicker = {};
  state.announcements.forEach((a) => {
    if (!a.ticker) return;
    byTicker[a.ticker] = byTicker[a.ticker] || { count: 0, company: a.company || "" };
    byTicker[a.ticker].count += 1;
  });
  const top = Object.entries(byTicker).sort((x, y) => y[1].count - x[1].count).slice(0, 5);
  $("#mostActive").innerHTML = top.map(([ticker, info], i) => `
    <li><span class="rank">${i + 1}</span>
      <span><button data-ticker="${esc(ticker)}"><strong>${esc(ticker)}</strong></button>
      <span class="co-name">${esc(info.company)}</span></span>
      <span class="count">${info.count} announcement${info.count === 1 ? "" : "s"}</span></li>`).join("");

  const byType = {};
  state.announcements.forEach((a) => { byType[a.type] = (byType[a.type] || 0) + 1; });
  $("#typeList").innerHTML = Object.entries(byType)
    .sort((x, y) => y[1] - x[1])
    .map(([type, count]) => `
      <li><button data-type="${esc(type)}">${esc(type)}</button>
        <span class="count">${count}</span></li>`).join("");

  document.querySelectorAll("#mostActive button").forEach((b) =>
    b.addEventListener("click", () => setTickerQuery(b.dataset.ticker)));
  document.querySelectorAll("#typeList button").forEach((b) =>
    b.addEventListener("click", () => {
      state.type = b.dataset.type; renderFilters(); renderWire(); showView("wire");
      window.scrollTo({ top: 0 });
    }));
}

/* Companies */
function renderCompanies() {
  const q = $("#companySearch").value.trim().toLowerCase();
  const counts = {};
  state.announcements.forEach((a) => { if (a.ticker) counts[a.ticker] = (counts[a.ticker] || 0) + 1; });
  const list = state.companies.filter((c) =>
    !q || c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  $("#companyMeta").textContent = `${list.length} of ${state.companies.length} security codes`;
  $("#companyList").innerHTML = list.map((c) => `
    <button class="company" data-ticker="${esc(c.ticker)}">
      <span class="t">${esc(c.ticker)}</span><span class="n">${esc(c.name)}</span>
      <span class="c">${counts[c.ticker] ? counts[c.ticker] + " on wire" : ""}</span>
    </button>`).join("");
  document.querySelectorAll(".company").forEach((b) =>
    b.addEventListener("click", () => setTickerQuery(b.dataset.ticker)));
}

/* Market strip: live index values from data/market.json when present */
function fmtIndex(idx) {
  const value = Number(idx.value).toLocaleString("en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const change = Number(idx.change);
  const pct = Number(idx.change_percent);
  const cls = change > 0 ? "up" : change < 0 ? "down" : "";
  const arrow = change > 0 ? "\u25B2" : change < 0 ? "\u25BC" : "";
  const sign = change > 0 ? "+" : "";
  return `${value} <span class="${cls}">${arrow} ${sign}${change.toFixed(2)} (${sign}${pct.toFixed(2)}%)</span>`;
}
async function loadMarket() {
  try {
    const r = await fetch("data/market.json");
    if (!r.ok) return;
    const market = await r.json();
    const byName = {};
    (market.indices || []).forEach((i) => { byName[i.name] = i; });
    if (byName["ASPI"]) {
      state.aspiPct = byName["ASPI"].change_percent;
      $("#aspiValue").innerHTML = fmtIndex(byName["ASPI"]);
      $("#aspiValue").classList.remove("strip-note");
      $("#aspiValue").title = `ASPI at ${byName["ASPI"].timestamp_colombo}, source Colombo Stock Exchange`;
    }
    if (byName["S&P SL20"]) {
      $("#snpValue").innerHTML = fmtIndex(byName["S&P SL20"]);
      $("#snpValue").classList.remove("strip-note");
      $("#snpValue").title = `S&P SL20 at ${byName["S&P SL20"].timestamp_colombo}, source Colombo Stock Exchange`;
    }
  } catch (e) { /* keep the live at launch fallback labels */ }
}


/* Ticker analytics: stats panel beside each announcement.
   Data: data/analytics.json (trade summary), data/prices/ (daily archive
   plus intraday). Numbers only, no commentary. */
const RANGES = ["1D", "1W", "1M", "3M", "1Y", "5Y", "ALL"];
const RANGE_DAYS = { "1W": 7, "1M": 31, "3M": 92, "1Y": 366, "5Y": 1827 };
function fmtPct(v, digits) {
  if (v === null || v === undefined || isNaN(v)) return "";
  return `${v > 0 ? "+" : ""}${Number(v).toFixed(digits === undefined ? 2 : digits)}%`;
}
function fmtPrice(v) {
  return Number(v).toLocaleString("en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtInt(v) {
  return v === null || v === undefined ? "" : Math.round(v).toLocaleString("en-US");
}
function fmtLkr(v) {
  if (!v) return "";
  if (v >= 1e9) return `LKR ${(v / 1e9).toFixed(1)}bn`;
  if (v >= 1e6) return `LKR ${(v / 1e6).toFixed(1)}m`;
  return `LKR ${fmtInt(v)}`;
}
function symbolForAnnouncement(a) {
  const symbols = (state.analytics && state.analytics.symbols) || {};
  if (!a.ticker) return null;
  if (symbols[a.ticker]) return { symbol: a.ticker, parent: false };
  const base = a.ticker.split(".")[0];
  const isClass = a.ticker.includes(".");
  for (const suffix of [".N0000", ".X0000"]) {
    if (symbols[base + suffix]) {
      return { symbol: base + suffix, parent: isClass };
    }
  }
  const matches = Object.keys(symbols)
    .filter((s) => s.split(".")[0] === base).sort();
  return matches.length ? { symbol: matches[0], parent: isClass } : null;
}
function dailySeries(symbol) {
  const points = [];
  [...state.priceMonths.values()].forEach((payload) => {
    const series = (payload.symbols || {})[symbol] || [];
    (payload.dates || []).forEach((date, i) => {
      if (series[i]) points.push({ date, close: series[i][0], vol: series[i][1] });
    });
  });
  return points.sort((x, y) => x.date.localeCompare(y.date));
}
function seriesForRange(symbol, range) {
  if (range === "1D") {
    const intra = state.intraday && state.intraday.symbols
      ? state.intraday.symbols[symbol] || [] : [];
    let points = intra.map(([time, price]) => ({ label: time, value: price, date: state.intraday.date }));
    if (points.length < 2) {
      const row = state.analytics.symbols[symbol];
      points = [];
      if (row.previous_close) points.push({ label: "Prev close", value: row.previous_close });
      points.push({ label: "Now", value: row.price });
    }
    return { points, since: null };
  }
  const daily = dailySeries(symbol);
  if (!daily.length) return { points: [], since: null };
  const latest = daily[daily.length - 1].date;
  let filtered = daily;
  let since = null;
  if (range !== "ALL") {
    const cutoff = new Date(latest + "T00:00:00Z");
    cutoff.setUTCDate(cutoff.getUTCDate() - RANGE_DAYS[range]);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    filtered = daily.filter((p) => p.date >= cutoffStr);
    if (daily[0].date > cutoffStr) since = daily[0].date;
  } else if (daily.length) {
    since = daily[0].date;
  }
  return {
    points: filtered.map((p) => ({ label: p.date, value: p.close, date: p.date })),
    since,
  };
}
function smoothPath(xy) {
  if (xy.length < 2) return "";
  let d = `M${xy[0][0].toFixed(1)},${xy[0][1].toFixed(1)}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const a = xy[Math.max(0, i - 1)], b = xy[i], c = xy[i + 1],
      e = xy[Math.min(xy.length - 1, i + 2)];
    d += ` C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)},${(b[1] + (c[1] - a[1]) / 6).toFixed(1)}` +
      ` ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)},${(c[1] - (e[1] - b[1]) / 6).toFixed(1)}` +
      ` ${c[0].toFixed(1)},${c[1].toFixed(1)}`;
  }
  return d;
}
function axisDate(label, range) {
  if (range === "1D" || !/^\d{4}-\d{2}-\d{2}$/.test(label)) return label;
  const d = new Date(label + "T00:00:00Z");
  if (range === "5Y" || range === "ALL") return String(d.getUTCFullYear());
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
function chartSVG(points, range, filingDate) {
  if (points.length < 2) return "";
  const W = 320, H = 150, L = 38, R = 314, T = 12, B = 122;
  const values = points.map((p) => p.value);
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo) * 0.12 || hi * 0.02 || 1;
  lo -= pad; hi += pad;
  const xy = points.map((p, i) => [
    L + i * ((R - L) / (points.length - 1)),
    B - ((p.value - lo) / (hi - lo)) * (B - T),
  ]);
  const up = values[values.length - 1] >= values[0];
  const color = up ? "#0a7d33" : "#c0392b";
  const path = smoothPath(xy);
  let dot = "";
  if (filingDate) {
    let best = -1, bestDiff = Infinity;
    points.forEach((p, i) => {
      if (!p.date) return;
      const diff = Math.abs(new Date(p.date) - new Date(filingDate));
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    });
    const inRange = best >= 0 && points[0].date && points[points.length - 1].date &&
      filingDate >= points[0].date && filingDate <= points[points.length - 1].date;
    if (inRange) {
      dot = `<circle cx="${xy[best][0].toFixed(1)}" cy="${xy[best][1].toFixed(1)}" r="4" fill="#9e1b1b"><title>Filing ${esc(filingDate)}</title></circle>`;
    }
  }
  const mid = points[Math.floor((points.length - 1) / 2)];
  const fmtAxis = (v) => v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1);
  return `<svg class="analytics-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Price chart ${esc(range)}">
    <line x1="${L}" y1="${T}" x2="${L}" y2="${B}" stroke="#e5e5e5"/>
    <line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#e5e5e5"/>
    <line x1="${L}" y1="${(T + B) / 2}" x2="${R}" y2="${(T + B) / 2}" stroke="#e5e5e5" stroke-dasharray="2 3"/>
    <text x="${L - 4}" y="${T + 4}" text-anchor="end">${fmtAxis(hi)}</text>
    <text x="${L - 4}" y="${(T + B) / 2 + 4}" text-anchor="end">${fmtAxis((hi + lo) / 2)}</text>
    <text x="${L - 4}" y="${B + 4}" text-anchor="end">${fmtAxis(lo)}</text>
    <text x="${L}" y="${H - 8}">${esc(axisDate(points[0].label, range))}</text>
    <text x="${(L + R) / 2}" y="${H - 8}" text-anchor="middle">${esc(axisDate(mid.label, range))}</text>
    <text x="${R}" y="${H - 8}" text-anchor="end">${esc(axisDate(points[points.length - 1].label, range))}</text>
    <path d="${path} L${R},${B} L${L},${B} Z" fill="${color}" opacity="0.10"/>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>
    ${dot}
  </svg>`;
}
function rangeChangeLine(points, range, since) {
  if (points.length < 2) return "";
  const first = points[0].value, last = points[points.length - 1].value;
  const diff = last - first;
  const pct = first ? (diff / first) * 100 : 0;
  const cls = diff > 0 ? "up" : diff < 0 ? "down" : "";
  const label = { "1D": "today", "1W": "past week", "1M": "past month",
    "3M": "past 3 months", "1Y": "past year", "5Y": "past 5 years",
    "ALL": "all time" }[range];
  const sinceText = since
    ? `, since ${new Date(since + "T00:00:00Z").toLocaleDateString("en-GB",
        { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
    : "";
  return `<div class="analytics-change ${cls}">${diff > 0 ? "+" : ""}${fmtPrice(diff)} (${fmtPct(pct)}) ${label}${sinceText}</div>`;
}
function chartBlockHTML(symbol, range, filingDate) {
  const { points, since } = seriesForRange(symbol, range);
  return rangeChangeLine(points, range, since) +
    chartSVG(points, range, filingDate);
}
function volumeMultiple(symbol, row) {
  const daily = dailySeries(symbol).filter((p) => p.vol);
  const prior = daily.slice(0, -1).slice(-20);
  if (prior.length < 5 || !row.volume) return null;
  const avg = prior.reduce((s, p) => s + p.vol, 0) / prior.length;
  return avg ? row.volume / avg : null;
}
function reactionLine(a, symbol, row) {
  const filingDate = (a.published_iso || "").slice(0, 10);
  if (!filingDate) return "";
  const daily = dailySeries(symbol);
  if (!daily.length) return "";
  const latestDate = daily[daily.length - 1].date;
  let base = null;
  if (filingDate < latestDate) {
    const before = daily.filter((p) => p.date <= filingDate);
    if (before.length) base = before[before.length - 1].close;
  } else if (filingDate === latestDate && state.intraday &&
             state.intraday.date === filingDate) {
    const filingTime = (a.published_iso || "").slice(11, 16);
    const points = (state.intraday.symbols || {})[symbol] || [];
    const at = points.find(([time]) => time >= filingTime);
    if (at) base = at[1];
  }
  if (!base) return "";
  const pct = ((row.price - base) / base) * 100;
  const cls = pct > 0 ? "up" : pct < 0 ? "down" : "";
  return `<div class="analytics-react"><strong>Since filing:</strong> <span class="${cls}">${fmtPct(pct)}</span></div>`;
}
function fingerprintLine(a, symbol) {
  const daily = dailySeries(symbol);
  if (daily.length < 6) return "";
  const byDate = new Map(daily.map((p, i) => [p.date, i]));
  const moves = [];
  state.announcements.forEach((other) => {
    if (other.ticker !== a.ticker || other.type !== a.type) return;
    const date = (other.published_iso || "").slice(0, 10);
    let idx = byDate.get(date);
    if (idx === undefined) {
      const before = daily.filter((p) => p.date <= date);
      if (!before.length) return;
      idx = daily.indexOf(before[before.length - 1]);
    }
    if (idx + 5 < daily.length && daily[idx].close) {
      moves.push(((daily[idx + 5].close - daily[idx].close) / daily[idx].close) * 100);
    }
  });
  if (moves.length < 3) return "";
  moves.sort((x, y) => x - y);
  const median = moves[Math.floor(moves.length / 2)];
  const cls = median > 0 ? "up" : median < 0 ? "down" : "";
  return `<div class="analytics-react"><strong>Last ${moves.length} ${esc(a.type.toLowerCase())}:</strong> median <span class="${cls}">${fmtPct(median)}</span> in 5 trading days</div>`;
}
function analyticsPanelHTML(a) {
  const found = symbolForAnnouncement(a);
  if (!found || !state.analytics) return "";
  const row = state.analytics.symbols[found.symbol];
  if (!row) return "";
  const filingDate = (a.published_iso || "").slice(0, 10);
  const displayTicker = found.symbol.replace(/\.N0000$/, ".N").replace(/\.X0000$/, ".X");
  const pctCls = row.pct > 0 ? "up" : row.pct < 0 ? "down" : "";
  const mult = volumeMultiple(found.symbol, row);
  const rows = [];
  if (state.aspiPct !== null && state.aspiPct !== undefined && row.pct !== null) {
    const rel = row.pct - state.aspiPct;
    rows.push(["vs ASPI", `${rel > 0 ? "+" : ""}${rel.toFixed(1)} pts`]);
  }
  if (row.volume) rows.push(["Volume", fmtInt(row.volume) + (mult ? `, ${mult.toFixed(1)}x avg` : "")]);
  if (row.turnover) rows.push(["Turnover", fmtLkr(row.turnover)]);
  if (row.market_cap) rows.push(["Market cap", fmtLkr(row.market_cap)]);
  if (row.beta !== undefined && row.beta !== null) rows.push(["Beta", Number(row.beta).toFixed(2)]);
  return `<aside class="analytics-panel" data-symbol="${esc(found.symbol)}" data-filing="${esc(filingDate)}">
    <div class="analytics-tick">${esc(displayTicker)}${found.parent ? ' <span class="analytics-parent">parent</span>' : ""}</div>
    <div class="analytics-price">${fmtPrice(row.price)} <span class="${pctCls}">${fmtPct(row.pct)}</span></div>
    <div class="analytics-chart">${chartBlockHTML(found.symbol, "1M", filingDate)}</div>
    <div class="analytics-ranges">${RANGES.map((r) =>
      `<button type="button" class="range-btn${r === "1M" ? " on" : ""}" data-range="${r}">${r}</button>`).join("")}</div>
    <div class="analytics-rows">${rows.map(([k, v]) =>
      `<div class="analytics-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
    ${reactionLine(a, found.symbol, row)}
    ${fingerprintLine(a, found.symbol)}
  </aside>`;
}
async function loadPriceMonth(month) {
  if (state.priceMonths.has(month)) return;
  try {
    const r = await fetch(`data/prices/${month}.json`);
    if (r.ok) state.priceMonths.set(month, await r.json());
  } catch (e) { /* chart shows what is loaded */ }
}
async function ensureMonthsForRange(range) {
  if (!state.priceIndex || range === "1D") return;
  const months = (state.priceIndex.months || []).map((m) => m.month).sort();
  let wanted = months;
  if (range !== "ALL" && range !== "5Y") {
    const count = { "1W": 1, "1M": 2, "3M": 4, "1Y": 13 }[range] || 2;
    wanted = months.slice(-count);
  }
  await Promise.all(wanted.map(loadPriceMonth));
}
document.addEventListener("click", async (e) => {
  const btn = e.target.closest(".range-btn");
  if (!btn) return;
  const panel = btn.closest(".analytics-panel");
  if (!panel) return;
  panel.querySelectorAll(".range-btn").forEach((b) =>
    b.classList.toggle("on", b === btn));
  await ensureMonthsForRange(btn.dataset.range);
  panel.querySelector(".analytics-chart").innerHTML =
    chartBlockHTML(panel.dataset.symbol, btn.dataset.range, panel.dataset.filing);
});
async function loadAnalytics() {
  try {
    const [analytics, index, intraday] = await Promise.all([
      fetch("data/analytics.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/prices/index.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/prices/intraday.json").then((r) => (r.ok ? r.json() : null)),
    ]);
    state.analytics = analytics;
    state.priceIndex = index;
    state.intraday = intraday;
    const months = ((index && index.months) || []).map((m) => m.month).sort();
    await Promise.all(months.slice(-2).map(loadPriceMonth));
  } catch (e) { /* panels simply do not render */ }
}

/* Load */
async function load() {
  $("#todayLine").textContent = new Date().toLocaleDateString("en-GB",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Colombo" }) + ", Colombo";
  try {
    const [ann, comp] = await Promise.all([
      fetch("data/announcements.json").then((r) => r.json()),
      fetch("data/companies.json").then((r) => r.json()),
    ]);
    await Promise.all([loadAnalytics(), loadMarket()]);
    state.announcements = ann.announcements;
    state.companies = comp.companies;
    $("#stripCount").textContent = `${ann.count} in current feed`;
    $("#stripCompanies").textContent = `${comp.companies.length} security codes`;
    renderFilters(); renderWire(); renderRail(); renderCompanies();
  } catch (e) {
    $("#wireList").innerHTML =
      "<p class=\"empty\">Could not load the wire. Please try again shortly.</p>";
  }
  route();
}
$("#search").addEventListener("input", (e) => {
  state.query = e.target.value;
  if (e.target.value.trim()) { location.hash = "#wire"; showView("wire"); }
  renderWire();
});
$("#companySearch").addEventListener("input", renderCompanies);
$("#subscribeBtn").addEventListener("click", () => {
  setTimeout(() => $("#briefingBox").scrollIntoView({ behavior: "smooth", block: "center" }), 50);
});
$("#archiveYear").addEventListener("change", async (e) => {
  state.archiveYear = e.target.value;
  state.archiveMonth = "all";
  renderArchiveControls();
  await refreshArchiveItems();
});
$("#archiveMonth").addEventListener("change", async (e) => {
  state.archiveMonth = e.target.value;
  await refreshArchiveItems();
});
$("#archiveSearch").addEventListener("input", (e) => {
  state.archiveQuery = e.target.value;
  renderArchiveList();
});
load();
