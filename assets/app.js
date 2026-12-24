"use strict";
/* Briefing signup endpoint. Set this to the form provider URL at launch
   (for example a Buttondown, Mailchimp or Cloudflare Worker endpoint that
   accepts a JSON POST with an email field). While empty, the form validates
   the address and tells the reader signup opens at launch. Nothing is
   collected or sent anywhere while this is empty. */
const BRIEFING_FORM_ENDPOINT = "";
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

/* Wire */
function renderWire() {
  const list = state.announcements.filter(matches);
  $("#wireHeading").textContent = state.type === "All"
    ? "Latest CSE announcements" : state.type;
  $("#wireList").innerHTML = list.map((a, i) => `
    <article class="story${i === 0 ? " lead" : ""}">
      <div class="kicker">${esc(a.type)}${a.paid ? ' <span class="paid-label">Press Release</span>' : ""}</div>
      <h3><a href="${esc(a.source_url)}" target="_blank" rel="noopener">${esc(a.headline)}</a></h3>
      <p class="byline">${esc(a.source_name)} &middot; ${esc(a.published_colombo || a.date || "")}
        ${a.ticker ? `&middot; <a href="#wire" class="ticker-link" data-ticker="${esc(a.ticker)}">${esc(a.ticker)}</a>` : ""}
        ${a.company ? `&middot; ${esc(a.company)}` : ""}</p>
      <p class="summary">${esc(a.summary)}</p>
      <details class="detail">
        <summary>What this means and source filing</summary>
        ${a.what_it_means ? `<div class="means"><strong>What this means:</strong> ${esc(a.what_it_means)}</div>` : ""}
        <p class="source">Source: ${esc(a.source_name)}.
          <a href="${esc(a.source_url)}" target="_blank" rel="noopener">Read the original filing</a></p>
      </details>
    </article>`).join("");
  $("#wireEmpty").hidden = list.length > 0;
  /* Left column: timestamped latest list, same filtered feed */
  $("#latestList").innerHTML = list.slice(0, 14).map((a) => {
    const when = (a.published_colombo || a.date || "").replace(" Colombo time", "");
    const parts = when.split(", ");
    const time = parts.length > 1 ? parts[1] : when;
    const day = parts.length > 1 ? parts[0] : "";
    return `<li>
      <span class="latest-time">${esc(day)} ${esc(time)}${a.ticker ? `<span class="lt-ticker">${esc(a.ticker)}</span>` : ""}</span>
      <a href="${esc(a.source_url)}" target="_blank" rel="noopener">${esc(a.headline)}</a>
    </li>`;
  }).join("");
  $("#latestMeta").textContent = list.length
    ? `${list.length} announcement${list.length === 1 ? "" : "s"}, newest first, Colombo time.`
    : "No announcements match the current filter.";
  document.querySelectorAll(".ticker-link").forEach((b) =>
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

/* Briefing signup */
$("#briefingForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#briefingEmail");
  const msg = $("#briefingMsg");
  const email = input.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    msg.textContent = "Please enter a valid email address.";
    input.focus();
    return;
  }
  if (!BRIEFING_FORM_ENDPOINT) {
    msg.textContent = "Thank you. Signup opens at launch, and this address has not been stored. Please check back when RupeeWire goes live.";
    return;
  }
  msg.textContent = "Signing you up...";
  try {
    const r = await fetch(BRIEFING_FORM_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    msg.textContent = r.ok
      ? "You are on the list. First briefing arrives at 6:30am Colombo time on the next trading day."
      : "Signup failed. Please try again, or email news@rupeewire.com.";
    if (r.ok) input.value = "";
  } catch (err) {
    msg.textContent = "Signup failed. Please try again, or email news@rupeewire.com.";
  }
});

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
    $("#feedMeta").textContent =
      `${ann.count} announcements, newest first. Updated ${ann.generated_colombo}. Source: ${ann.source}.`;
    $("#stripCount").textContent = `${ann.count} in current feed`;
    $("#stripCompanies").textContent = `${comp.companies.length} security codes`;
    renderFilters(); renderWire(); renderRail(); renderCompanies();
  } catch (e) {
    $("#feedMeta").textContent =
      "Could not load data/announcements.json. Serve this folder over HTTP (see README), opening index.html as a file will not work.";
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
