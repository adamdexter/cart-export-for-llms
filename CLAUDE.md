# CLAUDE.md — project brief for a coding agent

Read this before touching anything. It covers what the project is, the two
non-obvious domain facts that most changes get wrong, and how to verify work
without a browser.

## What this is

A Manifest V3 Chrome extension. On a supported cart page (Safeway/Albertsons
family or Amazon) or an Amazon product page it scrapes the line items and emits
**JSON** (the default — LLMs parse it most reliably), **Markdown**, or **CSV**,
shaped for pasting into an LLM chat or handing to another agent. Zero
dependencies, zero build step, zero network calls — the whole thing is four
source files and some PNGs.

Status: **v1.3.0, working and tested.** Validated against a live 28-item
Safeway cart, a live Amazon cart, and two live Amazon product pages on
2026-08-24, and a live 25-item Safeway past-order page on 2026-12-07.
`scraper.js` dispatches on hostname; selectors live per-store inside it.
It also exports Safeway **past orders** (receipts): Purchase history → an
order → `/order-account/orders/<id>/item-details`, exported with
`page_type: "order"`.

### Send-to-chat buttons: tried in v1.2.0, removed in v1.2.1

"Send to Claude" / "Send to ChatGPT" buttons (copy the export, then open the
chat's new-conversation page) shipped in v1.2.0 and were removed at the
owner's request in v1.2.1 — they didn't work reliably in practice and weren't
worth debugging. Copy + paste and Download + drag cover the same need. If
this feature is ever revisited, these platform facts were verified on
2026-08-24 — don't re-litigate without re-checking them:

- claude.ai (web) has **no URL-prefill parameter**. The official
  `claude://claude.ai/new?q=` deep link prefills but requires the Claude
  Desktop app and truncates ~14K chars.
- chatgpt.com supports `?q=` but a full cart JSON exceeds practical URL limits.
- Extensions **cannot put a file on the clipboard** (async clipboard API:
  text/plain, text/html, image/png only), so "copy as file" is impossible.
- Both chat apps auto-convert long pastes into an attachment chip, so a pasted
  cart doesn't flood the composer. The guaranteed-file path is Download + drag
  the file into the chat, and the popup's download status says so.
- Do not "fix" this by injecting into claude.ai/chatgpt.com — that would need
  their host permissions and DOM automation of third-party apps, both against
  this project's minimal-permissions stance.

## Layout

```
manifest.json     MV3. permissions: activeTab, scripting, downloads.
scraper.js        Injected into the cart tab. One IIFE; its completion value is
                  the payload chrome.scripting.executeScript returns.
popup.html        UI shell. No inline <script> — MV3 CSP forbids it.
popup.js          Popup controller + the three formatters (toCsv/toMarkdown/toJson).
icons/            16/32/48/128 PNGs, generated, no source file.
tests/            Node test suite, no deps. `npm test`.
tests/fixtures/   Real captured cart DOM text. See "Fixtures" below.
```

Data flow: popup opens → `chrome.tabs.query` gets the active tab → host is
checked against a guard regex → `chrome.scripting.executeScript({files:["scraper.js"]})`
→ scraper returns a payload object → popup formats it → clipboard or download.

There is no background service worker and no content script in the manifest.
Injection happens on click, which is why `activeTab` suffices.

## The two facts that matter most

Both are store-side quirks. Both look like bugs in our code if you don't know
them, and "fixing" either one will silently corrupt every export. There are
regression tests for both in `tests/scraper.test.js` under INVARIANT 1 and 2 —
if you find yourself editing those tests, stop and re-read this section.

**1. "per OUNCE" is usually the package price, not a unit rate.**
Safeway renders `($5.99 / OUNCE)` on a 13.4 oz box of waffles that costs $5.99
in total. It is not $5.99 an ounce. We keep the raw string in
`listed_unit_price`/`listed_unit` for traceability but never compute from it.
`unit_price` is derived from `line_total / quantity`, because the line total is
the one number the page always renders correctly.

Exception: for genuinely weight-priced items (`quantity_unit === "lb"`), the
listed rate *is* real, and we use it.

**2. `.guest-cart-basePrice` holds the ORIGINAL price on quantity-1 sale items.**
On the orange marmalade — $6.99 on sale, $8.49 regular — that element reads
`8.49 ea`. On a quantity-2 item it reads the current unit price instead. It is
inconsistent, so we do not trust it as a price source at all. The regular price
comes from the struck-through `<s>` element; the current price comes from the
line total. Reading `basePrice` directly overstates what the user is paying.

A third, smaller trap: `savings` must only be computed for items that actually
have a strikethrough. An earlier version subtracted a per-pound regular rate
from a per-package line total and produced *negative* savings on the 1.25 lb
chicken thighs. `savings` is asserted `>= 0` for every item in the test suite.

**Amazon has its own two facts** (regression-tested in `tests/amazon.test.js`):

1. **`data-price` is the UNIT price, and there is no per-row line total.** A
   quantity-2 row still renders `$139.99`. `line_total` is computed as
   `unit_price × quantity`; this was verified against the cart's own subtotal
   ($459.99 + 2 × $139.99 = $739.97) on a live cart. Treating the row price as
   a line total would understate multi-quantity carts.
2. **Only `data-itemtype="active"` rows are cart items.** The "Saved for later"
   list uses the same `.sc-list-item` markup with `data-itemtype="saved"` —
   scrape the container class and every saved item leaks into the export.

Also: Amazon's own "Subtotal (3 items)" label counts *units*, not line items.

**The Safeway order-details (receipt) page has one fact of its own**
(regression-tested in `tests/order.test.js` under INVARIANT 3): **its price
element is the LINE TOTAL, not a unit price** — the exact opposite trap from
Amazon. A qty-2 row renders `$6.98` (2 × $3.49), and the strikethrough is the
regular price for the whole line (`$9.78` on that same row). Verified on a
live 25-item order: line totals summed exactly to the page's own Estimated
Subtotal ($167.94) and strike − price summed exactly to its Estimated Savings
($23.68). Treating the price as a unit price would double-count every
multi-quantity row. Weighted items render quantity as `0.56 lb` instead of
`Qty: N`, and the per-lb `unit_price` falls out of line_total / quantity.

## Selectors

Validated against `safeway.com/erums/cart`, 2026-08-24. All Albertsons-platform
sites (Vons, Jewel-Osco, ACME, Shaw's, Randalls, Tom Thumb, Star Market,
Pavilions, Albertsons) run the same Angular app and the same markup.

| Selector | Holds | Example |
| --- | --- | --- |
| `app-cart-item` | one node per line item | — |
| `a.product-name` | full title incl. size | `Kodiak … Waffles Box - 13.4 Oz` |
| `.valign.form-control` | quantity + boilerplate | `2 - click to specify a quantity` |
| `.small.text-muted` | listed unit price, twice | `($5.99 per OUNCE)($5.99 / OUNCE)` |
| `b.guest-cart-item-totalPrice` | line total | `$11.98` |
| `span.guest-cart-basePrice` | see trap 2 above | `$5.99 ea` |
| `.price-div s` | struck regular price | `$6.99 ea` |
| `.price-div small.d-block` | weight flag | `approx` / `approx*` |

`.cart-item-border` is tried as a fallback container. Below that is a text
parser that reads `innerText`; it only recovers name, quantity, and line total,
and the popup warns the user when it runs (`mode === "text-fallback"`).

### Safeway order-details (receipt) selectors

Validated against `safeway.com/order-account/orders/<id>/item-details`,
2026-12-07. A **different app** from the cart (React/Next.js, not Angular),
with CSS-module class hashes like `subItem_price__biVjK` — the hash suffix
changes between builds, so match on the stable prefix with `[class*=...]`:

| Selector | Holds | Example |
| --- | --- | --- |
| `[class*="subItem_subItemContent"]` | one node per line item | — |
| `.col-8` (inside the item) | full title incl. size | `Brami Italian Protein Pasta Curly Macaroni 12 Oz` |
| `[class*="subItem_price"]` | **LINE total** (see the order-page fact above) | `$6.98` on a qty-2 row |
| `[class*="subItem_strikePrice"]` | regular price for the whole line; absent when not on sale | `$9.78` |
| `[class*="subItem_subItemQty"]` | quantity | `Qty: 2` / `0.56 lb` |

The item nodes stay in the DOM even while the "Shopped (N items)" accordion is
collapsed, so the export works without the user expanding it. There is no
listed-unit-price element on this page, so `listed_unit_price` is always null
on order exports. The page also renders its own Order Summary (Items, savings
breakdown, subtotal, taxes/fees, tip) — unused, but the subtotal and savings
lines are the cross-check for any re-derived selectors.

### Amazon selectors

Validated against `amazon.com/gp/cart/view.html` and two product pages,
2026-08-24. Cart page:

| Selector / attribute | Holds | Example |
| --- | --- | --- |
| `div[data-itemtype="active"]` | one node per ACTIVE line item | — |
| `data-asin`, `data-quantity`, `data-price` | machine-readable attrs on that node; `data-price` is the **unit** price | `B0DC5M41MK`, `2`, `139.99` |
| `.sc-grid-item-product-title` | clean title | `Xero Shoes Men's Dillon …, White, 13` |
| `.a-price .a-offscreen` | rendered unit price (fallback) | `$139.99` |
| `.sc-product-variation` | one node per chosen variation | `Size: 13` / `Color: White` |
| `#sc-subtotal-amount-activecart` | cart's own subtotal (unused, good cross-check) | `$739.97` |

Product page: `#productTitle`; price from
`#corePrice_feature_div .a-price .a-offscreen` (then the
`#corePriceDisplay_desktop_feature_div` and `#apex_desktop` variants);
struck list price from `.a-price.a-text-price .a-offscreen`; ASIN from the
`#ASIN` input (fallback: `/dp/` or `/gp/product/` in the URL); chosen variants
from `#variation_*_name .selection`; department from
`#wayfinding-breadcrumbs_feature_div li a` — the one place `category` is real
store data. There is no text fallback for Amazon; a selector break should fail
loudly, not guess.

### Re-deriving selectors after a Safeway redesign

Open a cart page in DevTools and run:

```js
// find the repeating item container
const counts = {};
document.querySelectorAll('*').forEach(el => {
  const c = typeof el.className === 'string' ? el.className : '';
  c.split(/\s+/).filter(Boolean).forEach(n => counts[n] = (counts[n]||0)+1);
});
Object.entries(counts).filter(([,v]) => v >= 10 && v <= 60).sort((a,b)=>b[1]-a[1]).slice(0,25);

// then dump one item's structure
function dump(root, d=0, out=[]) {
  for (const el of root.children) {
    const cls = (typeof el.className==='string'?el.className:'').trim();
    const txt = [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' ');
    out.push('  '.repeat(d) + el.tagName.toLowerCase() + (cls?'.'+cls.split(/\s+/).join('.'):'') + (txt?'  «'+txt+'»':''));
    if (d < 7) dump(el, d+1, out);
  }
  return out;
}
console.log(dump(document.querySelector('app-cart-item')).join('\n'));
```

Then update the table above, the selector list in `scraper.js`'s header comment,
and capture a fresh fixture (below).

## Testing

```bash
npm test          # all suites
node tests/scraper.test.js   # one suite
```

425 assertions across six suites, no dependencies, no browser:

- `scraper.test.js` — runs the **shipped** `scraper.js` in a `vm` against a fake
  DOM built from a real captured cart. Asserts the subtotal reconciles to
  $174.25, both invariants above, weight handling, name/size splitting, graceful
  failure on an empty page, and the legacy-selector fallback.
- `order.test.js` — same approach against a real captured Safeway past order.
  Asserts INVARIANT 3 (price element is the line total), reconciliation of
  subtotal and savings against the page's own Order Summary, `Qty: N` vs
  `0.56 lb` quantity parsing, and that the cart extractor still wins on cart
  pages.
- `amazon.test.js` — same approach against a real captured Amazon cart and two
  product pages. Asserts unit-price × quantity math against the cart's own
  subtotal, saved-for-later exclusion, ASIN capture (attribute and URL
  fallback), variation joining, and breadcrumb categories.
- `categories.test.js` — `eval`s the **shipped** category rules so the test can
  never drift from source. Covers every real product name plus the plural-stem
  and ambiguous-word traps.
- `formatters.test.js` — CSV round-trips through a real parser (commas, quotes),
  Markdown tables keep a constant cell count with escaped pipes, JSON parses.
- `manifest.test.js` — referenced files exist, no over-broad permissions, no
  inline script, scraper `VERSION` matches `manifest.version`, and the popup's
  host guard covers every declared host permission.

Tests read the real source files rather than copies. If you move a function,
`tests/harness.js`'s `extract()` markers may need updating — it throws a clear
message telling you so rather than silently passing.

### Fixtures

`tests/fixtures/safeway-cart-2026-08-24.json` is raw `textContent` captured from
a real cart, one array per item in `selectors` order, with the expected totals
and categories alongside. To capture a new one, run the snippet in the fixture's
`_comment` against a live cart.

`tests/fixtures/safeway-order-2026-12-07.json` is the same for a past order's
item-details page (order id redacted — never commit one). Its `_comment`
holds the capture snippet.

`tests/fixtures/amazon-2026-08-24.json` is the Amazon equivalent: per-item
`data-*` attributes plus selector text for the cart, and selector text, input
values, and breadcrumbs for two product pages. Its `_comment` documents the
shape.

Fixtures are real user cart data. Keep them to grocery items — do not commit a
capture containing an address, order number, or payment detail.

## Conventions

- **ES5-flavored, no transpiler.** `var`, function declarations, no optional
  chaining in `scraper.js` — it runs in whatever the page's Chrome is.
  `popup.js` and tests may use modern syntax; the tests already do.
- **No dependencies.** Not in the extension, not in the test suite. If a change
  seems to need one, it probably doesn't.
- **No network calls, ever.** This is the main privacy claim in the README. Do
  not add analytics, error reporting, or a remote config fetch.
- Bump `manifest.version` **and** `VERSION` in `scraper.js` together —
  `manifest.test.js` enforces it. Bump `package.json` and add a `CHANGELOG.md`
  entry at the same time.
- Run `npm run package` to build the loadable zip.

## The repo

Published at `github.com/adamdexter/cart-export-for-llms` (public, remote
`origin`) on 2026-08-24, with the owner's explicit OK on visibility.

A note on the fixture before adding anything to `tests/fixtures/`: it is a
capture of a real person's grocery cart. It contains only product names and
prices — no address, order number, or payment detail — and any new capture must
stay that clean, because this repo is public.

## Known gaps / roadmap

Roughly in order of value:

1. **Aisle/department from the store, not guessed.** `category` is a keyword
   heuristic and says so in every export. The cart page may expose a real
   department in an API response worth checking — see the network tab on load.
2. **Promotions are partly dropped.** Item-level offers ("FreshPass 5% OFF",
   "$7.69 Each Details") render in the cart but aren't captured. The savings
   math works off the strikethrough, so totals are right, but the *reason* is
   lost.
3. ~~Order history export.~~ Landed in v1.3.0: a single past order's
   item-details page exports with `page_type: "order"`. Still open: exporting
   from the Purchase history *list* (multiple orders at once), and the order
   date isn't captured (it renders on the order-details page, not the
   item-details page we scrape).
4. **Cart subtotal cross-check.** We sum line totals rather than reading the
   store's own subtotal element. Reading both and warning on a mismatch would
   catch a scraper regression at runtime instead of in review.
5. **Other chains.** Amazon (cart + product pages) landed in v1.1.0; Kroger,
   Instacart, and Amazon Fresh still have different markup. The hostname
   dispatch in `scraper.js` is the pattern to extend.
6. **Firefox.** MV3 support differs; `chrome.*` would need an `browser.*` shim.

## Non-goals

- Modifying the cart. This extension reads; it never adds, removes, or checks
  out. Keep it that way — it's why `activeTab` is the only host access needed.
- Publishing to the Chrome Web Store. It loads unpacked; that's the intended
  distribution.
