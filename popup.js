/* Cart Export for LLMs — popup controller. */
"use strict";

// JSON is the default: it is the format LLMs parse most reliably (numbers stay
// numbers, quantity/unit stay separate fields, and no columns are dropped).
var cart = null;
var format = "json";

var $ = function (id) { return document.getElementById(id); };

// ---------------------------------------------------------------- formatters
function money(n) {
  return n == null ? "" : n.toFixed(2);
}

var NOTES = [
  "Prices and availability were captured at export time and may change.",
  'Rows with sold_by_weight = yes are priced by actual weight at fulfillment, so their totals are estimates.',
  "listed_unit_price/listed_unit are copied verbatim from the store page. The store labels package prices as \"per OUNCE\" on many packaged goods, so treat listed_unit as unreliable and prefer unit_price.",
  "category is a heuristic guess made by the exporter, not store data — except on Amazon product pages, where it is the store's own breadcrumb department.",
  "unit_price is derived from line_total / quantity and rounded to the cent, so quantity * unit_price may differ from line_total by a cent. line_total is the authoritative number."
];

var COLUMNS = [
  "product", "size", "asin", "quantity", "quantity_unit", "unit_price",
  "line_total", "regular_unit_price", "on_sale", "savings",
  "sold_by_weight", "listed_unit_price", "listed_unit", "category"
];

function csvCell(v) {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "yes" : "no";
  var s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(c, withNotes) {
  var lines = [];
  if (withNotes) {
    lines.push("# " + c.store + " cart export — " + c.exported_at);
    lines.push("# " + c.item_count + " line items, subtotal $" + money(c.subtotal) +
               ", estimated savings $" + money(c.estimated_savings));
    NOTES.forEach(function (n) { lines.push("# " + n); });
  }
  lines.push(COLUMNS.join(","));
  c.items.forEach(function (it) {
    lines.push(COLUMNS.map(function (k) { return csvCell(it[k]); }).join(","));
  });
  return lines.join("\n") + "\n";
}

function toMarkdown(c, withNotes) {
  var out = [];
  out.push("# " + (c.page_type === "product" ? "Product" : "Cart") + " — " + c.store);
  out.push("");
  out.push("- **Exported:** " + new Date(c.exported_at).toLocaleString());
  out.push("- **Line items:** " + c.item_count + " (" + c.total_units + " total units)");
  out.push("- **Subtotal:** $" + money(c.subtotal));
  if (c.estimated_savings > 0) {
    out.push("- **Estimated savings applied:** $" + money(c.estimated_savings));
  }
  out.push("");

  // Group by category so a meal-planning agent can scan it quickly.
  var byCat = {};
  c.items.forEach(function (it) {
    (byCat[it.category] = byCat[it.category] || []).push(it);
  });
  var cats = Object.keys(byCat).sort();

  out.push("| Item | Size | Qty | Unit price | Line total | On sale |");
  out.push("| --- | --- | ---: | ---: | ---: | :---: |");
  cats.forEach(function (cat) {
    out.push("| **" + cat + "** | | | | | |");
    byCat[cat].forEach(function (it) {
      var qty = it.quantity + (it.quantity_unit === "count" ? "" : " " + it.quantity_unit);
      out.push("| " + it.product.replace(/\|/g, "\\|") +
        " | " + (it.size || "—") +
        " | " + qty +
        " | $" + money(it.unit_price) +
        " | $" + money(it.line_total) +
        " | " + (it.on_sale ? "yes" : "") +
        " |");
    });
  });
  out.push("");
  out.push("**Subtotal: $" + money(c.subtotal) + "**");

  if (withNotes) {
    out.push("");
    out.push("## Notes");
    NOTES.forEach(function (n) { out.push("- " + n); });
    var weighed = c.items.filter(function (i) { return i.sold_by_weight; });
    if (weighed.length) {
      out.push("- Sold by weight (totals are estimates): " +
        weighed.map(function (i) { return i.product; }).join("; ") + ".");
    }
  }
  return out.join("\n") + "\n";
}

function toJson(c, withNotes) {
  var payload = {
    source: c.store,
    page_type: c.page_type,
    url: c.url,
    exported_at: c.exported_at,
    scraper_version: c.scraper_version,
    extraction_mode: c.mode,
    currency: c.currency,
    item_count: c.item_count,
    total_units: c.total_units,
    subtotal: c.subtotal,
    estimated_savings: c.estimated_savings,
    items: c.items
  };
  if (withNotes) payload.notes = NOTES;
  return JSON.stringify(payload, null, 2) + "\n";
}

function render() {
  if (!cart) return "";
  var withNotes = $("preamble").checked;
  if (format === "csv") return toCsv(cart, withNotes);
  if (format === "json") return toJson(cart, withNotes);
  return toMarkdown(cart, withNotes);
}

function refresh() {
  var text = render();
  $("preview").textContent = text.slice(0, 4000);
  return text;
}

// -------------------------------------------------------------------- status
var statusTimer = null;
function say(msg, isErr) {
  var el = $("status");
  el.textContent = msg;
  el.className = "status" + (isErr ? " err" : "");
  clearTimeout(statusTimer);
  if (!isErr) statusTimer = setTimeout(function () { el.textContent = ""; }, 2500);
}

// --------------------------------------------------------------------- wire
document.querySelectorAll("#formats button").forEach(function (b) {
  b.addEventListener("click", function () {
    format = b.dataset.fmt;
    document.querySelectorAll("#formats button").forEach(function (o) {
      o.setAttribute("aria-pressed", String(o === b));
    });
    refresh();
  });
});

$("preamble").addEventListener("change", refresh);

$("copy").addEventListener("click", function () {
  var text = render();
  navigator.clipboard.writeText(text).then(
    function () { say("Copied — paste it into your agent chat."); },
    function () { say("Copy failed. Select the preview text instead.", true); }
  );
});

// Hand the export to a chat: copy it, then open the chat's composer. Neither
// service takes a full cart in a URL (claude.ai has no prefill param; ChatGPT's
// ?q= is URL-length-bound), but both turn a long paste into an attachment chip,
// so clipboard -> Cmd+V lands as a tidy attachment, not inline text.
function sendTo(chatUrl) {
  var text = render();
  navigator.clipboard.writeText(text).then(
    function () { chrome.tabs.create({ url: chatUrl }); },
    function () { say("Copy failed — use the Copy button, then open the chat yourself.", true); }
  );
}

$("send-claude").addEventListener("click", function () { sendTo("https://claude.ai/new"); });
$("send-chatgpt").addEventListener("click", function () { sendTo("https://chatgpt.com/"); });

$("download").addEventListener("click", function () {
  var text = render();
  var ext = format === "md" ? "md" : format;
  var mime = format === "json" ? "application/json"
           : format === "csv" ? "text/csv" : "text/markdown";
  var stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  var kind = cart.page_type === "product" ? "product-" : "cart-";
  var url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
  chrome.downloads.download(
    { url: url, filename: kind + cart.store.split(".")[0] + "-" + stamp + "." + ext, saveAs: false },
    function () {
      setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
      say("Saved. Drag the file from Chrome's download bubble into your chat to attach it as a file.");
    }
  );
});

// --------------------------------------------------------------------- boot
chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
  var tab = tabs[0];
  if (!tab || !/^https:\/\/www\.(safeway|albertsons|vons|jewelosco|acmemarkets|shaws|randalls|tomthumb|starmarket|pavilions|amazon)\.com\//.test(tab.url || "")) {
    $("summary").textContent = "Open your cart (or an Amazon product page) first, then click this button again.";
    say("Not a supported store page.", true);
    return;
  }

  chrome.scripting.executeScript(
    { target: { tabId: tab.id }, files: ["scraper.js"] },
    function (results) {
      if (chrome.runtime.lastError) {
        $("summary").textContent = "Couldn't read the page.";
        say(chrome.runtime.lastError.message, true);
        return;
      }
      var res = results && results[0] && results[0].result;
      if (!res || !res.ok) {
        $("summary").textContent = (res && res.error) || "No cart items found.";
        say("Nothing to export.", true);
        return;
      }
      cart = res;
      var s = "<strong>" + res.item_count + " items · $" + money(res.subtotal) + "</strong>";
      if (res.estimated_savings > 0) {
        s += '<br><span class="save">$' + money(res.estimated_savings) + " saved vs. regular price</span>";
      }
      if (res.mode === "text-fallback") {
        s += "<br><em>Fallback parser used — check the preview.</em>";
      }
      $("summary").innerHTML = s;
      $("copy").disabled = false;
      $("download").disabled = false;
      $("send-claude").disabled = false;
      $("send-chatgpt").disabled = false;
      refresh();
    }
  );
});
