/* End-to-end: shipped scraper.js against a real captured Safeway order
 * (/order-account/orders/<id>/item-details — the "receipt" page). */
"use strict";
const H = require("./harness");

const fx = H.loadFixture("safeway-order-2026-12-07.json");
const page = H.fakePage(fx, {
  itemSelector: '[class*="subItem_subItemContent"]',
  pathname: "/order-account/orders/0/item-details"
});
const order = H.runScraper(page);

H.check("returns ok payload", order && order.ok === true);
H.eq("page_type is order", order.page_type, "order");
H.eq("extraction mode is dom (not fallback)", order.mode, "dom");
H.eq("item_count", order.item_count, fx.expected.item_count);
H.eq("total_units", order.total_units, fx.expected.total_units);

// --- INVARIANT 3 (order pages) ----------------------------------------------
// Unlike the cart page, the order page's price element is the LINE TOTAL, not
// a unit price: the qty-2 Brami row renders $6.98 (2 x $3.49), and the strike
// is the regular price for the whole line ($9.78). Treating it as a unit price
// would double-count multi-quantity rows. Proof: line totals sum exactly to
// the page's own Estimated Subtotal, and strike - price sums exactly to its
// Estimated Savings (both read off the live order this fixture captured).
H.eq("subtotal reconciles to the page's own Estimated Subtotal",
  order.subtotal, fx.expected.subtotal);
H.eq("estimated_savings reconciles to the page's own Estimated Savings",
  order.estimated_savings, fx.expected.estimated_savings);

const by = (name) => order.items.find((i) => i.product.indexOf(name) === 0);

const brami = by("Brami");
H.eq("qty-2 row: price element is the line total", brami.line_total, 6.98);
H.eq("qty-2 row: unit_price derived as line/qty", brami.unit_price, 3.49);
H.eq("qty-2 row: strike is the regular LINE price", brami.regular_unit_price, 4.89);
H.check("qty-2 row: flagged on sale", brami.on_sale === true);
H.eq("qty-2 row: savings is strike - line", brami.savings, 2.8);

const fage = by("FAGE");
H.eq("qty-6 row: quantity parsed from 'Qty: 6'", fage.quantity, 6);
H.eq("qty-6 row: unit_price", fage.unit_price, 1.39);
H.eq("qty-6 row: regular_unit_price", fage.regular_unit_price, 1.99);
H.eq("qty-6 row: savings", fage.savings, 3.6);

// --- no strikethrough = not on sale ------------------------------------------
const kodiak = by("Kodiak");
H.check("no strike: not on sale", kodiak.on_sale === false);
H.eq("no strike: zero savings", kodiak.savings, 0);
H.eq("no strike: regular equals paid", kodiak.regular_unit_price, 6.99);

// --- weight-priced items ("0.56 lb" instead of "Qty: N") ---------------------
const carrots = by("Carrots");
H.eq("weighted: fractional qty parsed", carrots.quantity, 0.56);
H.eq("weighted: unit is lb", carrots.quantity_unit, "lb");
H.eq("weighted: line total", carrots.line_total, 0.83);
H.eq("weighted: unit_price is the per-lb rate", carrots.unit_price, 1.48);
H.check("weighted: flagged sold_by_weight", carrots.sold_by_weight === true);

// --- orders never claim a listed unit rate -----------------------------------
order.items.forEach((i) => {
  H.check("no listed_unit_price: " + i.product.slice(0, 24), i.listed_unit_price === null);
  H.check("line_total present: " + i.product.slice(0, 24), typeof i.line_total === "number");
  H.check("no negative savings: " + i.product.slice(0, 24), (i.savings || 0) >= 0);
});

// --- subtotal is the sum of the parts ----------------------------------------
const sum = Math.round(order.items.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
H.eq("subtotal equals sum of line totals", order.subtotal, sum);

// --- name/size splitting carries over ----------------------------------------
H.eq("size split on dash", kodiak.size, "13.4 Oz");
H.eq("no size present", carrots.size, "");

// --- the cart extractor still wins on cart pages ------------------------------
// (same fixture shape, cart selector: order extractor must not shadow it)
const cartFx = H.loadFixture("safeway-cart-2026-08-24.json");
const cartPage = H.runScraper(H.fakePage(cartFx));
H.eq("cart page still exports as page_type cart", cartPage.page_type, "cart");

process.exit(H.report("order.test.js") ? 1 : 0);
