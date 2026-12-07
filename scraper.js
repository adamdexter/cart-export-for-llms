/* Cart Export for LLMs — page scraper.
 * Injected into the cart tab by popup.js. The final expression is returned
 * to the popup as the InjectionResult, so this file ends with an IIFE.
 * Dispatches on hostname: Albertsons-platform stores vs Amazon.
 *
 * Albertsons selector notes (validated against safeway.com/erums/cart, Aug 2026):
 *   app-cart-item                    one node per line item
 *   a.product-name                   "Kodiak ... Waffles Box - 13.4 Oz"
 *   .valign.form-control             "2 - click to specify a quantity"
 *   .small.text-muted                "($5.99 per OUNCE)($5.99 / OUNCE)"
 *   b.guest-cart-item-totalPrice     "$11.98"   line total
 *   span.guest-cart-basePrice        "$5.99 ea" current unit price
 *   .price-div s                     "$6.99 ea" struck-through regular price
 *   .price-div small.d-block         "approx" / "approx*"  sold by weight
 *
 * Albertsons order-details notes (validated against
 * safeway.com/order-account/orders/<id>/item-details, Dec 2026). A different
 * app from the cart (React, CSS-module class hashes), so selectors match on
 * the stable class prefix, not the build hash:
 *   [class*="subItem_subItemContent"]  one node per line item (stay in the
 *                                      DOM even when the "Shopped" accordion
 *                                      is collapsed)
 *   .col-8 (inside the item)           full title incl. size
 *   [class*="subItem_price"]           LINE TOTAL — qty-aware, unlike the
 *                                      cart page. Sums exactly to the page's
 *                                      own Estimated Subtotal.
 *   [class*="subItem_strikePrice"]     regular price for the WHOLE LINE
 *                                      (e.g. "$9.78" on a qty-2 row); absent
 *                                      when not on sale. strike - price sums
 *                                      exactly to the page's Estimated Savings.
 *   [class*="subItem_subItemQty"]      "Qty: 2", or "0.56 lb" for weighted
 *
 * Amazon cart notes (validated against amazon.com/gp/cart/view.html, Aug 2026):
 *   div[data-itemtype="active"]      one node per ACTIVE line item; saved-for-
 *                                    later items are data-itemtype="saved" and
 *                                    must not be exported
 *   data-asin / data-quantity / data-price   machine-readable attributes on the
 *                                    item node; data-price is the UNIT price —
 *                                    the row never renders a line total, so
 *                                    line_total is unit x quantity
 *   .sc-grid-item-product-title      clean title (no "Opens in a new tab")
 *   .a-price .a-offscreen            rendered unit price, fallback for data-price
 *   .sc-product-variation            "Size: 13", "Color: White" list items
 *
 * Amazon product page notes (same date):
 *   #productTitle                             title
 *   #corePrice_feature_div .a-price .a-offscreen   buy-box price (also try
 *     #corePriceDisplay_desktop_feature_div and #apex_desktop variants)
 *   .a-price.a-text-price .a-offscreen        struck-through list price
 *   #ASIN (input value)                       ASIN; else parse /dp/ or
 *                                             /gp/product/ from the URL
 *   #variation_*_name .selection              chosen size/color/style
 *   #wayfinding-breadcrumbs_feature_div li a  REAL department breadcrumbs —
 *                                             the one page where category is
 *                                             store data, not a guess
 */
(function () {
  "use strict";

  var VERSION = "1.3.0";

  function clean(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  }

  function money(s) {
    var m = clean(s).match(/-?\$?\s*(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : null;
  }

  function round2(n) {
    return n == null ? null : Math.round(n * 100) / 100;
  }

  // ---- name / size ---------------------------------------------------------
  // "Kodiak Buttermilk & Vanilla Power Waffles Box - 13.4 Oz"
  //   -> product "Kodiak Buttermilk & Vanilla Power Waffles Box", size "13.4 Oz"
  function splitSize(fullName) {
    var m = fullName.match(
      /^(.*?)[\s-]+[-–]\s*((?:\d+(?:\.\d+)?|approx\.?)\s*(?:oz|ounce|lb|lbs|pound|ct|count|pk|pack|gal|qt|pt|fl\s*oz|ml|l|g|kg|each|bunch|dozen)\b.*)$/i
    );
    if (m) return { product: clean(m[1]), size: clean(m[2]) };
    // trailing size with no dash: "Green Onions 1 Bunch", "Brami ... 12 Oz"
    var m2 = fullName.match(
      /^(.*?)\s+(\d+(?:\.\d+)?\s*(?:oz|ounce|lb|lbs|ct|count|bunch|dozen|pack|pk)\b\.?)$/i
    );
    if (m2) return { product: clean(m2[1]), size: clean(m2[2]) };
    return { product: fullName, size: "" };
  }

  // ---- quantity ------------------------------------------------------------
  // "2"  |  "0.5 LB0.5 lb"  |  "3"
  function parseQty(raw) {
    var t = clean(raw).replace(/-?\s*click to specify a quantity/gi, "").trim();
    var num = t.match(/(\d+(?:\.\d+)?)/);
    var qty = num ? parseFloat(num[1]) : 1;
    var byWeight = /\b(lb|lbs|pound|oz|kg)\b/i.test(t);
    var unit = byWeight ? (t.match(/\b(lb|lbs|pound|kg|oz)\b/i) || [, "lb"])[1].toLowerCase() : "count";
    return { quantity: qty, quantity_unit: unit === "lbs" || unit === "pound" ? "lb" : unit };
  }

  // ---- listed unit price ---------------------------------------------------
  // "($5.99 per OUNCE)($5.99 / OUNCE)" -> { price: 5.99, unit: "OUNCE" }
  // NOTE: for packaged goods Safeway labels the *package* price as "per OUNCE".
  // We surface it verbatim as listed_* and never treat it as a true unit rate.
  function parseListed(raw) {
    var t = clean(raw);
    var m = t.match(/\$\s*(\d+(?:\.\d+)?)\s*\/\s*([A-Za-z .]+?)\)/);
    if (!m) m = t.match(/\$\s*(\d+(?:\.\d+)?)\s*per\s+([A-Za-z .]+?)\)/i);
    return m
      ? { price: parseFloat(m[1]), unit: clean(m[2]).toUpperCase() }
      : { price: null, unit: "" };
  }

  // ---- heuristic category --------------------------------------------------
  // Ordered most-specific first: a jar of orange marmalade must land in Pantry
  // before the Produce rule sees the word "orange". Stems use \\w* so that
  // "blueberr" matches "blueberries" and "carrot" matches "carrots".
  var CATEGORY_RULES = [
    ["Household", /\b(?:paper towel|toilet|detergent|soap|cleaner|bleach|trash bag|aluminum foil|plastic wrap|sponge|napkin|tissue)\w*/i],
    ["Beverages", /\b(?:sparkling water|soda|juice|coffee|espresso|tea|seltzer|kombucha|beer|wine|cider|cola|lemonade)\w*/i],
    ["Frozen",    /\b(?:frozen|waffle|ice cream|popsicle|pizza)\w*/i],
    ["Bakery",    /\b(?:bread|bagel|tortilla|muffin|croissant|baguette|sourdough|pita|naan|brioche|pastry|cake)\w*/i],
    ["Dairy",     /\b(?:milk|cream|butter|cheese|yogurt|yoghurt|egg|kefir|ghee|mozzarella|cheddar|parmesan|feta|half.and.half|sour cream|cottage)\w*/i],
    ["Meat",      /\b(?:chicken|beef|pork|turkey|lamb|bacon|sausage|steak|brisket|tenderloin|salmon|tuna|shrimp|cod|tilapia|halibut|seafood|scallop|crab|ground (?:beef|chicken|turkey|pork))\w*/i],
    ["Pantry",    /\b(?:pasta|macaroni|spaghetti|rice|quinoa|couscous|lentil|flour|sugar|salt|olive oil|vinegar|sauce|marinara|salsa|soup|broth|stock|cereal|oatmeal|granola|honey|syrup|jam|jelly|marmalade|spice|seasoning|canned|crushed tomato|tomato paste|cracker|peanut butter|almond butter)\w*/i],
    ["Produce",   /\b(?:avocado|banana|apple|orange|lemon|lime|berry|berries|blueberr|blackberr|strawberr|raspberr|grape|melon|kale|spinach|lettuce|romaine|arugula|broccoli|cauliflower|carrot|celery|cucumber|zucchini|squash|pepper|onion|shallot|garlic|potato|tomato|mushroom|cilantro|parsley|basil|mint|dill|sprout|green bean|asparagus|cabbage|ginger|scallion|leek|radish|beet|peach|pear|plum|mango|pineapple|cherr|produce|organic greens)\w*/i],
    ["Pantry",    /\b(?:bean|nut|almond|cashew|walnut|pecan|oat|chip|snack|bar|oil)\w*/i]
  ];

  function guessCategory(name) {
    for (var i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i][1].test(name)) return CATEGORY_RULES[i][0];
    }
    return "Other";
  }

  // ---- primary DOM extraction ---------------------------------------------
  function extractFromDom() {
    var nodes = document.querySelectorAll("app-cart-item");
    if (!nodes.length) nodes = document.querySelectorAll(".cart-item-border");
    if (!nodes.length) return null;

    var items = [];
    Array.prototype.forEach.call(nodes, function (el) {
      var g = function (sel) {
        var n = el.querySelector(sel);
        return n ? clean(n.textContent) : "";
      };

      var fullName = g("a.product-name") || g(".product-name") || g(".item-name");
      if (!fullName) return;

      var q = parseQty(g(".valign.form-control"));
      var listed = parseListed(g(".small.text-muted"));
      var lineTotal = money(g(".guest-cart-item-totalPrice"));
      var strike = money(g(".price-div s"));
      var base = money(g(".guest-cart-basePrice"));
      var approx = /approx/i.test(g(".price-div small.d-block"));
      var parts = splitSize(fullName);

      // Effective unit price: derive from the line total, which is the one
      // number Safeway always renders correctly. basePrice is unreliable —
      // on qty-1 sale items it shows the ORIGINAL price, not the sale price.
      var unitPrice;
      if (q.quantity_unit !== "count" && listed.price != null) {
        unitPrice = listed.price; // true per-lb rate for weighted items
      } else if (lineTotal != null && q.quantity > 0) {
        unitPrice = round2(lineTotal / q.quantity);
      } else {
        unitPrice = base;
      }

      var regular = strike != null ? strike : unitPrice;
      var onSale = strike != null && unitPrice != null && strike > unitPrice;
      var savings =
        onSale && lineTotal != null
          ? round2(regular * q.quantity - lineTotal)
          : 0;

      items.push({
        name: fullName,
        product: parts.product,
        size: parts.size,
        asin: null,
        quantity: q.quantity,
        quantity_unit: q.quantity_unit,
        unit_price: unitPrice,
        line_total: lineTotal,
        regular_unit_price: regular,
        on_sale: onSale,
        savings: savings,
        sold_by_weight: approx,
        listed_unit_price: listed.price,
        listed_unit: listed.unit,
        category: guessCategory(fullName)
      });
    });

    return items.length ? items : null;
  }

  // ---- Albertsons order details (receipt) ----------------------------------
  // /order-account/orders/<id>/item-details — a past order, not the cart.
  // Different app, different price semantics: [class*="subItem_price"] is the
  // LINE TOTAL (a qty-2 row shows $6.98, i.e. 2 x $3.49) and the strikethrough
  // is the regular price for the whole line ($9.78 on that same row). Both
  // were reconciled against the page's own Order Summary (Estimated Subtotal
  // and Estimated Savings matched to the cent on a live 25-item order).
  function extractOrderDetails() {
    var nodes = document.querySelectorAll('[class*="subItem_subItemContent"]');
    if (!nodes.length) return null;

    var items = [];
    Array.prototype.forEach.call(nodes, function (el) {
      var g = function (sel) {
        var n = el.querySelector(sel);
        return n ? clean(n.textContent) : "";
      };

      var fullName = g(".col-8");
      if (!fullName) return;

      var q = parseQty(g('[class*="subItem_subItemQty"]')); // "Qty: 2" | "0.56 lb"
      var lineTotal = money(g('[class*="subItem_price"]'));
      var strike = money(g('[class*="subItem_strikePrice"]')); // regular LINE total
      var parts = splitSize(fullName);

      var unitPrice =
        lineTotal != null && q.quantity > 0 ? round2(lineTotal / q.quantity) : lineTotal;
      var regular =
        strike != null && q.quantity > 0 ? round2(strike / q.quantity) : unitPrice;
      var onSale = strike != null && lineTotal != null && strike > lineTotal;
      var savings = onSale ? round2(strike - lineTotal) : 0;

      items.push({
        name: fullName,
        product: parts.product,
        size: parts.size,
        asin: null,
        quantity: q.quantity,
        quantity_unit: q.quantity_unit,
        unit_price: unitPrice,
        line_total: lineTotal,
        regular_unit_price: regular,
        on_sale: onSale,
        savings: savings,
        sold_by_weight: q.quantity_unit !== "count",
        listed_unit_price: null,
        listed_unit: "",
        category: guessCategory(fullName)
      });
    });

    return items.length ? items : null;
  }

  // ---- fallback: parse rendered text --------------------------------------
  // Used if Safeway ships a markup change that breaks the selectors above.
  // Much coarser: name, quantity, line total only.
  function extractFromText() {
    var root = document.querySelector("article") || document.body;
    var lines = clean(root.innerText || "").split(/(?=\b[A-Z])/);
    var text = (root.innerText || "").split("\n").map(clean).filter(Boolean);
    var items = [];
    for (var i = 0; i < text.length; i++) {
      if (/click to specify a quantity/i.test(text[i])) {
        var qty = parseQty(text[i]);
        var name = "";
        for (var b = i - 1; b >= 0 && b > i - 8; b--) {
          if (text[b] && !/^\$|per |\/ |^\d+$|original price/i.test(text[b])) {
            name = text[b];
            break;
          }
        }
        var total = null;
        for (var f = i + 1; f < text.length && f < i + 5; f++) {
          var v = money(text[f]);
          if (v != null && /^\$/.test(text[f])) { total = v; break; }
        }
        if (name) {
          var p = splitSize(name);
          items.push({
            name: name, product: p.product, size: p.size, asin: null,
            quantity: qty.quantity, quantity_unit: qty.quantity_unit,
            unit_price: total != null && qty.quantity ? round2(total / qty.quantity) : null,
            line_total: total, regular_unit_price: null, on_sale: false, savings: 0,
            sold_by_weight: false, listed_unit_price: null, listed_unit: "",
            category: guessCategory(name)
          });
        }
      }
    }
    return items.length ? items : null;
  }

  // ---- Amazon cart ---------------------------------------------------------
  // Active items carry data-asin / data-quantity / data-price. data-price is
  // the UNIT price — Amazon never renders a per-row line total, so we compute
  // it. Saved-for-later items are data-itemtype="saved" and are excluded.
  function extractAmazonCart() {
    var nodes = document.querySelectorAll('div[data-itemtype="active"]');
    if (!nodes.length) return null;

    var items = [];
    Array.prototype.forEach.call(nodes, function (el) {
      var g = function (sel) {
        var n = el.querySelector(sel);
        return n ? clean(n.textContent) : "";
      };

      var fullName = g(".sc-grid-item-product-title") ||
        g(".sc-product-title").replace(/Opens in a new tab$/i, "").trim();
      if (!fullName) return;

      var qty = parseFloat(el.getAttribute("data-quantity"));
      if (isNaN(qty) || qty <= 0) qty = 1;
      var unit = parseFloat(el.getAttribute("data-price"));
      if (isNaN(unit)) unit = money(g(".a-price .a-offscreen"));

      var variations = [];
      Array.prototype.forEach.call(el.querySelectorAll(".sc-product-variation"), function (v) {
        variations.push(clean(v.textContent));
      });
      var parts = splitSize(fullName);

      items.push({
        name: fullName,
        product: parts.product,
        size: variations.length ? variations.join(", ") : parts.size,
        asin: el.getAttribute("data-asin") || null,
        quantity: qty,
        quantity_unit: "count",
        unit_price: unit,
        line_total: unit != null ? round2(unit * qty) : null,
        regular_unit_price: unit,
        on_sale: false,
        savings: 0,
        sold_by_weight: false,
        listed_unit_price: null,
        listed_unit: "",
        category: guessCategory(fullName)
      });
    });

    return items.length ? items : null;
  }

  // ---- Amazon product page -------------------------------------------------
  // A single-item "cart": the open product with its chosen quantity/variant.
  // Breadcrumbs are the one place category is real store data, not a guess.
  function extractAmazonProduct() {
    var titleEl = document.querySelector("#productTitle");
    if (!titleEl) return null;

    var g = function (sel) {
      var n = document.querySelector(sel);
      return n ? clean(n.textContent) : "";
    };

    var fullName = clean(titleEl.textContent);
    var price = money(g("#corePrice_feature_div .a-price .a-offscreen"));
    if (price == null) price = money(g("#corePriceDisplay_desktop_feature_div .a-price .a-offscreen"));
    if (price == null) price = money(g("#apex_desktop .a-price .a-offscreen"));
    var strike = money(g("#corePrice_feature_div .a-price.a-text-price .a-offscreen"));
    if (strike == null) strike = money(g("#corePriceDisplay_desktop_feature_div .a-price.a-text-price .a-offscreen"));
    if (strike == null) strike = money(g(".basisPrice .a-offscreen"));

    var qEl = document.querySelector("#quantity");
    var qty = qEl && qEl.value ? parseFloat(qEl.value) : 1;
    if (isNaN(qty) || qty <= 0) qty = 1;

    var asinEl = document.querySelector("#ASIN");
    var asin = asinEl && asinEl.value ? asinEl.value
      : (location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/) || [null, null])[1];

    var variations = [];
    var dims = ["size_name", "color_name", "style_name", "pattern_name"];
    for (var i = 0; i < dims.length; i++) {
      var v = g("#variation_" + dims[i] + " .selection");
      if (v) {
        var label = dims[i].replace("_name", "");
        variations.push(label.charAt(0).toUpperCase() + label.slice(1) + ": " + v);
      }
    }

    var crumbs = document.querySelectorAll("#wayfinding-breadcrumbs_feature_div li a");
    var category = crumbs.length
      ? clean(crumbs[crumbs.length - 1].textContent)
      : guessCategory(fullName);

    var parts = splitSize(fullName);
    var onSale = strike != null && price != null && strike > price;

    return [{
      name: fullName,
      product: parts.product,
      size: variations.length ? variations.join(", ") : parts.size,
      asin: asin || null,
      quantity: qty,
      quantity_unit: "count",
      unit_price: price,
      line_total: price != null ? round2(price * qty) : null,
      regular_unit_price: strike != null ? strike : price,
      on_sale: onSale,
      savings: onSale ? round2((strike - price) * qty) : 0,
      sold_by_weight: false,
      listed_unit_price: null,
      listed_unit: "",
      category: category
    }];
  }

  // ---- assemble ------------------------------------------------------------
  var isAmazon = /(^|\.)amazon\.com$/i.test(location.hostname);
  var mode = "dom";
  var pageType = "cart";
  var items;
  if (isAmazon) {
    items = extractAmazonCart();
    if (!items) {
      items = extractAmazonProduct();
      if (items) pageType = "product";
    }
  } else {
    items = extractFromDom();
    if (!items) {
      items = extractOrderDetails();
      if (items) pageType = "order";
    }
    if (!items) { items = extractFromText(); mode = "text-fallback"; }
  }
  if (!items) {
    return {
      ok: false,
      error:
        "No cart items found on this page. Open your cart, a past order's item details, or an Amazon product page and make sure it has finished loading, then try again.",
      url: location.href
    };
  }

  var subtotal = round2(
    items.reduce(function (s, it) { return s + (it.line_total || 0); }, 0)
  );
  var savings = round2(
    items.reduce(function (s, it) { return s + (it.savings || 0); }, 0)
  );
  var units = round2(
    items.reduce(function (s, it) { return s + (it.quantity || 0); }, 0)
  );

  return {
    ok: true,
    scraper_version: VERSION,
    mode: mode,
    page_type: pageType,
    store: location.hostname.replace(/^www\./, ""),
    url: location.origin + location.pathname,
    exported_at: new Date().toISOString(),
    item_count: items.length,
    total_units: units,
    subtotal: subtotal,
    estimated_savings: savings,
    currency: "USD",
    items: items
  };
})();
