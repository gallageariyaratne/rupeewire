"use strict";
const state = { announcements: [], companies: [], type: "All", query: "" };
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
  showView(["wire", "companies", "submit", "about"].includes(name) ? name : "wire");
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
    const figure = i === 0
      ? `<figure class="lead-figure">
           <img src="${img.src}" alt="${esc(img.alt)}" width="1200" height="675" fetchpriority="high">
           <figcaption>Colombo's financial district. RupeeWire illustration.</figcaption>
         </figure>`
      : i < 8
        ? `<img class="story-thumb" src="${img.src}" alt="${esc(img.alt)}" width="1200" height="675" loading="lazy">`
        : "";
    return `
    <article class="story${i === 0 ? " lead" : ""}${i > 0 && i < 8 ? " has-thumb" : ""}">
      ${i > 0 ? figure : ""}
      <div class="kicker">${esc(a.type)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
      <h3><a href="#announcement/${encodeURIComponent(a.id)}">${esc(a.headline)}</a></h3>
      ${i === 0 ? figure : ""}
      <p class="byline">${esc(a.source_name)} &middot; ${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; <a href="#wire" class="ticker-link" data-ticker="${esc(a.ticker)}">${esc(a.ticker)}</a>` : ""}
        ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
      <p class="summary">${esc(a.summary)}</p>
      <p class="read-full"><a href="#announcement/${encodeURIComponent(a.id)}">Read the full announcement</a></p>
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
function renderReader(id) {
  const a = state.announcements.find((x) => x.id === id);
  const body = $("#readerBody");
  if (!a) {
    body.innerHTML = `<h2>Announcement not found</h2>
      <p class="lede">This announcement is no longer in the current feed.</p>`;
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
    ${details.length ? `<h3>Announcement details</h3>
    <table class="details-table"><tbody>
      ${details.map((d) => `<tr><th scope="row">${esc(d.label)}</th><td>${esc(d.value)}</td></tr>`).join("")}
    </tbody></table>` : ""}
    ${docs.length ? `<h3>Full announcement</h3>
    <div class="doc-frame"><iframe src="${esc(docs[0].url)}" title="Full announcement document from ${esc(a.company || "the company")}" loading="lazy"></iframe></div>
    <ul class="doc-list">
      ${docs.map((d) => `<li><a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)}</a>${esc(fmtSize(d.size))}</li>`).join("")}
    </ul>` : ""}
    <p class="source">Source: ${esc(a.source_name)} filing${a.date ? `, ${esc(a.date)}` : ""}.
      <a href="${esc(a.source_url)}" target="_blank" rel="noopener">Original filing on cse.lk</a></p>`;
  body.querySelectorAll(".ticker-link").forEach((b) =>
    b.addEventListener("click", (e) => { e.preventDefault(); setTickerQuery(b.dataset.ticker); }));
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

/* Video: click to load the official CSE Sri Lanka uploads playlist.
   No YouTube iframe or tracking loads until the reader presses play. */
const videoPlay = $("#videoPlay");
if (videoPlay) {
  videoPlay.addEventListener("click", () => {
    const frame = document.createElement("iframe");
    frame.src = "https://www.youtube-nocookie.com/embed?listType=playlist" +
      "&list=UU3BPD9JfNz_jsyHjMVM1LSQ&autoplay=1";
    frame.title = "Colombo Stock Exchange videos on YouTube";
    frame.allow = "accelerometer; autoplay; encrypted-media; picture-in-picture";
    frame.allowFullscreen = true;
    frame.loading = "lazy";
    $("#videoFacade").replaceChildren(frame);
  });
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
loadMarket();
load();
