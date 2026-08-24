/* Minimal test harness — no dependencies, no build step.
 * Loads the extension's real source files and exercises them in Node.
 *
 * scraper.js is a single IIFE whose completion value is the payload, which is
 * exactly what chrome.scripting.executeScript returns. We run it in a vm with a
 * fake `document`/`location`, so tests cover the shipped file verbatim.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// --- assertions -------------------------------------------------------------
let passed = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) { passed++; return true; }
  failures.push(name + (detail ? " — " + detail : ""));
  return false;
}

function eq(name, got, want) {
  return check(name, Object.is(got, want), "got " + JSON.stringify(got) + ", want " + JSON.stringify(want));
}

function report(label) {
  console.log("\n" + label);
  console.log("  " + passed + " passed" + (failures.length ? ", " + failures.length + " FAILED" : ""));
  failures.forEach((f) => console.log("  ✗ " + f));
  return failures.length;
}

// --- fake DOM ---------------------------------------------------------------
function fakeItem(map) {
  return { querySelector: (s) => (map[s] !== undefined && map[s] !== null ? { textContent: map[s] } : null) };
}

/** Build a cart page from a fixture's rows. */
function fakePage(fixture, opts) {
  opts = opts || {};
  const sels = fixture.selectors;
  const nodes = fixture.rows.map((row) => {
    const map = {};
    sels.forEach((s, i) => {
      let v = row[i];
      // Re-add the suffix the real page renders, so the parser is exercised.
      if (s === ".valign.form-control" && v) v = v + " - click to specify a quantity";
      map[s] = v;
    });
    return fakeItem(map);
  });
  const tag = opts.itemSelector || "app-cart-item";
  return {
    document: {
      querySelectorAll: (s) => (s === tag ? nodes : []),
      querySelector: () => null,
      body: { innerText: "" }
    },
    location: {
      href: "https://www.safeway.com/erums/cart",
      hostname: "www.safeway.com",
      origin: "https://www.safeway.com",
      pathname: "/erums/cart"
    }
  };
}

/** Run the shipped scraper.js against a context; returns its payload. */
function runScraper(ctx) {
  return vm.runInNewContext(read("scraper.js"), ctx);
}

/** Pull a named slice out of a source file and eval it (for unit-testing internals). */
function extract(file, startMarker, endMarker) {
  const src = read(file);
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker);
  if (a < 0 || b < 0 || b <= a) {
    throw new Error("extract(" + file + "): markers not found — did the file move? " +
      "Update the markers in tests/harness.js.");
  }
  return src.slice(a, b);
}

function loadFixture(name) {
  return JSON.parse(read(path.join("tests", "fixtures", name)));
}

module.exports = { check, eq, report, fakeItem, fakePage, runScraper, extract, loadFixture, read,
  get passed() { return passed; }, failures };
