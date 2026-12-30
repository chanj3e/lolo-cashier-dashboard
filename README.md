# Lolo Cashier Dashboard

A single-screen dashboard for a restaurant cashier. Online orders arrive live, ring until the cashier
decides, print a thermal receipt on accept, and move through a preparing → ready lifecycle that the
customer can follow on a status page.

Built for a real restaurant running on one Windows PC next to a 58 mm thermal printer.

---

## What it does

1. The cashier opens the page at the start of a shift and presses **Start receiving orders**.
   That click also unlocks audio — browsers block sound before a user gesture.
2. Every new order opens a full-screen card and rings, on a loop, until the cashier decides.
   The ring never stops on its own.
3. **Accept** stops the ring, prints the receipt and moves the order to *preparing*.
   **Reject** records a reason.
4. When the food is packed the cashier presses **Ready**. The order's status changes, and the customer
   sees it on `/order-status.html?id=…` (polls the API every 5 s).
5. Pending orders live on the server, so closing the page or rebooting the PC doesn't lose them —
   they come back and ring again on the next shift.

Extras: password screen lock, a shared token required on every dashboard API call (generated on
first run and printed once in the server console, or set `DASHBOARD_TOKEN`), 58/80 mm paper sizes,
test order and test receipt buttons, daily counters.

---

## Stack

| Layer | What |
|---|---|
| Front end | Vanilla JavaScript (no framework, no build step), one page + one script, RTL Arabic UI |
| Server | Node.js **standard library only** — no dependencies at all (`http`, SSE for live updates, JSON file persistence) |
| Printing | Browser print via a hidden iframe, CSS `@page` with a page height computed from the receipt content |
| Sound | Web Audio API oscillator pattern (no audio files), unlocked by the first user gesture |
| Storage | `data/orders.json` on disk; settings and password hash in `localStorage` |

Runs on Node.js 18+ and any recent Chrome or Edge. Nothing to install.

---

## Run it locally

```bash
node server.js
# → http://localhost:8080
```

Open <http://localhost:8080>, press **Start receiving orders**, then either press **Test order**
in the sidebar or post one:

```bash
curl -X POST http://localhost:8080/api/orders \
  -H 'Content-Type: application/json' \
  -d '{
    "customer": { "name": "Test Customer", "phone": "01000000000", "address": "12 Example St." },
    "lines": [
      { "name": "Chicken Sandwich", "variant": "Regular", "qty": 2, "price": 120,
        "combo": [{ "name": "Cola", "qty": 1 }] }
    ]
  }'
```

`PORT=8090 node server.js` to change the port. On Windows, `start-dashboard.bat` starts the server
and opens the dashboard in Chrome app mode with `--kiosk-printing` (prints without a dialog).

---

## Layout

```
server.js             entry point: loads the saved orders and the token, starts the server
src/                  the server, one job per file
site/                 everything the browser gets
docs/                 the JSON contract with the website
scripts/              extract-menu.mjs, which regenerates site/menu-data.js
start-dashboard.bat   one-click launcher for Windows
README.ar.md          the Arabic operations guide (printer setup, tunnel hosting)
```

```
site/cashier.html     the cashier screen (lock screen, queue, settings drawer)
site/app.js           all client logic: SSE, ring, decisions, receipt builder, printing
site/order-status.html  customer-facing order status page
site/menu-data.js     demo menu data (fictional items and prices, no photos)
```

```
src/config.js         paths and environment values
src/router.js         every endpoint, in the order it is tried, then static files
src/http.js           JSON responses and request bodies
src/static-files.js   files from site/, with data/ refused
src/security.js       the shared dashboard token
src/events.js         the live stream to connected dashboards
src/orders.js         what an order is, how it is priced, the day totals
src/text.js           trimming text that comes from the browser
src/log.js            the one place the server prints
```

### API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/orders` | create an order (used by the site / customer app) |
| `GET` | `/api/orders/:id` | order status, for the customer page |
| `POST` | `/api/orders/:id/accept` \| `/reject` \| `/ready` | cashier decisions |
| `GET` | `/api/stream` | Server-Sent Events: new orders and status changes |
| `GET` | `/api/state` | snapshot for reconnects |
| `POST` | `/api/demo-order` | a filled-in test order |

---

## Notes on the tricky parts

**Receipt printing from a browser.** Paper width is not printable width: 58 mm paper prints 48 mm
(384 dots), 80 mm prints 72 mm (576 dots). The receipt body is laid out at the printable width with
the rest as margins, so the printer never clips a character. Page height is measured after layout and
injected into `@page`, which gives one page exactly as tall as the content — no cut lines, no blank
paper at the end.

**Ringing without an audio file.** A small Web Audio pattern is scheduled every 1.5 s. The audio
context is created and resumed inside the *Start receiving* click, which is what makes it work at all
under Chrome's autoplay policy.

**Nothing gets lost.** Orders are persisted server-side before the dashboard sees them, and the
dashboard re-syncs from `/api/state` on load, so a crashed tab or a reboot doesn't drop an order.

---

## About the data

`site/menu-data.js` here is a **demo dataset** — fictional items and prices, no photos. In production the
file is generated from the restaurant's site build:

```bash
node scripts/extract-menu.mjs path/to/site-build.html
```

The real menu (112 items, prices and product photos) is the restaurant's content, so it is not part of
this repository. Orders written at runtime go to `data/orders.json`, which is gitignored.

## Not included

Deployment configuration and tunnel credentials, the restaurant's real menu and photos, customer
orders, and the companion customer app.
