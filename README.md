# Cart Export for LLMs

Exports a Safeway (or Albertsons-family) shopping cart, an Amazon cart, or a single
Amazon product page as **JSON**, **Markdown**, or **CSV**, shaped for pasting into
Claude or handing to another agent.

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
4. Pin the cart icon to your toolbar

## Use

1. Go to your cart — e.g. `safeway.com/erums/cart` — and let it finish loading
2. Click the extension icon
3. Pick a format, then **Copy** (straight to clipboard) or **Download**

### Which format?

**JSON is the default and the right choice whenever the recipient is an LLM or
agent** — whether you're pasting into a chat or handing off programmatically.
Asked to compare the three outputs, Claude picked JSON, for concrete reasons:

- Numbers stay numbers — no `$` to strip, real `true`/`false` instead of `yes`/`no`.
- `quantity` and `quantity_unit` stay separate fields, where the Markdown table
  mixes "0.5 lb", "1 lb", and "3" in one column.
- It is the only format with `product` split out from `name`, which matters for
  matching items across exports.
- It carries every field — the Markdown table drops `regular_unit_price` and
  `savings`, so per-item sale math is impossible from it alone.
- Metadata (subtotal, savings, export time) is machine-readable rather than
  trapped in comment lines.

**Markdown** is the best of the three for a *human* to read: grouped by category,
subtotal up top. Fine for "what's in my cart?" — but send JSON for anything
numeric ("where did the $18.57 in savings come from?").

**CSV** is for spreadsheets. It has all the columns, but note that with "Include
notes" on, the file starts with `#` comment lines — pass `comment='#'` to
`pandas.read_csv` or turn the notes off.

## Hand the cart to Claude or ChatGPT

The **Send to Claude** / **Send to ChatGPT** buttons copy the current export to your
clipboard and open the chat in a new tab — land in the composer, press **⌘V**, send.
That's the whole flow, and it's one keystroke more than a true one-click for reasons
outside this extension's control: claude.ai has no URL parameter that prefills a chat
(the `claude://` deep link that does is desktop-app-only and truncates ~14K chars), and
ChatGPT's `?q=` URL parameter can't fit a full cart within URL length limits.

The pasted cart won't muddy the composer: both Claude and ChatGPT automatically convert
long pastes into an attachment chip ("pasted text") instead of inline text.

**Want a guaranteed real file attachment?** Click **Download**, then drag the file from
Chrome's download bubble (or your Downloads folder) straight into the chat. That is the
one path that always arrives as a file — browsers do not let an extension put a *file*
on the clipboard (the clipboard API only carries text, HTML, and PNG), so a
"copy as file" button is not possible.

## Supported stores

- All Albertsons-platform sites, which share the same cart app: Safeway, Albertsons, Vons,
  Jewel-Osco, ACME, Shaw's, Randalls, Tom Thumb, Star Market, Pavilions.
- Amazon: the cart page (`amazon.com/gp/cart/view.html`) and any product page. On a
  product page the export is a single-item "cart" for the open product — handy for
  handing one listing to an agent for comparison or a price check.

## Fields

| Field | Notes |
| --- | --- |
| `product`, `size` | Split from the store's single title string; on Amazon, `size` holds the chosen variations (`Size: 13, Color: White`) |
| `asin` | Amazon's stable product ID — use it to match items across exports. `null` for Albertsons stores |
| `quantity`, `quantity_unit` | `count` or `lb` |
| `unit_price` | Derived from the line total — the one number the store always renders correctly. Rounded to the cent, so `quantity × unit_price` can differ from `line_total` by a cent; `line_total` is authoritative |
| `line_total` | As shown |
| `regular_unit_price`, `on_sale`, `savings` | From the struck-through price, when present |
| `sold_by_weight` | `yes` = priced at actual weight, so the total is an estimate |
| `listed_unit_price`, `listed_unit` | Verbatim from the page — **unreliable**, see below |
| `category` | Heuristic guess by this extension, not store data — except on Amazon product pages, where it's the store's own breadcrumb department |

### Store-side quirks this handles

Safeway/Albertsons:

- **"per OUNCE" is often the package price.** Safeway prints `($5.99 / OUNCE)` on a
  13.4 oz box that costs $5.99 total. The raw value is preserved in `listed_unit_price`
  but never used as a real unit rate — `unit_price` is computed from the line total.
- **`basePrice` shows the *original* price on qty-1 sale items.** Reading it directly
  would overstate what you're paying, so it is deliberately not trusted.

Amazon:

- **The per-row price is the unit price, not a line total.** A quantity-2 row still
  shows `$139.99`; Amazon never renders a per-row total, so `line_total` is computed
  as `unit_price × quantity` (verified against the cart's own subtotal).
- **Saved-for-later items are excluded.** Only `data-itemtype="active"` rows are
  exported — the "Saved for later" list below the cart never leaks into an export.
- **Amazon's "Subtotal (3 items)" counts units, not line items.** The export reports
  both: `item_count` (lines) and `total_units`.

## If a store changes their markup

The scraper tries CSS selectors first (`app-cart-item` for Albertsons,
`div[data-itemtype="active"]` for Amazon — all documented at the top of `scraper.js`).
On Albertsons sites it then falls back to parsing rendered text; if the fallback runs,
the popup says so and the export will be coarser — name, quantity, and line total only.

To re-point the selectors, open a cart page, run the snippets in the comment block at the
top of `scraper.js` in DevTools, and update the constants.

## Development

```bash
npm test            # 322 assertions, 5 suites, no dependencies, no browser needed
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
