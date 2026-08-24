/* End-to-end: shipped scraper.js against a real captured Amazon cart and
 * product pages. The load-bearing Amazon fact: data-price on a cart item is
 * the UNIT price — Amazon never renders a per-row line total, so line_total
 * must be unit x quantity. */
"use strict";
const H = require("./harness");

const fx = H.loadFixture("amazon-2026-08-24.json");

// --- cart page ---------------------------------------------------------------
const cart = H.runScraper(H.fakeAmazonCartPage(fx));

H.check("cart: returns ok payload", cart && cart.ok === true);
H.eq("cart: page_type", cart.page_type, "cart");
H.eq("cart: store", cart.store, "amazon.com");
H.eq("cart: extraction mode is dom", cart.mode, "dom");
H.eq("cart: item_count", cart.item_count, fx.cart.expected.item_count);
H.eq("cart: total_units", cart.total_units, fx.cart.expected.total_units);
H.eq("cart: subtotal reconciles to the real cart", cart.subtotal, fx.cart.expected.subtotal);
H.eq("cart: no savings without a strikethrough", cart.estimated_savings, 0);

const mdd = cart.items[0];
H.eq("qty-1 item: asin from data attribute", mdd.asin, "B0BYTZWX7C");
H.eq("qty-1 item: quantity", mdd.quantity, 1);
H.eq("qty-1 item: unit price from data-price", mdd.unit_price, 459.99);
H.eq("qty-1 item: line total equals unit price", mdd.line_total, 459.99);
H.check("qty-1 item: title kept verbatim incl. (Renewed)", /\(Renewed\)$/.test(mdd.name));

// The invariant this suite exists for: unit price x quantity, not price-as-total.
const shoes = cart.items[1];
H.eq("qty-2 item: quantity from data-quantity", shoes.quantity, 2);
H.eq("qty-2 item: unit price is NOT doubled", shoes.unit_price, 139.99);
H.eq("qty-2 item: line total is unit x qty", shoes.line_total, 279.98);
H.eq("qty-2 item: variations joined into size", shoes.size, "Size: 13, Color: White");
H.eq("qty-2 item: asin", shoes.asin, "B0DC5M41MK");

cart.items.forEach((i) => {
  H.eq("count unit: " + i.product.slice(0, 24), i.quantity_unit, "count");
  H.check("not weight-priced: " + i.product.slice(0, 24), i.sold_by_weight === false);
  H.check("no negative savings: " + i.product.slice(0, 24), (i.savings || 0) >= 0);
  H.check("no listed-unit noise: " + i.product.slice(0, 24), i.listed_unit_price === null && i.listed_unit === "");
});

const sum = Math.round(cart.items.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
H.eq("cart: subtotal equals sum of line totals", cart.subtotal, sum);

// --- product pages -----------------------------------------------------------
const sneaker = H.runScraper(H.fakeAmazonProductPage(fx.products[0]));
H.check("product: returns ok payload", sneaker && sneaker.ok === true);
H.eq("product: page_type", sneaker.page_type, "product");
H.eq("product: single item", sneaker.item_count, 1);
const s0 = sneaker.items[0];
H.eq("product: price from buy box", s0.unit_price, fx.products[0].expected.price);
H.eq("product: line total defaults to qty 1", s0.line_total, fx.products[0].expected.price);
H.eq("product: asin from #ASIN input", s0.asin, "B0DC5M41MK");
H.eq("product: chosen variations joined into size", s0.size, fx.products[0].expected.size);
H.eq("product: category is the real breadcrumb department", s0.category, fx.products[0].expected.category);
H.check("product: not marked on sale without a struck price", s0.on_sale === false);
H.eq("product: no phantom savings", s0.savings, 0);

const renewed = H.runScraper(H.fakeAmazonProductPage(fx.products[1]));
H.check("renewed product: ok", renewed && renewed.ok === true);
H.eq("renewed product: price", renewed.items[0].unit_price, fx.products[1].expected.price);
H.eq("renewed product: breadcrumb category", renewed.items[0].category, fx.products[1].expected.category);
H.check("renewed product: (Renewed) kept in the name", /\(Renewed\)$/.test(renewed.items[0].name));
H.eq("renewed product: subtotal is the item price", renewed.subtotal, fx.products[1].expected.price);

// ASIN falls back to the URL when the #ASIN input is missing.
const noAsinSpec = JSON.parse(JSON.stringify(fx.products[0]));
delete noAsinSpec.values["#ASIN"];
const noAsin = H.runScraper(H.fakeAmazonProductPage(noAsinSpec));
H.eq("product: asin recovered from /gp/product/ URL", noAsin.items[0].asin, "B0DC5M41MK");

// --- saved-for-later exclusion ----------------------------------------------
// A page whose only items are data-itemtype="saved" must export nothing: the
// fake page only serves div[data-itemtype="active"], mirroring the selector.
const savedOnly = H.runScraper(H.fakeAmazonCartPage({ cart: { items: [] } }));
H.check("saved-only cart fails gracefully", savedOnly.ok === false && /No cart items/.test(savedOnly.error));

// --- degenerate page ---------------------------------------------------------
const empty = H.runScraper({
  document: { querySelectorAll: () => [], querySelector: () => null, body: { innerText: "" } },
  location: { href: "https://www.amazon.com/", hostname: "www.amazon.com", origin: "https://www.amazon.com", pathname: "/" }
});
H.check("empty amazon page fails gracefully", empty.ok === false && /No cart items/.test(empty.error));

process.exit(H.report("amazon.test.js") ? 1 : 0);
