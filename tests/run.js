/* Runs every *.test.js in this folder. No dependencies: `npm test` or `node tests/run.js`. */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js")).sort();
let failed = 0;

files.forEach((f) => {
  try {
    process.stdout.write(execFileSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" }));
  } catch (e) {
    process.stdout.write(e.stdout || "");
    process.stderr.write(e.stderr || "");
    failed++;
  }
});

console.log("\n" + (failed ? failed + " of " + files.length + " suites FAILED" : "all " + files.length + " suites passed"));
process.exit(failed ? 1 : 0);
