// Guards the promises in SECURITY.md so a later change cannot quietly break them.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const scripts = ["guard.js", "csv.js", "xlsx.js", "match.js", "keys.js", "health.js", "merge.js", "breakdown.js", "sample.js", "app.js"];
const html = read("index.html");

test("the page forbids all network requests and unsafe script sinks", () => {
  const policy = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self'(;|$)/);
  assert.match(policy, /form-action 'none'/);
  assert.match(policy, /require-trusted-types-for 'script'/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|https?:|\*|connect-src/);
});

test("the page loads nothing from another site", () => {
  const loaded = [...html.matchAll(/<(?:script|link|img|iframe)[^>]*\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.length > 0);
  for (const url of loaded) assert.doesNotMatch(url, /^(https?:)?\/\//, `${url} is loaded from another site`);
});

test("the page has no inline scripts, handlers, or styles", () => {
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /\sstyle\s*=|<style/i);
});

test("the frame guard runs before every other script", () => {
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, scripts);
});

test("scripts never build HTML from text, run text as code, store data, or call out", () => {
  const banned =
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function|localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts|\bimport\s*\(/;
  for (const name of scripts) assert.doesNotMatch(read(name), banned, `${name} uses a banned API`);
});

test("the file's contents never reach the address bar or browser history", () => {
  for (const name of scripts) assert.doesNotMatch(read(name), /pushState|replaceState|location\.(hash|href|assign|replace)/);
});

test("the export neutralizes spreadsheet formulas", () => {
  const { serialize } = require("../csv.js");
  const out = serialize([["=1+1", "+A1", "-A1", "@SUM(A1)", "\tx", "plain"]]);
  assert.equal(out.trim(), "'=1+1,'+A1,'-A1,'@SUM(A1),'\tx,plain");
});

test("every download goes through the one helper that neutralizes formulas", () => {
  const app = read("app.js");
  assert.equal(app.match(/new Blob/g).length, 1);
  assert.equal(app.match(/\.serialize\(/g).length, 1);
  assert.equal(app.match(/createObjectURL/g).length, 1);
  assert.match(app, /new Blob\(\["\\ufeff" \+ window\.DedupeCsv\.serialize\(rows\)\]/);
  for (const name of scripts) {
    if (name !== "app.js") assert.doesNotMatch(read(name), /Blob|createObjectURL|\.download\b/, `${name} builds a download`);
  }
});

test("review decisions are held in page memory and nowhere else", () => {
  const app = read("app.js");
  assert.match(app, /decisions: new Map\(\)/);
  for (const name of scripts) {
    assert.doesNotMatch(read(name), /\b(caches|cookieStore|showSaveFilePicker|BroadcastChannel|postMessage|window\.name)\b/, `${name} could keep or pass on data`);
  }
  assert.match(html, /Decisions are held in\s+this page's memory only/);
});

test("the logic modules never touch the page", () => {
  for (const name of ["csv.js", "xlsx.js", "match.js", "keys.js", "health.js", "merge.js", "breakdown.js"]) {
    assert.doesNotMatch(read(name), /\bdocument\b|\bwindow\b|\bnavigator\b/, `${name} reaches for the page`);
  }
});

test("scripts never set inline styles, which the policy would block", () => {
  for (const name of scripts) assert.doesNotMatch(read(name), /\.style\b|cssText|["']style["']/, `${name} sets an inline style`);
});

test("the sample data uses only reserved example domains and phone numbers", () => {
  require("../sample.js");
  const text = globalThis.DedupeSample.text + "\n" + globalThis.DedupeSample.incoming.text;
  for (const [domain] of text.matchAll(/(?:[a-z0-9-]+\.)+[a-z]{2,}/gi)) {
    assert.match(domain, /\.example$/i, `${domain} is not a reserved example domain`);
  }
  for (const [digits] of text.matchAll(/\d{3}\D{0,2}\d{3}\D\d{4}/g)) {
    assert.match(digits.replace(/\D/g, ""), /^(555010\d{4}|0+)$/, `${digits} is not a reserved number`);
  }
});

test("there are no dependencies to compromise", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
