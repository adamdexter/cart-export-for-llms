/* End-to-end: shipped scraper.js against a real captured Safeway cart. */
"use strict";
const H = require("./harness");

const fx = H.loadFixture("safeway-cart-2026-08-24.json");
const cart = H.runScraper(H.fakePage(fx));

H.check("returns ok payload", cart && cart.ok === true);
H.eq("item_count", cart.item_count, fx.expected.item_count);
H.eq("subtotal reconciles to the real cart", cart.subtotal, fx.expected.subtotal);
H.eq("estimated_savings", cart.estimated_savings, fx.expected.estimated_savings);
H.eq("total_units", cart.total_units, fx.expected.total_units);
H.eq("extraction mode is dom (not fallback)", cart.mode, "dom");

const by = (name) => cart.items.find((i) => i.product.indexOf(name) === 0);

// --- INVARIANT 1 ------------------------------------------------------------
// Safeway prints "($5.99 / OUNCE)" on a 13.4 oz box that costs $5.99 total.
// listed_unit_price keeps the raw value; unit_price must come from the line total.
const kodiak = by("Kodiak");
H.eq("packaged: unit_price from line total", kodiak.unit_price, 5.99);
H.eq("packaged: listed value preserved verbatim", kodiak.listed_unit_price, 5.99);
H.eq("packaged: listed unit preserved", kodiak.listed_unit, "OUNCE");
H.eq("packaged: qty parsed", kodiak.quantity, 2);
H.eq("packaged: line total", kodiak.line_total, 11.98);
H.eq("packaged: regular price from strikethrough", kodiak.regular_unit_price, 6.99);
H.check("packaged: flagged on sale", kodiak.on_sale === true);
H.eq("packaged: savings", kodiak.savings, 2);

// --- INVARIANT 2 ------------------------------------------------------------
// On qty-1 sale items .guest-cart-basePrice holds the ORIGINAL price, not the
// sale price. Trusting it would overstate the cart. Marmalade: pays 6.99, base
// element says 8.49.
const jam = by("Bonne Maman");
H.eq("qty-1 sale: unit_price is what you pay", jam.unit_price, 6.99);
H.eq("qty-1 sale: regular price is the struck one", jam.regular_unit_price, 8.49);
H.eq("qty-1 sale: savings", jam.savings, 1.5);
H.check("qty-1 sale: flagged", jam.on_sale === true);

// --- weight-priced items ----------------------------------------------------
const carrots = by("Carrots");
H.eq("weighted: fractional qty parsed", carrots.quantity, 0.5);
H.eq("weighted: unit is lb", carrots.quantity_unit, "lb");
H.eq("weighted: unit_price is the true per-lb rate", carrots.unit_price, 1.49);
H.eq("weighted: line total", carrots.line_total, 0.74);
H.check("weighted: flagged sold_by_weight", carrots.sold_by_weight === true);

const thighs = by("Rocky");
H.check("weighted package: flagged sold_by_weight", thighs.sold_by_weight === true);
H.eq("weighted package: unit_price is the package price", thighs.unit_price, 12.49);
H.eq("weighted package: no phantom savings", thighs.savings, 0);
H.check("weighted package: not on sale", thighs.on_sale === false);

// --- name/size splitting ----------------------------------------------------
H.eq("size split on dash", kodiak.size, "13.4 Oz");
H.eq("product name without size", kodiak.product, "Kodiak Buttermilk & Vanilla Power Waffles Box");
H.eq("size split without dash", by("Green Onions").size, "1 Bunch");
H.eq("no size present", carrots.size, "");
H.eq("count size", by("Lucerne").size, "18 Count");

// --- no negative / null money ----------------------------------------------
cart.items.forEach((i) => {
  H.check("line_total present: " + i.product.slice(0, 24), typeof i.line_total === "number");
  H.check("no negative savings: " + i.product.slice(0, 24), (i.savings || 0) >= 0);
});

// --- subtotal is the sum of the parts ---------------------------------------
const sum = Math.round(cart.items.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
H.eq("subtotal equals sum of line totals", cart.subtotal, sum);

// --- degenerate pages -------------------------------------------------------
const empty = H.runScraper({
  document: { querySelectorAll: () => [], querySelector: () => null, body: { innerText: "" } },
  location: { href: "x", hostname: "www.safeway.com", origin: "https://www.safeway.com", pathname: "/" }
});
H.check("empty page fails gracefully", empty.ok === false && /No cart items/.test(empty.error));

// legacy markup: falls back from app-cart-item to .cart-item-border
const legacy = H.runScraper(H.fakePage(fx, { itemSelector: ".cart-item-border" }));
H.eq("legacy selector fallback still parses", legacy.item_count, fx.expected.item_count);

process.exit(H.report("scraper.test.js") ? 1 : 0);
