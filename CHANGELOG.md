# Changelog

Versions are kept in lock-step across `manifest.json`, `VERSION` in
`scraper.js`, and `package.json` — `tests/manifest.test.js` enforces the first
two. Dates are the dates the version landed on `main`.

## 1.3.0 — 2026-12-07

- **Safeway/Albertsons past-order (receipt) export.** Open a past order's
  *Your order* page (Purchase history → an order →
  `/order-account/orders/<id>/item-details`) and export it like a cart; the
  payload carries `page_type: "order"` and downloads are named `order-…`.
  Handy as a "what I usually buy" file for an agent.
- The order page is a different app from the cart (React, CSS-module class
  hashes), with its own pricing trap, now regression-tested as INVARIANT 3:
  its price element is the **line total**, not a unit price, and the
  strikethrough is the regular price for the whole line. Both were reconciled
  to the cent against a live order's own summary. Weighted items render
  `0.56 lb` instead of `Qty: N` and are handled.
- New fixture (`tests/fixtures/safeway-order-2026-12-07.json`) and test suite
  (`tests/order.test.js`); the suite now totals 425 assertions across six
  suites.

## 1.2.1 — 2026-08-24

- Removed the "Send to Claude" / "Send to ChatGPT" buttons added in 1.2.0 —
  unreliable in practice; Copy + paste and Download + drag cover the same
  need. The platform facts behind the removal are recorded in CLAUDE.md.

## 1.2.0 — 2026-08-24

- Added "Send to Claude" / "Send to ChatGPT" buttons (copy the export, then
  open the chat's new-conversation page). Removed again in 1.2.1.

## 1.1.0 — 2026-08-24

- **Amazon support**: the cart page (active items only — "Saved for later"
  never leaks into an export; `line_total` computed as unit × quantity and
  verified against the cart's own subtotal) and any product page (single-item
  export with real breadcrumb department, ASIN, and chosen variations).

## 1.0.1 — 2026-08-24

- JSON is the default output format (LLMs parse it most reliably).
- Documented `unit_price` rounding: `quantity × unit_price` may differ from
  `line_total` by a cent; `line_total` is authoritative.

## 1.0.0 — 2026-08-24

- Initial release: exports a Safeway/Albertsons-family cart as JSON, Markdown,
  or CSV, with the two store-side pricing quirks ("per OUNCE" package prices,
  untrustworthy `basePrice`) handled and regression-tested.
