# Cart Export for LLMs

Exports a Safeway (or Albertsons-family) shopping cart as **Markdown**, **CSV**, or **JSON**,
shaped for pasting into Claude or handing to another agent.

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
4. Pin the cart icon to your toolbar

## Use

1. Go to your cart — e.g. `safeway.com/erums/cart` — and let it finish loading
2. Click the extension icon
3. Pick a format, then **Copy** (straight to clipboard) or **Download**

Markdown is the best default for pasting into a chat: it groups items by category
and puts the subtotal up top. Use JSON for agent-to-agent handoff, CSV for spreadsheets.

## Supported stores

All Albertsons-platform sites, which share the same cart app: Safeway, Albertsons, Vons,
Jewel-Osco, ACME, Shaw's, Randalls, Tom Thumb, Star Market, Pavilions.

## Fields

| Field | Notes |
| --- | --- |
| `product`, `size` | Split from the store's single title string |
| `quantity`, `quantity_unit` | `count` or `lb` |
| `unit_price` | Derived from the line total — the one number the store always renders correctly |
| `line_total` | As shown |
| `regular_unit_price`, `on_sale`, `savings` | From the struck-through price, when present |
| `sold_by_weight` | `yes` = priced at actual weight, so the total is an estimate |
| `listed_unit_price`, `listed_unit` | Verbatim from the page — **unreliable**, see below |
| `category` | Heuristic guess by this extension, not store data |

### Two known store-side quirks this handles

- **"per OUNCE" is often the package price.** Safeway prints `($5.99 / OUNCE)` on a
  13.4 oz box that costs $5.99 total. The raw value is preserved in `listed_unit_price`
  but never used as a real unit rate — `unit_price` is computed from the line total.
- **`basePrice` shows the *original* price on qty-1 sale items.** Reading it directly
  would overstate what you're paying, so it is deliberately not trusted.

## If Safeway changes their markup

The scraper tries CSS selectors first (`app-cart-item` and friends, documented at the top of
`scraper.js`), then falls back to parsing rendered text. If the fallback runs, the popup
says so and the export will be coarser — name, quantity, and line total only.

To re-point the selectors, open a cart page, run the snippets in the comment block at the
top of `scraper.js` in DevTools, and update the constants.

## Development

```bash
npm test            # 275 assertions, 4 suites, no dependencies, no browser needed
npm run package     # build the loadable zip
```

Working on this with a coding agent? Start it on **[CLAUDE.md](CLAUDE.md)** — it
documents the architecture, the two Safeway pricing quirks that most changes get
wrong, how to re-derive selectors after a redesign, and the roadmap.

## Files

- `manifest.json` — MV3, permissions: `activeTab`, `scripting`, `downloads`
- `scraper.js` — injected into the cart tab; returns a structured payload
- `popup.html` / `popup.js` — UI and the three formatters
- `tests/` — Node test suite run against the real source files
- `CLAUDE.md` — architecture and domain notes for contributors and coding agents

No data leaves your browser. There is no network call, no analytics, no background service worker.
