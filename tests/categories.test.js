/* The category heuristic, against every product name in the real cart plus
 * the ambiguity traps that have already bitten us once. */
"use strict";
const H = require("./harness");

// eval the SHIPPED rules + function so the test can never drift from the source
const rules = H.extract("scraper.js", "var CATEGORY_RULES", "  function guessCategory");
const fn = H.extract("scraper.js", "  function guessCategory", "  // ---- primary DOM extraction");
// (strict mode keeps `eval` declarations local, so build an explicit factory)
const { CATEGORY_RULES, guessCategory } = new Function(
  rules + fn + "\nreturn { CATEGORY_RULES: CATEGORY_RULES, guessCategory: guessCategory };"
)();

const fx = H.loadFixture("safeway-cart-2026-08-24.json");
fx.rows.forEach((row, i) => {
  H.eq("cat: " + row[0].slice(0, 44), guessCategory(row[0]), fx.expected_categories[i]);
});

// --- regression: plural stems -----------------------------------------------
// A trailing \b after a stem like "blueberr" can never match "blueberries".
// These four all returned "Other" before the \w* fix.
H.eq("plural: blueberries", guessCategory("Blueberries Prepacked - 18 Oz"), "Produce");
H.eq("plural: blackberries", guessCategory("Fresh Prepacked Blackberries - 6 Oz"), "Produce");
H.eq("plural: carrots", guessCategory("Carrots"), "Produce");
H.eq("plural: waffles", guessCategory("Kodiak Power Waffles Box"), "Frozen");
H.eq("plural: strawberries", guessCategory("Organic Strawberries - 1 Lb"), "Produce");
H.eq("plural: cherries", guessCategory("Rainier Cherries"), "Produce");

// --- regression: ambiguous words need Pantry to win -------------------------
// "orange" and "onion" are Produce words living inside Pantry products.
H.eq("ambiguous: orange marmalade", guessCategory("Bonne Maman Marmalade Orange - 13 Oz"), "Pantry");
H.eq("ambiguous: onion sauce", guessCategory("Rao's Homemade Caramelized Onion Sauce"), "Pantry");
H.eq("ambiguous: tomato sauce", guessCategory("Classico Tomato Basil Sauce"), "Pantry");
H.eq("ambiguous: crushed tomatoes", guessCategory("Smt Crushed Tomatoes - 14.5 Oz"), "Pantry");
H.eq("ambiguous: garlic salsa", guessCategory("Roasted Garlic Salsa - 16 Oz"), "Pantry");
// ...but the plain vegetable still lands in Produce
H.eq("ambiguous: plain onions", guessCategory("Green Onions 1 Bunch"), "Produce");
H.eq("ambiguous: plain oranges", guessCategory("Navel Oranges - 3 Lb"), "Produce");
H.eq("ambiguous: fresh tomatoes", guessCategory("Tomatoes Campari - 16 Oz"), "Produce");

// --- ordering: more specific buckets beat broader ones ----------------------
H.eq("order: frozen pizza is Frozen", guessCategory("DiGiorno Frozen Pizza"), "Frozen");
H.eq("order: sourdough is Bakery", guessCategory("Alfaro's Sourdough Sliced Bread"), "Bakery");
H.eq("order: butter is Dairy", guessCategory("Plugra Salted Butter - 8 Oz"), "Dairy");
H.eq("order: ground beef is Meat", guessCategory("Grass Fed Ground Beef Angus"), "Meat");
H.eq("order: pasta is Pantry", guessCategory("Brami Protein Pasta Curly Macaroni"), "Pantry");

// --- unknown input ----------------------------------------------------------
H.eq("unknown falls through", guessCategory("Zzyzx Widget 3000"), "Other");
H.eq("empty string", guessCategory(""), "Other");

// --- every rule is reachable and well-formed --------------------------------
CATEGORY_RULES.forEach((r, i) => {
  H.check("rule " + i + " has a label", typeof r[0] === "string" && r[0].length > 0);
  H.check("rule " + i + " has a regex", r[1] instanceof RegExp);
  H.check("rule " + i + " is case-insensitive", r[1].flags.indexOf("i") >= 0);
});

process.exit(H.report("categories.test.js") ? 1 : 0);
