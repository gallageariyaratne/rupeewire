# RupeeWire

Sri Lankan listed company announcements in plain English. Static site, no
build step, plain HTML, CSS and JavaScript, ready for Cloudflare Pages.
Template approved by Nipun on 24 Dec 2026: WSJ type broadsheet, Arial
interior, Times New Roman masthead, typographic separation, no decorative
lines.

## Layout

    index.html                  Wire, Companies, Submit, About views
    404.html                    not found page, same style
    favicon.svg                 black R in Times on white
    robots.txt, sitemap.xml     SEO basics, canonical https://rupeewire.com/
    manifest.webmanifest        web app manifest
    assets/style.css            approved template styles
    assets/app.js               wire rendering, search, filters, market strip,
                                briefing signup config at the top of the file
    data/announcements.json     the wire, newest first (generated)
    data/companies.json         listed security codes (generated)
    data/market.json            ASPI and S&P SL20 values (generated)
    data/raw/*.json             untouched CSE API snapshots (generated)
    scripts/fetch_cse.py        fetcher, Python standard library only
    .github/workflows/update.yml  scheduled data refresh, one trigger only

## Run it locally

Opening index.html as a file will not work, because the page fetches JSON.
Serve the folder instead:

    cd ~/workspace/rupeewire/site
    python3 -m http.server 8000
    # open http://localhost:8000

## Refresh the data

    python3 scripts/fetch_cse.py            # 5 requests to cse.lk, spaced out
    python3 scripts/fetch_cse.py --from-raw # rebuild JSON from data/raw, offline
    python3 scripts/fetch_cse.py --help

The fetcher deduplicates by CSE announcement id, classifies each item into a
wire type, matches company names to tickers, writes plain English headlines
from templates, links every item back to the CSE filing, and writes ASPI and
S&P SL20 values with Colombo timestamps to data/market.json.

## Data source and its limits, read this

- Source is the undocumented JSON API behind cse.lk:
  `POST /api/approvedAnnouncement`, `POST /api/getFinancialAnnouncement`,
  `GET /api/allSecurityCode`, `POST /api/aspiData`, `POST /api/snpData`.
  Index endpoints verified live on 24 Dec 2026.
- It is unofficial. It can change or break without notice. There is no SLA.
- Quirks learned 24 Dec 2026: POST endpoints want **no request body**.
  Sending a JSON body such as `{}` makes approvedAnnouncement hang.
  allSecurityCode is GET only; POST returns 405.
- approvedAnnouncement returns only the latest batch, not full history.
  Symbols come back null, so tickers are matched by company name.
- Index timestamps show when CSE last updated the value. On non-trading days
  that is the previous close. The site shows the timestamp in the market
  strip tooltip and never invents a value. If market.json is missing, the
  strip falls back to a "live at launch" label.
- Be gentle: 5 requests per run, cached to disk, every 30 minutes at most
  during market hours.
- Attribute CSE on every item and link to the source filing. Already built
  in. Keep it.
- Before public launch, ask CSE for permission to use announcement and
  index data, and get legal advice. RupeeWire is not affiliated with CSE.
- Headlines and summaries are templates, not journalism. A human should
  review anything paid or price sensitive before it goes live.
- No investment advice anywhere in copy or code. Keep it that way.

## Briefing signup

The form validates the email in the browser. It sends nothing until
`BRIEFING_FORM_ENDPOINT` at the top of assets/app.js is set to a real form
provider URL at launch. While empty, readers are told signup opens at
launch and that their address has not been stored. That message is true.
Do not change it until an endpoint is actually configured.

## Deploy steps

Publishing needs Nipun's approval and his GitHub and Cloudflare access.

1. Create a GitHub repo, for example `rupeewire`, and push this `site/`
   folder as the repo root, so index.html and .github/ sit at the top.
   If the repo root is the parent folder instead, set the Cloudflare Pages
   root directory to `site` and adjust the workflow paths.
2. Cloudflare dashboard, Workers and Pages, Create, Pages, connect the repo.
   Build command: none. Output directory: the folder containing index.html.
3. Add custom domains `rupeewire.com` and `www.rupeewire.com` in the Pages
   project, and redirect www to the apex so the canonical URL matches.
   The domain is already on Cloudflare Registrar, so DNS is one click.
4. Set up mailboxes before outreach: news@rupeewire.com for corrections and
   readers, press@rupeewire.com for releases, partners@rupeewire.com for
   syndication. The site already links news@ and press@.
5. The workflow in .github/workflows/update.yml refreshes data every 15
   minutes on weekdays during Colombo market hours and commits changes,
   which triggers a Cloudflare Pages deploy. It has exactly one scheduled
   trigger plus manual workflow_dispatch, and a concurrency group.
   RxBriefing failed in Dec 2026 because two triggers raced on the data
   commit. Do not add repository_dispatch or a second cron.
6. Set BRIEFING_FORM_ENDPOINT in assets/app.js when the email provider is
   chosen, and test one real signup before announcing the briefing.
7. Before announcing launch: CSE permission asked, trademark search done,
   company registered and ownership disclosure added to the About view and
   footer, analytics chosen, CSE source links spot checked in a browser.

## Next build steps

1. Per ticker static pages for SEO, generated from companies.json.
2. Dividend and earnings calendar from announcement dates.
3. Pre-market email at 6:30am Colombo time on trading days.
4. Claim your company page flow and a real submission form with payment.
5. RSS feed from announcements.json for media and broker partners.
