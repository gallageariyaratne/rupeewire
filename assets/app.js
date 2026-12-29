"use strict";
const state = { announcements: [], companies: [], type: "All", query: "",
  archiveIndex: null, archiveCache: new Map(), archiveYear: "all",
  archiveMonth: "all", archiveQuery: "", archiveItems: [],
  analytics: null, aspiPct: null, priceIndex: null,
  priceMonths: new Map(), intraday: null, indexHistory: null,
  allArchive: null, advancedChart: null, disclosureSort: { key: 'beforeOpen', dir: -1 } };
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
  if (name.startsWith("company/")) {
    showView("company");
    renderCompany(decodeURIComponent(name.slice("company/".length)));
    window.scrollTo({ top: 0 });
    return;
  }
  if (name === "daily" || name.startsWith("daily/")) {
    showView("daily");
    renderDaily(name.startsWith("daily/") ? decodeURIComponent(name.slice(6)) : null);
    window.scrollTo({ top: 0 });
    return;
  }
  const view = ["wire", "companies", "archive", "submit", "about",
    "disclosure", "scoreboard", "methodology"].includes(name) ? name : "wire";
  showView(view);
  if (view === "archive") loadArchive();
  if (view === "disclosure") renderDisclosure();
  if (view === "scoreboard") renderScoreboard();
  window.scrollTo({ top: 0 });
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
      <div class="kicker">${esc(a.type)}${ruleTagHTML(a)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
      <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
      ${i === 0 ? figure : ""}
      <p class="byline">${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; <a href="#company/${encodeURIComponent(baseTicker(a.ticker))}" class="ticker-link">${esc(a.ticker)}</a>` : ""}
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
    <div class="kicker">${esc(a.type)}${ruleTagHTML(a)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
    <h2 class="reader-headline">${esc(a.headline)}</h2>
    <p class="byline">${a.logo_url ? `<img class="reader-logo" src="${esc(a.logo_url)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      ${esc(a.published_colombo || a.date || "")}
      ${a.ticker ? `&middot; <a href="#company/${encodeURIComponent(baseTicker(a.ticker))}" class="ticker-link">${esc(a.ticker)}</a>` : ""}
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
      <div class="kicker">${esc(a.type)}${ruleTagHTML(a)}</div>
      <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
      <p class="byline">${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; <a href="#company/${encodeURIComponent(baseTicker(a.ticker))}">${esc(a.ticker)}</a>` : ""}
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
    b.addEventListener("click", () => { location.hash = "#company/" + encodeURIComponent(b.dataset.ticker); }));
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
      if (series[i]) points.push({ date, close: series[i][0], vol: series[i][1], high: series[i][2], low: series[i][3], open: series[i][4] });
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
function median(values) {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
}
function volumeMultiple(symbol, row) {
  const daily = dailySeries(symbol).filter((p) => p.vol);
  const prior = daily.slice(0, -1).slice(-20);
  if (prior.length < 5 || !row.volume) return null;
  const avg = median(prior.map((p) => p.vol));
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
    <div class="analytics-tick"><a href="#company/${encodeURIComponent(baseTicker(found.symbol))}">${esc(displayTicker)}</a>${found.parent ? ' <span class="analytics-parent">parent</span>' : ""}</div>
    <div class="analytics-price">${fmtPrice(row.price)} <span class="${pctCls}">${fmtPct(row.pct)}</span></div>
    <div class="analytics-chart">${chartBlockHTML(found.symbol, "1M", filingDate)}</div>
    <div class="analytics-ranges">${RANGES.map((r) =>
      `<button type="button" class="range-btn${r === "1M" ? " on" : ""}" data-range="${r}">${r}</button>`).join("")}</div>
    <div class="analytics-rows">${rows.map(([k, v]) =>
      `<div class="analytics-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
    <div class="analytics-advanced"><a href="#company/${encodeURIComponent(baseTicker(found.symbol))}">Advanced chart &rarr;</a></div>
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
    const [analytics, index, intraday, indexHistory] = await Promise.all([
      fetch("data/analytics.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/prices/index.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/prices/intraday.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/prices/index-history.json").then((r) => (r.ok ? r.json() : null)),
    ]);
    state.indexHistory = indexHistory;
    state.analytics = analytics;
    state.priceIndex = index;
    state.intraday = intraday;
    const months = ((index && index.months) || []).map((m) => m.month).sort();
    await Promise.all(months.slice(-2).map(loadPriceMonth));
  } catch (e) { /* panels simply do not render */ }
}


/* Race features: scoreboard, company pages, daily update, disclosure
   scoreboard, trend cards. Statistics only, from archive and market data. */
function baseTicker(ticker) {
  return String(ticker || "").split(".")[0].toUpperCase();
}
function ruleTag(a) {
  const text = `${a.category_raw || ""} ${a.headline || ""} ${a.remarks || ""}`;
  if (/correction|amended|revised|erratum/i.test(text)) return "Correction";
  if (/trading halt|trading suspended|halt/i.test(text) || a.type === "Trading Halts") return "Trading halt";
  const time = (a.published_iso || "").slice(11, 16);
  if (time && time > "14:30") return "After close";
  if (time && time < "09:30") return "Before open";
  return "";
}
function ruleTagHTML(a) {
  const tag = ruleTag(a);
  return tag ? ` <span class="rule-tag">${esc(tag)}</span>` : "";
}
async function loadAllArchive() {
  if (state.allArchive) return state.allArchive;
  const index = await loadArchiveIndex();
  const months = ((index && index.months) || []).map((m) => m.month);
  const groups = await Promise.all(months.map(loadArchiveMonth));
  const byId = new Map();
  groups.flat().forEach((a) => byId.set(a.id, a));
  state.announcements.forEach((a) => byId.set(a.id, a));
  state.allArchive = [...byId.values()].sort((a, b) =>
    String(b.published_iso || "").localeCompare(String(a.published_iso || "")));
  return state.allArchive;
}
function filingMinutes(a) {
  const time = (a.published_iso || "").slice(11, 16);
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
function disclosureStats(items) {
  const timed = items.filter((a) => filingMinutes(a) !== null);
  const n = timed.length;
  const pct = (count) => (n ? (count / n) * 100 : 0);
  const minutes = timed.map(filingMinutes).sort((x, y) => x - y);
  const median = n ? minutes[Math.floor(n / 2)] : null;
  return {
    count: items.length,
    beforeOpen: pct(timed.filter((a) => filingMinutes(a) < 570).length),
    afterClose: pct(timed.filter((a) => filingMinutes(a) > 870).length),
    fridayAfterClose: pct(timed.filter((a) => {
      const d = new Date((a.published_iso || "").slice(0, 10) + "T00:00:00Z");
      return d.getUTCDay() === 5 && filingMinutes(a) > 870;
    }).length),
    corrections: items.filter((a) => ruleTag(a) === "Correction").length,
    medianTime: median === null ? "" :
      `${String(Math.floor(median / 60)).padStart(2, "0")}:${String(median % 60).padStart(2, "0")}`,
  };
}
function statsRowsHTML(rows) {
  return `<div class="analytics-rows">${rows.filter((r) => r[1] !== "" && r[1] !== null && r[1] !== undefined)
    .map(([k, v]) => `<div class="analytics-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>`;
}

/* Company page */
async function renderCompany(tickerRaw) {
  const ticker = baseTicker(tickerRaw);
  const body = $("#companyBody");
  body.innerHTML = `<p class="lede">Loading ${esc(ticker)}...</p>`;
  const all = await loadAllArchive();
  if ((location.hash || "") !== `#company/${encodeURIComponent(tickerRaw)}` &&
      (location.hash || "") !== `#company/${ticker}`) return;
  const filings = all.filter((a) => baseTicker(a.ticker) === ticker);
  const companyRows = state.companies.filter((c) => c.ticker === ticker);
  const found = symbolForAnnouncement({ ticker });
  const row = found && state.analytics ? state.analytics.symbols[found.symbol] : null;
  const name = (filings[0] && filings[0].company) ||
    (companyRows[0] && companyRows[0].name) || (row && row.name) || ticker;
  const logo = filings.find((a) => a.logo_url);
  document.title = `${ticker} ${name} | RupeeWire`;
  const stats = disclosureStats(filings);
  const extraRows = row ? [
    ["Open", fmtPrice(row.open)], ["High", fmtPrice(row.high)],
    ["Low", fmtPrice(row.low)], ["Previous close", fmtPrice(row.previous_close)],
    ["Trades", fmtInt(row.trades)],
  ] : [];
  body.innerHTML = `
    <div class="kicker">${esc(ticker)}${companyRows.length > 1 ? ` &middot; ${companyRows.length} security codes` : ""}</div>
    <h2 class="reader-headline">${logo ? `<img class="reader-logo" src="${esc(logo.logo_url)}" alt="" loading="lazy" onerror="this.remove()">` : ""}${esc(name)}</h2>
    ${row ? `<div class="company-grid-2"><div class="reader-panel">${analyticsPanelHTML({ ticker, type: "", published_iso: "" })}</div>
      <div><h3>Today</h3>${statsRowsHTML(extraRows)}
      <h3>Disclosure timing</h3>${statsRowsHTML([
        ["Filings in archive", String(stats.count)],
        ["Before 9:30am", stats.count ? stats.beforeOpen.toFixed(0) + "%" : ""],
        ["After 2:30pm", stats.count ? stats.afterClose.toFixed(0) + "%" : ""],
        ["Median filing time", stats.medianTime],
        ["Corrections", String(stats.corrections)],
      ])}</div></div>` : `<p class="lede">No market data for ${esc(ticker)}.</p>`}
    ${row ? `<section class="advanced-chart-section" id="advancedChart">
      <h3>Advanced chart</h3>
      <div class="advanced-controls">
        <span class="advanced-group"><button type="button" class="adv-btn on" data-adv-type="area">Area</button><button type="button" class="adv-btn" data-adv-type="bars">Bars</button></span>
        <span class="advanced-group">${RANGES.filter((r) => r !== "1D").map((r) =>
          `<button type="button" class="adv-btn adv-range${r === "1Y" ? " on" : ""}" data-adv-range="${r}">${r}</button>`).join("")}</span>
        <label><input type="checkbox" id="advMA" checked> MA</label>
        <label><input type="checkbox" id="advVolume" checked> Volume</label>
        <label><input type="checkbox" id="advRSI"> RSI</label>
      </div>
      <div class="advanced-readout" id="advReadout">Loading chart...</div>
      <div class="advanced-chart" id="advChart" aria-label="Advanced price chart for ${esc(ticker)}"></div>
      <p class="note" id="advNote"></p>
      <p class="note">Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a>. Statistics only, not investment advice.</p>
    </section>` : ""}
    <h3>Filings</h3>
    ${filings.length ? filings.map((a) => `
      <article class="archive-story">
        <div class="kicker">${esc(a.type)}${ruleTagHTML(a)}</div>
        <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
        <p class="byline">${esc(a.published_colombo || a.date || "")}</p>
        <p class="summary">${esc(a.summary)}</p>
      </article>`).join("") : `<p class="empty">No filings in the archive yet.</p>`}`;
  if (row) initAdvancedChart(found.symbol, filings);
}

/* Advanced chart: TradingView Lightweight Charts, loaded only on
   company pages. Daily CSE high/low/close/volume, true open only
   where our archive recorded it. Statistics only. */
let lightweightChartsPromise = null;
function loadLightweightCharts() {
  if (window.LightweightCharts) return Promise.resolve(window.LightweightCharts);
  if (!lightweightChartsPromise) {
    lightweightChartsPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "assets/vendor/lightweight-charts.standalone.production.js";
      script.onload = () => resolve(window.LightweightCharts);
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  return lightweightChartsPromise;
}
function movingAverage(points, period) {
  const out = []; let sum = 0;
  points.forEach((pt, i) => {
    sum += pt.close;
    if (i >= period) sum -= points[i - period].close;
    if (i >= period - 1) out.push({ time: pt.date, value: sum / period });
  });
  return out;
}
function rsiSeries(points, period) {
  const out = []; let gain = 0, loss = 0;
  for (let i = 1; i < points.length; i++) {
    const diff = points[i].close - points[i - 1].close;
    const g = Math.max(diff, 0), l = Math.max(-diff, 0);
    if (i <= period) { gain += g / period; loss += l / period; }
    else { gain = (gain * (period - 1) + g) / period; loss = (loss * (period - 1) + l) / period; }
    if (i >= period) out.push({ time: points[i].date, value: loss === 0 ? 100 : 100 - 100 / (1 + gain / loss) });
  }
  return out;
}
async function initAdvancedChart(symbol, filings) {
  const container = document.getElementById("advChart");
  const readout = document.getElementById("advReadout");
  const note = document.getElementById("advNote");
  if (!container) return;
  await ensureMonthsForRange("ALL");
  let LC;
  try { LC = await loadLightweightCharts(); }
  catch (e) { readout.textContent = "Advanced chart could not load."; return; }
  if (!document.body.contains(container)) return;
  const all = dailySeries(symbol).filter((pt) => pt.close);
  if (all.length < 2) { readout.textContent = "Not enough price history yet."; return; }
  if (state.advancedChart) { try { state.advancedChart.remove(); } catch (e) {} }
  const chart = LC.createChart(container, {
    height: 460, autoSize: true,
    layout: { background: { color: "#ffffff" }, textColor: "#333333",
      fontFamily: "Arial, sans-serif", fontSize: 12, attributionLogo: true },
    grid: { vertLines: { color: "#eeeeee" }, horzLines: { color: "#eeeeee" } },
    rightPriceScale: { borderColor: "#dddddd" },
    timeScale: { borderColor: "#dddddd", timeVisible: false },
    crosshair: { mode: LC.CrosshairMode.Normal },
  });
  state.advancedChart = chart;
  let type = "area", range = "1Y";
  const byDate = new Map(all.map((pt) => [pt.date, pt]));
  function filtered() {
    if (range === "ALL") return all;
    const latest = all[all.length - 1].date;
    const cutoff = new Date(latest + "T00:00:00Z");
    cutoff.setUTCDate(cutoff.getUTCDate() - RANGE_DAYS[range]);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    return all.filter((pt) => pt.date >= cutoffStr);
  }
  let liveSeries = [];
  function draw() {
    liveSeries.forEach((series) => { try { chart.removeSeries(series); } catch (e) {} });
    liveSeries = [];
    while (chart.panes && chart.panes().length > 1) {
      try { chart.removePane(chart.panes().length - 1); } catch (e) { break; }
    }
    chart.timeScale().resetTimeScale();
    const points = filtered();
    let main;
    if (type === "bars") {
      main = chart.addSeries(LC.BarSeries, {
        upColor: "#0a7d33", downColor: "#c0392b", thinBars: false });
      main.setData(points.map((pt) => ({
        time: pt.date, open: pt.open ?? pt.close,
        high: pt.high ?? pt.close, low: pt.low ?? pt.close, close: pt.close })));
    } else {
      main = chart.addSeries(LC.AreaSeries, {
        lineColor: "#111111", topColor: "rgba(17,17,17,0.12)",
        bottomColor: "rgba(17,17,17,0.01)", lineWidth: 2 });
      main.setData(points.map((pt) => ({ time: pt.date, value: pt.close })));
    }
    const markers = filings
      .map((a) => ({ date: (a.published_iso || "").slice(0, 10), type: a.type }))
      .filter((m) => byDate.has(m.date) && points.some((pt) => pt.date === m.date))
      .map((m) => ({ time: m.date, position: "aboveBar", color: "#9e1b1b",
        shape: "circle", text: "Filing" }));
    if (markers.length && LC.createSeriesMarkers) {
      const seen = new Set();
      LC.createSeriesMarkers(main, markers.filter((m) =>
        seen.has(m.time) ? false : seen.add(m.time)));
    }
    if (document.getElementById("advMA").checked) {
      [[20, "#2456a6"], [50, "#b7791f"], [200, "#7a3b8f"]].forEach(([period, color]) => {
        const data = movingAverage(all, period)
          .filter((pt) => points.length && pt.time >= points[0].date);
        if (data.length > 1) {
          const line = chart.addSeries(LC.LineSeries, {
            color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
          line.setData(data);
        }
      });
    }
    let pane = 1;
    if (document.getElementById("advVolume").checked) {
      const volume = chart.addSeries(LC.HistogramSeries, {
        priceFormat: { type: "volume" }, priceLineVisible: false }, pane++);
      volume.setData(points.filter((pt) => pt.vol).map((pt, i, arr) => ({
        time: pt.date, value: pt.vol,
        color: i && pt.close < arr[i - 1].close ? "rgba(192,57,43,0.45)" : "rgba(10,125,51,0.45)" })));
    }
    if (document.getElementById("advRSI").checked) {
      const rsi = chart.addSeries(LC.LineSeries, {
        color: "#2456a6", lineWidth: 1, priceLineVisible: false }, pane++);
      rsi.setData(rsiSeries(all, 14)
        .filter((pt) => points.length && pt.time >= points[0].date));
    }
    liveSeries = chart.panes ? chart.panes().flatMap((pane) => pane.getSeries()) : [main];
    const last = points[points.length - 1];
    readout.textContent = `${last.date}  Close ${fmtPrice(last.close)}` +
      (last.high ? `  High ${fmtPrice(last.high)}  Low ${fmtPrice(last.low)}` : "") +
      (last.open ? `  Open ${fmtPrice(last.open)}` : "") +
      (last.vol ? `  Volume ${fmtInt(last.vol)}` : "");
    note.textContent = `Daily CSE data since ${all[0].date}. ` +
      (type === "bars"
        ? "Bars show high, low and close. CSE does not publish open in its history series, open appears only where RupeeWire recorded it live."
        : "Moving averages 20, 50 and 200 days where history allows. Red markers are filings.");
    chart.timeScale().fitContent();
    chart.subscribeCrosshairMove((param) => {
      if (!param || !param.time) return;
      const pt = byDate.get(String(param.time));
      if (!pt) return;
      readout.textContent = `${pt.date}  Close ${fmtPrice(pt.close)}` +
        (pt.high ? `  High ${fmtPrice(pt.high)}  Low ${fmtPrice(pt.low)}` : "") +
        (pt.open ? `  Open ${fmtPrice(pt.open)}` : "") +
        (pt.vol ? `  Volume ${fmtInt(pt.vol)}` : "");
    });
  }
  const redraw = draw;
  document.querySelectorAll("[data-adv-type]").forEach((btn) =>
    btn.addEventListener("click", () => {
      type = btn.dataset.advType;
      document.querySelectorAll("[data-adv-type]").forEach((b) =>
        b.classList.toggle("on", b === btn));
      redraw();
    }));
  document.querySelectorAll("[data-adv-range]").forEach((btn) =>
    btn.addEventListener("click", () => {
      range = btn.dataset.advRange;
      document.querySelectorAll("[data-adv-range]").forEach((b) =>
        b.classList.toggle("on", b === btn));
      redraw();
    }));
  ["advMA", "advVolume", "advRSI"].forEach((id) =>
    document.getElementById(id).addEventListener("change", redraw));
  redraw();
}

/* Daily update */
function dailyMovers(date, items) {
  const tickers = [...new Set(items.map((a) => baseTicker(a.ticker)).filter(Boolean))];
  const movers = [];
  tickers.forEach((ticker) => {
    const found = symbolForAnnouncement({ ticker });
    if (!found) return;
    const daily = dailySeries(found.symbol);
    const idx = daily.findIndex((p) => p.date === date);
    if (idx < 1 || !daily[idx - 1].close) return;
    const pct = ((daily[idx].close - daily[idx - 1].close) / daily[idx - 1].close) * 100;
    const prior = daily.slice(Math.max(0, idx - 20), idx).filter((p) => p.vol);
    const avg = prior.length >= 5 ? median(prior.map((p) => p.vol)) : null;
    movers.push({ ticker, pct, close: daily[idx].close,
      volMult: avg && daily[idx].vol ? daily[idx].vol / avg : null });
  });
  return movers.sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct));
}
async function renderDaily(dateParam) {
  const body = $("#dailyBody");
  body.innerHTML = `<p class="lede">Loading...</p>`;
  const all = await loadAllArchive();
  const dates = [...new Set(all.map((a) => (a.published_iso || "").slice(0, 10)).filter(Boolean))].sort().reverse();
  const date = dateParam && dates.includes(dateParam) ? dateParam : dates[0];
  if (!date) { body.innerHTML = `<p class="empty">No filings yet.</p>`; return; }
  await ensureMonthsForRange("3M");
  const items = all.filter((a) => (a.published_iso || "").slice(0, 10) === date);
  const byType = {};
  items.forEach((a) => { byType[a.type] = (byType[a.type] || 0) + 1; });
  const typeLine = Object.entries(byType).sort((x, y) => y[1] - x[1])
    .map(([t, c]) => `${c} ${t.toLowerCase()}`).join(", ");
  const point = ((state.indexHistory && state.indexHistory.points) || [])
    .find((p) => p.date === date);
  const aspiLine = point && point.aspi_change_percent !== undefined && point.aspi_change_percent !== null
    ? `, ASPI ${fmtPct(point.aspi_change_percent)}` : "";
  const pretty = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  $("#dailyHeading").textContent = `Daily update, ${pretty}`;
  document.title = `Daily update ${date} | RupeeWire`;
  const movers = dailyMovers(date, items).slice(0, 8);
  const spikes = dailyMovers(date, items).filter((m) => m.volMult)
    .sort((x, y) => y.volMult - x.volMult).slice(0, 8);
  const nav = dates.slice(0, 10).map((d) =>
    `<a href="#daily/${d}"${d === date ? ' class="active-day"' : ""}>${d}</a>`).join(" &middot; ");
  body.innerHTML = `
    <p class="lede">${items.length} filings${typeLine ? `: ${esc(typeLine)}` : ""}${esc(aspiLine)}.</p>
    <p class="note">${nav}</p>
    ${movers.length ? `<h3>Filing tickers, price move that day</h3>${statsRowsHTML(
      movers.map((m) => [m.ticker, `${fmtPrice(m.close)}  ${fmtPct(m.pct)}`]))}` : ""}
    ${spikes.length ? `<h3>Volume vs 20 day median</h3>${statsRowsHTML(
      spikes.map((m) => [m.ticker, `${m.volMult.toFixed(1)}x`]))}` : ""}
    <h3>Filings</h3>
    ${items.map((a) => `
      <article class="archive-story">
        <div class="kicker">${esc(a.type)}${ruleTagHTML(a)}</div>
        <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
        <p class="byline">${esc(a.published_colombo || a.date || "")}
          ${a.ticker ? `&middot; <a href="#company/${encodeURIComponent(baseTicker(a.ticker))}">${esc(a.ticker)}</a>` : ""}
          ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
      </article>`).join("")}`;
}

/* Disclosure scoreboard */
function disclosureRows(all) {
  const byTicker = new Map();
  all.forEach((a) => {
    const ticker = baseTicker(a.ticker);
    if (!ticker) return;
    if (!byTicker.has(ticker)) byTicker.set(ticker, { ticker, company: a.company || "", items: [] });
    byTicker.get(ticker).items.push(a);
  });
  return [...byTicker.values()]
    .map((g) => ({ ticker: g.ticker, company: g.company, ...disclosureStats(g.items) }))
    .filter((r) => r.count >= 3);
}
async function renderDisclosure() {
  const body = $("#disclosureBody");
  body.innerHTML = `<p class="lede">Loading...</p>`;
  const all = await loadAllArchive();
  const first = all.length ? (all[all.length - 1].published_iso || "").slice(0, 10) : "";
  $("#disclosureNote").textContent =
    `Archive from ${first}. Minimum 3 filings shown. Market hours 9:30am to 2:30pm Colombo time.`;
  const rows = disclosureRows(all);
  const { key, dir } = state.disclosureSort;
  rows.sort((x, y) => (typeof x[key] === "string"
    ? x[key].localeCompare(y[key]) : x[key] - y[key]) * dir);
  const cols = [["ticker", "Ticker"], ["count", "Filings"],
    ["beforeOpen", "Before open %"], ["afterClose", "After close %"],
    ["fridayAfterClose", "Friday after close %"], ["medianTime", "Median time"],
    ["corrections", "Corrections"]];
  body.innerHTML = `<table class="score-table"><thead><tr>${cols.map(([k, label]) =>
    `<th><button type="button" class="sort-btn" data-key="${k}">${label}${key === k ? (dir < 0 ? " &#9660;" : " &#9650;") : ""}</button></th>`).join("")}
    </tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td><a href="#company/${encodeURIComponent(r.ticker)}"><strong>${esc(r.ticker)}</strong></a>
        <span class="co-name">${esc(r.company)}</span></td>
      <td>${r.count}</td><td>${r.beforeOpen.toFixed(0)}%</td>
      <td>${r.afterClose.toFixed(0)}%</td><td>${r.fridayAfterClose.toFixed(0)}%</td>
      <td>${esc(r.medianTime)}</td><td>${r.corrections}</td></tr>`).join("")}
    </tbody></table>`;
  body.querySelectorAll(".sort-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.key;
      if (state.disclosureSort.key === k) state.disclosureSort.dir *= -1;
      else state.disclosureSort = { key: k, dir: k === "ticker" || k === "medianTime" ? 1 : -1 };
      renderDisclosure();
    }));
}

/* Scoreboard: ASPI vs S&P SL20, normalized to % since first stored day */
function scoreboardSeries() {
  const points = ((state.indexHistory && state.indexHistory.points) || [])
    .filter((p) => p.aspi && p.sl20)
    .sort((x, y) => x.date.localeCompare(y.date));
  if (!points.length) return { points, aspi: [], sl20: [] };
  const base = points[0];
  return {
    points,
    aspi: points.map((p) => ({ label: p.date, date: p.date, value: ((p.aspi / base.aspi) - 1) * 100 })),
    sl20: points.map((p) => ({ label: p.date, date: p.date, value: ((p.sl20 / base.sl20) - 1) * 100 })),
  };
}
function raceChartSVG(aspi, sl20) {
  if (aspi.length < 2) return "";
  const W = 640, H = 240, L = 44, R = 630, T = 14, B = 200;
  const values = [...aspi, ...sl20].map((p) => p.value);
  let lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const pad = (hi - lo) * 0.12 || 1; lo -= pad; hi += pad;
  const xy = (series) => series.map((p, i) => [
    L + i * ((R - L) / (series.length - 1)),
    B - ((p.value - lo) / (hi - lo)) * (B - T)]);
  const zeroY = B - ((0 - lo) / (hi - lo)) * (B - T);
  const mid = aspi[Math.floor((aspi.length - 1) / 2)];
  return `<svg class="race-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="ASPI versus S and P SL20 percent change">
    <line x1="${L}" y1="${T}" x2="${L}" y2="${B}" stroke="#e5e5e5"/>
    <line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#e5e5e5"/>
    <line x1="${L}" y1="${zeroY.toFixed(1)}" x2="${R}" y2="${zeroY.toFixed(1)}" stroke="#e5e5e5" stroke-dasharray="2 3"/>
    <text x="${L - 5}" y="${T + 4}" text-anchor="end">${hi.toFixed(1)}%</text>
    <text x="${L - 5}" y="${zeroY.toFixed(1)}" text-anchor="end">0%</text>
    <text x="${L - 5}" y="${B + 4}" text-anchor="end">${lo.toFixed(1)}%</text>
    <text x="${L}" y="${H - 10}">${esc(axisDate(aspi[0].label, "1Y"))}</text>
    <text x="${(L + R) / 2}" y="${H - 10}" text-anchor="middle">${esc(axisDate(mid.label, "1Y"))}</text>
    <text x="${R}" y="${H - 10}" text-anchor="end">${esc(axisDate(aspi[aspi.length - 1].label, "1Y"))}</text>
    <path d="${smoothPath(xy(aspi))}" fill="none" stroke="#000000" stroke-width="2.5" stroke-linecap="round"/>
    <path d="${smoothPath(xy(sl20))}" fill="none" stroke="#9e1b1b" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`;
}
function scoreboardHTML() {
  const { points, aspi, sl20 } = scoreboardSeries();
  if (!points.length) return `<p class="empty">Index history starts with the next market update.</p>`;
  const last = points[points.length - 1];
  const aPct = aspi[aspi.length - 1].value, sPct = sl20[sl20.length - 1].value;
  const leader = aPct === sPct ? "Level" : aPct > sPct ? "ASPI ahead" : "S&P SL20 ahead";
  return `
    ${statsRowsHTML([
      ["ASPI", `${fmtPrice(last.aspi)}  ${fmtPct(aPct)}`],
      ["S&P SL20", `${fmtPrice(last.sl20)}  ${fmtPct(sPct)}`],
      ["Since", points[0].date],
      ["Leader", leader],
    ])}
    ${raceChartSVG(aspi, sl20)}
    <p class="note"><span class="legend-black">ASPI</span> <span class="legend-red">S&amp;P SL20</span>. Percent change since ${esc(points[0].date)}, first day in the RupeeWire index archive.</p>`;
}
function renderScoreboard() {
  $("#scoreboardBody").innerHTML = scoreboardHTML();
}
function renderScoreboardMini() {
  const el = $("#scoreboardMini");
  if (!el) return;
  const { points, aspi, sl20 } = scoreboardSeries();
  if (!points.length) { el.innerHTML = ""; return; }
  const last = points[points.length - 1];
  el.innerHTML = statsRowsHTML([
    ["ASPI", `${fmtPrice(last.aspi)}  ${fmtPct(aspi[aspi.length - 1].value)}`],
    ["S&P SL20", `${fmtPrice(last.sl20)}  ${fmtPct(sl20[sl20.length - 1].value)}`],
    ["Since", points[0].date],
  ]);
}

/* Trend cards: last 7 days of filings, clustered by type */
function trendCounts(all, now) {
  const cutoff = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const recent = all.filter((a) => {
    const d = new Date(a.published_iso || "");
    return !isNaN(d) && d >= cutoff;
  });
  const byType = new Map();
  recent.forEach((a) => {
    if (!byType.has(a.type)) byType.set(a.type, { type: a.type, count: 0, companies: new Set() });
    const g = byType.get(a.type);
    g.count += 1;
    if (a.ticker) g.companies.add(baseTicker(a.ticker));
  });
  return [...byType.values()]
    .map((g) => ({ type: g.type, count: g.count, companies: g.companies.size }))
    .sort((x, y) => y.count - x.count);
}
async function renderTrends() {
  const el = $("#trendList");
  if (!el) return;
  const all = await loadAllArchive();
  const latest = all.length ? new Date(all[0].published_iso) : new Date();
  const trends = trendCounts(all, latest).slice(0, 5);
  el.innerHTML = trends.map((t) => `
    <li><button data-type="${esc(t.type)}"><strong>${esc(t.type)}</strong></button>
      <span class="count">${t.count} filings, ${t.companies} companies</span></li>`).join("");
  el.querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
      state.type = b.dataset.type; renderFilters(); renderWire(); showView("wire");
      location.hash = "#wire"; window.scrollTo({ top: 0 });
    }));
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
    renderScoreboardMini(); renderTrends();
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
