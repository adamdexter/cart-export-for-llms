/* Static checks on the extension shell — the things that silently break a load. */
"use strict";
const fs = require("fs");
const path = require("path");
const H = require("./harness");

const ROOT = path.join(__dirname, "..");
const m = JSON.parse(H.read("manifest.json"));

H.eq("manifest v3", m.manifest_version, 3);
H.check("has name", !!m.name);
H.check("has version", /^\d+\.\d+\.\d+$/.test(m.version));
H.check("declares scripting", m.permissions.indexOf("scripting") > -1);
H.check("declares activeTab", m.permissions.indexOf("activeTab") > -1);
H.check("declares downloads", m.permissions.indexOf("downloads") > -1);
H.check("no over-broad permissions",
  !m.permissions.some((p) => p === "tabs" || p === "<all_urls>"));
H.check("no host permission wildcards across all sites",
  m.host_permissions.every((h) => h.indexOf("*://*/*") === -1));

// Every referenced file must exist.
const refs = [m.action.default_popup]
  .concat(Object.values(m.action.default_icon))
  .concat(Object.values(m.icons));
refs.forEach((f) => H.check("file exists: " + f, fs.existsSync(path.join(ROOT, f))));

// scraper.js is injected by path from popup.js — it must exist even though the
// manifest never names it.
H.check("scraper.js exists", fs.existsSync(path.join(ROOT, "scraper.js")));
H.check("popup.js exists", fs.existsSync(path.join(ROOT, "popup.js")));

// The scraper version must track the manifest version.
const sv = H.read("scraper.js").match(/VERSION\s*=\s*"([^"]+)"/);
H.check("scraper declares a VERSION", !!sv);
if (sv) H.eq("scraper VERSION matches manifest", sv[1], m.version);

// MV3 forbids inline script in extension pages.
const html = H.read("popup.html");
H.check("popup.html has no inline <script> body",
  !/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(html));
H.check("popup.html loads popup.js externally", /<script src="popup\.js">/.test(html));

// Send-to-chat buttons: the popup shell and controller must stay wired.
H.check("popup.html has send-claude button", /id="send-claude"/.test(html));
H.check("popup.html has send-chatgpt button", /id="send-chatgpt"/.test(html));
const pjs = H.read("popup.js");
H.check("popup.js opens claude.ai/new", pjs.indexOf("https://claude.ai/new") > -1);
H.check("popup.js opens chatgpt.com", pjs.indexOf("https://chatgpt.com/") > -1);

// The host list in popup.js's guard must cover every manifest host.
const guard = H.read("popup.js").match(/\(safeway\|[^)]+\)/);
H.check("popup guard regex found", !!guard);
if (guard) {
  const allowed = guard[0].replace(/[()]/g, "").split("|");
  m.host_permissions.forEach((h) => {
    const host = h.match(/www\.([a-z]+)\.com/)[1];
    H.check("popup guard covers " + host, allowed.indexOf(host) > -1);
  });
}

process.exit(H.report("manifest.test.js") ? 1 : 0);
