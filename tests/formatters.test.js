/* The three output formats, driven by the real captured cart. */
"use strict";
const H = require("./harness");

// Pull the shipped formatters out of popup.js (everything above the UI wiring).
const code = H.extract("popup.js", "function money(", "function render()");
const F = new Function(code + "\nreturn { money, toCsv, toMarkdown, toJson, NOTES, COLUMNS, csvCell };")();

const fx = H.loadFixture("safeway-cart-2026-08-24.json");
const cart = H.runScraper(H.fakePage(fx));

// A row with a comma, a quote and a pipe, to prove escaping in all 3 formats.
const nasty = Object.assign({}, cart.items[0], {
  product: 'Trader "Joe\'s", Best | Ever',
  size: "1, 2 Oz"
});
const cartN = Object.assign({}, cart, { items: cart.items.concat([nasty]) });

// ---------------------------------------------------------------- CSV
function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const csv = F.toCsv(cartN, true);
const csvRows = parseCsv(csv).filter((r) => r.length > 1 && !/^#/.test(r[0]));
H.eq("csv: header + every item", csvRows.length, cartN.items.length + 1);
H.eq("csv: header matches COLUMNS", csvRows[0].join(","), F.COLUMNS.join(","));
const widths = new Set(csvRows.map((r) => r.length));
H.eq("csv: constant column count", widths.size, 1);
H.eq("csv: column count", csvRows[0].length, F.COLUMNS.length);
H.eq("csv: quotes+commas round-trip", csvRows[csvRows.length - 1][0], nasty.product);
H.eq("csv: comma in size round-trips", csvRows[csvRows.length - 1][1], nasty.size);
H.eq("csv: booleans render as yes/no", F.csvCell(true), "yes");
H.eq("csv: false renders as no", F.csvCell(false), "no");
H.eq("csv: null renders empty", F.csvCell(null), "");
H.check("csv: comment header present when notes on", /^# /.test(csv));
H.check("csv: no comment header when notes off", !/^#/.test(F.toCsv(cart, false)));
H.check("csv: subtotal in the comment header", csv.indexOf("174.25") > -1);

// money formatting
H.eq("money: 2dp", F.money(5), "5.00");
H.eq("money: rounds up", F.money(11.986), "11.99");
H.eq("money: rounds down", F.money(11.984), "11.98");
H.eq("money: null is empty", F.money(null), "");

// ---------------------------------------------------------------- Markdown
const md = F.toMarkdown(cartN, true);
const mdRows = md.split("\n").filter((l) => l.charAt(0) === "|");
// A renderer treats "\\|" as a literal pipe, not a cell break — so must this count.
const cells = (r) => r.replace(/\\\|/g, "").split("|").length;
const cellCounts = new Set(mdRows.map(cells));
H.eq("md: every table row has the same cell count", cellCounts.size, 1);
H.check("md: pipes in product names are escaped",
  mdRows.some((r) => r.indexOf("\\|") > -1));
H.check("md: escaped pipe does not break the table",
  mdRows.every((r) => cells(r) === cells(mdRows[0])));
H.check("md: subtotal present", md.indexOf("174.25") > -1 || md.indexOf("Subtotal") > -1);
H.check("md: category headings rendered", /\*\*Produce\*\*/.test(md) && /\*\*Meat\*\*/.test(md));
H.check("md: weighted-item callout", /Sold by weight/.test(md));
H.check("md: notes section when on", /## Notes/.test(md));
H.check("md: no notes section when off", !/## Notes/.test(F.toMarkdown(cart, false)));
H.check("md: weighted qty carries its unit", md.indexOf("0.5 lb") > -1);
// every item appears exactly once in the body
cart.items.forEach((it) => {
  const needle = it.product.replace(/\|/g, "\\|");
  H.check("md contains: " + it.product.slice(0, 28), md.indexOf(needle) > -1);
});

// ---------------------------------------------------------------- JSON
const jsonText = F.toJson(cartN, true);
let parsed = null;
try { parsed = JSON.parse(jsonText); } catch (e) { /* handled below */ }
H.check("json: parses", parsed !== null);
if (parsed) {
  H.eq("json: item count", parsed.items.length, cartN.items.length);
  H.eq("json: subtotal", parsed.subtotal, cart.subtotal);
  H.eq("json: notes included", parsed.notes.length, F.NOTES.length);
  H.check("json: no notes key when off", JSON.parse(F.toJson(cart, false)).notes === undefined);
  H.check("json: source recorded", parsed.source === "www.safeway.com" || parsed.source === "safeway.com");
  H.check("json: scraper version recorded", typeof parsed.scraper_version === "string");
  H.check("json: quotes survive", parsed.items[parsed.items.length - 1].product === nasty.product);
}

// ---------------------------------------------------------------- shape parity
// Every column the CSV promises must exist on a scraped item.
F.COLUMNS.forEach((col) => {
  H.check("column exists on items: " + col, col in cart.items[0]);
});

process.exit(H.report("formatters.test.js") ? 1 : 0);
