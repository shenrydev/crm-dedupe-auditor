// Guards the promises in SECURITY.md so a later change cannot quietly break them.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const scripts = ["guard.js", "csv.js", "xlsx.js", "match.js", "keys.js", "ignore.js", "nicknames.js", "health.js", "merge.js", "breakdown.js", "review.js", "explain.js", "compare.js", "preview.js", "outmap.js", "sample.js", "app.js"];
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
  // Two files are built: every CSV download, in the one helper that
  // neutralizes formulas, and the column mapping of the merged records file,
  // which is JSON text holding column names and nothing from the records.
  assert.equal(app.match(/new Blob/g).length, 2);
  assert.equal(app.match(/DedupeCsv\.serialize\(/g).length, 1);
  assert.equal(app.match(/\.serialize\(/g).length, 2);
  assert.equal(app.match(/createObjectURL/g).length, 1);
  assert.match(app, /new Blob\(\["\\ufeff" \+ window\.DedupeCsv\.serialize\(rows\)\]/);
  assert.match(app, /saveFile\(new Blob\(\[window\.DedupeOutmap\.serialize\(state\.outmap, state\.headers\)\], \{ type: "application\/json" \}\), "merged-records-columns\.json"\);/);
  // Nothing but those two ever reaches the step that saves a file.
  assert.equal(app.match(/saveFile\(/g).length, 3);
  assert.equal(app.match(/\.download\b/g).length, 1);
  for (const name of scripts) {
    if (name !== "app.js") assert.doesNotMatch(read(name), /Blob|createObjectURL|\.download\b/, `${name} builds a download`);
  }
});

test("review decisions are held in page memory and nowhere else", () => {
  const app = read("app.js");
  assert.match(app, /decisions: new Map\(\)/);
  for (const name of scripts) {
    assert.doesNotMatch(read(name), /\b(caches|cookieStore|showSaveFilePicker|BroadcastChannel|window\.name)\b/, `${name} could keep or pass on data`);
    // Only the page talks to the worker, and decisions are not part of what it sends.
    if (name !== "app.js") assert.doesNotMatch(read(name), /postMessage/, `${name} could pass on data`);
  }
  // Four messages for the main file, each written out in full: the text of
  // a large file to read, the choices for comparing a file the worker read,
  // the records of a file the page read, and the lines of a preview of the
  // match options.
  // Three more for a second file or an earlier export, to a second copy of
  // the same worker: the text of a large file to read, the records of two
  // files to match, and the records of two exports to compare.
  assert.equal(app.match(/postMessage/g).length, 7);
  assert.equal(app.match(/worker\.postMessage\(\{/g).length, 4);
  // The preview sends the columns and tick boxes of each line, the ignore
  // list and the nickname list, and the rows unless the worker holds them.
  assert.match(
    app,
    /worker\.postMessage\(\{\s*ticket: ticket,\s*preview: order\.map\(function \(index\) \{\s*return \{ map: lines\[index\]\.map, ticks: lines\[index\]\.ticks \};\s*\}\),\s*lists: lists,\s*held: holds,\s*rows: holds \? null : state\.rows,\s*\}\);/,
  );
  assert.match(app, /var lists = \{ ignore: state\.ignore\.values, nicknames: state\.nicknames\.lines \};/);
  assert.equal(app.match(/side\.postMessage\(\{/g).length, 3);
  assert.match(app, /side\.postMessage\(\{ ticket: ticket, text: text, maxRows: MAX_ROWS \}\);/);
  assert.match(app, /side\.postMessage\(\{ ticket: ticket, base: base, incoming: incoming, options: options \}\);/);
  assert.match(app, /side\.postMessage\(\{ ticket: ticket, then: then, now: now, options: options \}\);/);
  // What those carry: the values matched on, record IDs, which rows are in
  // which group and the matching choices. The records of the main file go with
  // their full rows, for the fill rates. Nothing about decisions.
  assert.match(app, /var options = \{ emailDomains: emailDomains\(mapping\(\)\), ignore: state\.ignore\.values, nicknames: nicknameLines\(mapping\(\)\) \};/);
  assert.match(app, /groups: groups\.map\(function \(group\) \{\s*return \{ members: group\.members, confidence: group\.confidence \};\s*\}\),/);
  assert.match(app, /var options = state\.compared;/);
  assert.match(app, /worker\.postMessage\(\{ ticket: ticket, text: text, maxRows: MAX_ROWS \}\);/);
  assert.match(app, /worker\.postMessage\(\{ ticket: ticket, held: true, map: map, options: options, idColumn: idColumn \}\);/);
  assert.match(
    app,
    /worker\.postMessage\(\{\s*ticket: ticket,\s*records: records,\s*options: options,\s*\/\/ Every cell, for the fill rates inside and outside the groups\.\s*rows: state\.rows,\s*columns: state\.headers\.length,\s*ids:\s*idColumn >= 0\s*\? state\.rows\.map\(function \(row\) \{\s*return row\[idColumn\];\s*\}\)\s*: null,\s*\}\);/,
  );
  // What goes with them is the matching choices and nothing about decisions.
  // The ignore list is one of those choices: the values typed in its box.
  // So is the nickname list, when it is switched on: the lines in its box.
  assert.match(app, /var options = \{\s*closeNames: [^\n]+\n\s*emailDomains: [^\n]+\n\s*ignore: state\.ignore\.values,\n\s*nicknames: nicknameLines\(map\),\n\s*\};/);
  assert.match(app, /state\.nicknames = window\.DedupeNicknames\.read\(state\.nicknameText\);/);
  assert.match(app, /state\.ignore = window\.DedupeIgnore\.read\(state\.ignoreText\);/);
  assert.match(app, /function mapping\(\) \{\s*var map = \{\};\s*TYPES\.forEach\(function \(type\) \{\s*map\[type\] = Number\(byId\("col-" \+ type\)\.value\);/);
  assert.doesNotMatch(read("worker.js"), /decision/i);
  assert.match(html, /Decisions are held in\s+this page's memory only/);
});

test("the logic modules never touch the page", () => {
  for (const name of ["csv.js", "xlsx.js", "match.js", "keys.js", "ignore.js", "nicknames.js", "health.js", "merge.js", "breakdown.js", "review.js", "explain.js", "compare.js", "preview.js", "outmap.js"]) {
    assert.doesNotMatch(read(name), /\bdocument\b|\bwindow\b|\bnavigator\b/, `${name} reaches for the page`);
  }
});

test("scripts never set inline styles, which the policy would block", () => {
  for (const name of scripts) assert.doesNotMatch(read(name), /\.style\b|cssText|["']style["']/, `${name} sets an inline style`);
});

test("the sample data uses only reserved example domains and phone numbers", () => {
  require("../sample.js");
  const text = globalThis.DedupeSample.text + "\n" + globalThis.DedupeSample.incoming.text + "\n" + globalThis.DedupeSample.earlier.text;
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

// ---- The .xlsx reader, saved decisions, and large files ----

test("the content security policy is exactly the strict one, with one named rule for the worker", () => {
  const policy = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  assert.equal(
    policy,
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types dedupe-worker",
  );
  assert.doesNotMatch(policy, /worker-src|blob:|data:|wasm/);
});

test("the workbook reader can only turn bytes into rows", () => {
  const reader = read("xlsx.js");
  // Nothing that opens, saves, sends, or runs anything, and no second thread.
  assert.doesNotMatch(reader, /FileReader|Blob|URL\b|Worker|require\s*\(|WebAssembly|\bopen\s*\(|showOpenFilePicker/);
  // One way to unpack, and it is the browser's own.
  assert.equal(reader.match(/new DecompressionStream\("deflate-raw"\)/g).length, 1);
  assert.equal(reader.match(/DecompressionStream\(/g).length, 1);
  const xlsx = require("../xlsx.js");
  assert.ok(Object.isFrozen(xlsx.LIMITS));
  assert.deepEqual(xlsx.LIMITS, { maxEntries: 2000, maxUnpackedBytes: 400 * 1024 * 1024, maxCells: 50 * 1000 * 1000, maxColumns: 16384 });
  // The page never raises a limit, and caps the rows like it does for CSV.
  const app = read("app.js");
  assert.doesNotMatch(app, /limits\s*:/);
  assert.match(app, /DedupeXlsx\.read\(book\.bytes, \{\s*sheetIndex: sheetIndex,\s*maxRows: MAX_ROWS,/);
  // A second file or an earlier export that is a workbook: the first sheet, under the same row cap.
  assert.match(app, /DedupeXlsx\.read\(bytes, \{ sheetIndex: 0, maxRows: MAX_ROWS \}\)/);
  assert.equal(app.match(/DedupeXlsx\.read\(/g).length, 2);
});

test("every file is checked for size before it is read, and read in the page", () => {
  const app = read("app.js");
  // Four readers: the first file, a second file or an earlier export (one
  // reader for both, since either may be a workbook), a decisions file, and
  // a column mapping, which is held to a far smaller size.
  assert.equal(app.match(/new FileReader\(\)/g).length, 4);
  assert.equal(app.match(/file\.size > MAX_BYTES/g).length, 3);
  assert.match(app, /var MAX_MAPPING_BYTES = 2 \* 1024 \* 1024;/);
  assert.equal(app.match(/file\.size > MAX_MAPPING_BYTES/g).length, 1);
  assert.equal(app.match(/readAsArrayBuffer\(file\)/g).length, 2);
  assert.equal(app.match(/readAsText\(file\)/g).length, 2);
  // Both extra files come in through that one reader and no other way.
  assert.match(app, /function readSecond\(file, lane, done\) \{\s*if \(!file\) return;\s*if \(file\.size > MAX_BYTES\) \{/);
  assert.match(app, /readSecond\(file, "cross", loadCross\);/);
  assert.match(app, /readSecond\(file, "trend", loadTrend\);/);
  assert.equal(app.match(/readSecond\(/g).length, 3);
  // Every CSV text is read under the same row cap.
  for (const call of app.match(/DedupeCsv\.parse\([^;]*;/g)) assert.match(call, /\{ maxRows: MAX_ROWS \}\)/, call);
  assert.doesNotMatch(app, /readAsDataURL|readAsBinaryString/);
});

// A zip with nothing compressed, small enough to build by hand here.
// entries: [{ name, data, flags, method, unpacked, raw }].
function storedZip(entries, totalEntries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = entry.raw || Buffer.from(entry.data || "");
    const unpacked = entry.unpacked === undefined ? data.length : entry.unpacked;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(entry.flags || 0, 6);
    local.writeUInt16LE(entry.method || 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(unpacked, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(entry.flags || 0, 8);
    central.writeUInt16LE(entry.method || 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(unpacked, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    directory.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(totalEntries === undefined ? entries.length : totalEntries, 8);
  end.writeUInt16LE(totalEntries === undefined ? entries.length : totalEntries, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat(parts.concat([list, end]));
}

const WORKBOOK = '<workbook><sheets><sheet name="Leads" sheetId="1"/></sheets></workbook>';
const cell = (text) => `<c t="inlineStr"><is><t>${text}</t></is></c>`;
const SHEET = `<worksheet><sheetData><row>${cell("Name")}${cell("Email")}</row><row>${cell("Acme")}${cell("a@acme.example")}</row></sheetData></worksheet>`;
const book = (sheet, extra) => storedZip([{ name: "xl/workbook.xml", data: WORKBOOK }, Object.assign({ name: "xl/worksheets/sheet1.xml", data: SHEET }, sheet)].concat(extra || []));

test("a hostile workbook is refused, not read", async () => {
  const xlsx = require("../xlsx.js");
  assert.deepEqual((await xlsx.read(book())).rows, [["Name", "Email"], ["Acme", "a@acme.example"]]);
  const refused = async (bytes, pattern, options) => {
    const result = await xlsx.read(bytes, options);
    assert.equal(result.ok, false);
    assert.match(result.message, pattern);
  };
  // Entity tricks: a DOCTYPE or an ENTITY anywhere in a part.
  await refused(book({ data: '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>' + SHEET }), /DOCTYPE or ENTITY/);
  await refused(book({ data: '<!ENTITY xxe SYSTEM "file:///etc/passwd">' + SHEET }), /DOCTYPE or ENTITY/);
  await refused(storedZip([{ name: "xl/workbook.xml", data: "<!doctype x>" + WORKBOOK }, { name: "xl/worksheets/sheet1.xml", data: SHEET }]), /DOCTYPE or ENTITY/);
  // Encrypted, zip64, and split archives.
  await refused(book({ flags: 0x0001 }), /password protected/);
  await refused(book({ flags: 0x0040 }), /password protected/);
  await refused(book({ unpacked: 0xffffffff }), /zip64/);
  const split = book();
  split.writeUInt16LE(1, split.length - 22 + 4);
  await refused(split, /split across several parts/);
  const zip64 = book();
  zip64.writeUInt32LE(0xffffffff, zip64.length - 22 + 16);
  await refused(zip64, /zip64/);
  // The same entry name twice.
  await refused(book({}, [{ name: "xl/worksheets/sheet1.xml", data: SHEET }]), /damaged/);
  // Too many entries.
  const many = [];
  for (let i = 0; i <= xlsx.LIMITS.maxEntries; i++) many.push({ name: "junk/" + i });
  await refused(storedZip(many), /The limit is 2000/);
  // More cells than the limit.
  await refused(book(), /too many cells/, { limits: { maxCells: 3 } });
  // More unpacked bytes than the limit, across the parts together.
  await refused(book(), /unpacks to more than/, { limits: { maxUnpackedBytes: WORKBOOK.length + 10 } });
  // A way of packing that is not the one way allowed.
  await refused(book({ method: 9 }), /not supported/);
  // Not a workbook at all, or cut short at every length.
  await refused(Buffer.from("Name,Email\n=cmd,a@acme.example\n"), /does not look like an \.xlsx file/);
  const whole = book();
  for (let length = 4; length < whole.length; length += 7) assert.equal((await xlsx.read(whole.subarray(0, length))).ok, false, "cut at " + length);
});

test("a small workbook that would unpack to a huge one is stopped while it unpacks", async () => {
  const zlib = require("node:zlib");
  const xlsx = require("../xlsx.js");
  // 200 MB of zeros in about 200 KB. The entry says it holds 50 bytes.
  const packed = zlib.deflateRawSync(Buffer.alloc(200 * 1024 * 1024), { level: 9 });
  assert.ok(packed.length < 300 * 1024);
  const before = process.memoryUsage().arrayBuffers;
  const started = Date.now();
  const lying = await xlsx.read(book({ raw: packed, method: 8, unpacked: 50 }));
  assert.equal(lying.ok, false);
  assert.ok(Date.now() - started < 2000, "took too long");
  assert.ok(process.memoryUsage().arrayBuffers - before < 64 * 1024 * 1024, "too much was unpacked");
  // Honest about its size: refused before a byte is unpacked.
  const honest = await xlsx.read(book({ raw: packed, method: 8, unpacked: 200 * 1024 * 1024 }), { limits: { maxUnpackedBytes: 10 * 1024 * 1024 } });
  assert.match(honest.message, /unpacks to more than 10 MB/);
  const reader = read("xlsx.js");
  // The count is kept as the bytes come out, and the compressed bytes go in a little at a time.
  assert.match(reader, /size \+= step\.value\.length;\s*if \(size > allowed\) \{/);
  assert.match(reader, /var SLICE = 4096;/);
});

test("names and markup inside a workbook are only ever text", async () => {
  const xlsx = require("../xlsx.js");
  const hostile = storedZip([
    { name: "xl/workbook.xml", data: '<workbook><sheets><sheet name="&lt;img src=x onerror=alert(1)&gt;" r:id="__proto__"/></sheets></workbook>' },
    { name: "xl/_rels/workbook.xml.rels", data: '<Relationships><Relationship Id="__proto__" Target="../../../etc/passwd"/><Relationship Id="constructor" Target="https://evil.example/x"/></Relationships>' },
    { name: "xl/worksheets/sheet1.xml", data: SHEET },
    { name: "../../outside.txt", data: "x" },
  ]);
  const result = await xlsx.read(hostile);
  // The target names no entry in the file, so there is nothing to read.
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be found inside the file/);
  assert.equal({}.Target, undefined);
  const named = await xlsx.read(storedZip([{ name: "xl/workbook.xml", data: '<workbook><sheets><sheet name="&lt;script&gt;alert(1)&lt;/script&gt;"/></sheets></workbook>' }, { name: "xl/worksheets/sheet1.xml", data: SHEET.replace("Acme", "&lt;img src=x onerror=alert(1)&gt;") }]));
  assert.deepEqual(named.sheets, ["<script>alert(1)</script>"]);
  assert.equal(named.rows[1][0], "<img src=x onerror=alert(1)>");
  // The page shows both with textContent, like every other value. See the test above on HTML.
  const app = read("app.js");
  assert.match(app, /var option = make\("option", "", name\);/);
});

test("a hostile decisions file can set a decision and nothing else", () => {
  const keys = require("../keys.js");
  const { parse } = require("../csv.js");
  const file = parse(
    [
      "Group key,Decision,Group key,Decision",
      "__proto__,Merge,g-1,Merge",
      "constructor,Not a duplicate,g-2,Merge",
      "g-aaaaaaaaaaaaaaaa,__proto__,g-3,Merge",
      "g-aaaaaaaaaaaaaaaa,=HYPERLINK(\"http://evil.example\"),g-4,Merge",
      "<img src=x onerror=alert(1)>,merge,g-5,Merge",
      "g-bbbbbbbbbbbbbbbb,Not a duplicate,g-6,Merge",
    ].join("\n"),
  );
  const result = keys.readDecisions(file.headers, file.rows);
  assert.equal(result.ok, true);
  assert.ok(result.decisions instanceof Map);
  result.decisions.forEach((decision) => assert.match(decision, /^(merge|not)$/));
  assert.equal(result.notUnderstood, 2);
  assert.equal({}.merge, undefined);
  // Only a group whose own key is in the file is touched.
  const groups = [{ key: "g-bbbbbbbbbbbbbbbb" }, { key: "g-cccccccccccccccc" }];
  const matched = keys.matchDecisions(groups, result.decisions);
  assert.deepEqual(matched.restored, [{ group: groups[0], decision: "not" }]);
  assert.equal(matched.unmatched, 3);
  // The page reads a decisions file as text, under the same size and row limits, and shows what it says with textContent.
  const app = read("app.js");
  assert.match(app, /function loadDecisions\(text, fileName\) \{[\s\S]*?DedupeCsv\.parse\(text, \{ maxRows: MAX_ROWS \}\)/);
  assert.match(app, /status\.textContent =\s*"Restored "/);
  // The key and the decision are the only things taken from it.
  assert.doesNotMatch(read("keys.js"), /\bJSON\b|\bObject\.assign\b/);
});

test("a 200,000 row file goes through the new steps without holding the page for long", async () => {
  const match = require("../match.js");
  const merge = require("../merge.js");
  const keys = require("../keys.js");
  const rows = [];
  for (let i = 0; i < 200000; i++) {
    const twin = i % 20 === 19 ? i - 7 : i;
    rows.push(["A-" + i, "Company " + twin + (twin === i ? " Holdings" : " HOLDINGS INC."), "team@site" + i + ".example", twin + (twin === i ? " Main Street" : " Main St"), "Tampa", String(10000 + (twin % 80000)), "Owner " + (i % 12)]);
  }
  const records = rows.map((row) => ({ name: row[1], email: row[2], address: row[3], city: row[4], postal: row[5] }));
  let started = Date.now();
  const result = match.findDuplicates(records);
  const matching = Date.now() - started;
  assert.equal(result.stats.groups, 10000);
  started = Date.now();
  assert.deepEqual(merge.expectedToDiffer(rows, 7, { skip: [1, 2, 3, 4, 5] }), [0]);
  const made = keys.groupKeys(result.groups, records, rows, 0);
  const withoutId = keys.groupKeys(result.groups, records, rows, -1);
  const decisions = new Map(made.map((key, index) => [key, index % 2 ? "merge" : "not"]));
  result.groups.forEach((group, index) => {
    group.key = made[index];
  });
  const restored = keys.matchDecisions(result.groups, decisions).restored.length;
  const added = Date.now() - started;
  assert.equal(new Set(made).size, 10000);
  assert.equal(new Set(withoutId).size, 10000);
  assert.equal(restored, 10000);
  // The steps added for conflicts, keys and decisions are a small part of a run.
  assert.ok(added < 3000, "the new steps took " + added + " ms");
  assert.ok(matching < 20000, "matching took " + matching + " ms");
});

// ---- The background worker ----

test("the page can load one script as a worker, and only worker.js", () => {
  const app = read("app.js");
  // One rule, made once, and it ignores what it is given.
  assert.equal(app.match(/createPolicy\(/g).length, 1);
  assert.match(app, /createPolicy\("dedupe-worker", \{\s*createScriptURL: function \(\) \{\s*return "worker\.js";\s*\},\s*\}\)/);
  assert.doesNotMatch(app, /createHTML|createScript\b|"default"/);
  // One place makes a worker. The main file's worker and the second copy for
  // steps 4 and 5 both come from it, so both are worker.js.
  assert.equal(app.match(/new Worker\(/g).length, 1);
  assert.match(app, /function newWorker\(\) \{\s*return new Worker\(workerAddress\(\)\);\s*\}/);
  assert.equal(app.match(/newWorker\(\)/g).length, 3);
  assert.match(app, /if \(!worker\) worker = newWorker\(\);/);
  assert.match(app, /side = newWorker\(\);/);
  assert.doesNotMatch(app, /SharedWorker|serviceWorker|importScripts/);
});

test("the worker only compares: no network, storage, files, or code from text", () => {
  const worker = read("worker.js");
  // It loads the CSV reader, the matching, the keys, the ignore list, the nickname list, the two-file comparison, the fill counts and the preview counts, in one line, and nothing else.
  assert.equal(worker.match(/importScripts/g).length, 1);
  assert.match(worker, /^importScripts\("csv\.js", "match\.js", "keys\.js", "ignore\.js", "nicknames\.js", "compare\.js", "health\.js", "preview\.js"\);$/m);
  // It answers the page in eight fixed ways and talks to no one else.
  assert.deepEqual(worker.match(/self\.postMessage\(\{[^;]*\}\);/g), [
    "self.postMessage({ ticket: job.ticket, table: { ok: false, message: table.message } });",
    "self.postMessage({ ticket: job.ticket, rows: held.slice(start, start + CHUNK) });",
    "self.postMessage({ ticket: job.ticket, table: { ok: true, headers: table.headers, truncated: table.truncated, count: held.length } });",
    "self.postMessage({ ticket: job.ticket, result: result, keys: keys, fill: fill });",
    "self.postMessage({ ticket: job.ticket, cross: self.DedupeCompare.check(job.base, job.incoming, job.options) });",
    "self.postMessage({ ticket: job.ticket, trend: self.DedupeCompare.trend(job.then, job.now, job.options) });",
    "self.postMessage({ ticket: job.ticket, preview: { index: index, stats: self.DedupePreview.count(rows, line.map, line.ticks, job.lists) } });",
    "self.postMessage({ ticket: job.ticket, failed: true });",
  ]);
  assert.equal(worker.match(/postMessage/g).length, 8);
  assert.doesNotMatch(worker, /MessageChannel|MessagePort|\bclients\b|\bopen\s*\(/);
  assert.doesNotMatch(
    worker,
    /fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|indexedDB|caches|localStorage|\beval\b|Function\(|setTimeout|setInterval|Blob|URL\b|FileReader|new Worker|BroadcastChannel|navigator/,
  );
});

test("the worker finds the same groups and keys as the page does", () => {
  const vm = require("node:vm");
  const match = require("../match.js");
  const keys = require("../keys.js");
  const { parse } = require("../csv.js");
  const sent = [];
  const scope = { postMessage: (message) => sent.push(message) };
  scope.self = scope;
  scope.importScripts = (...names) => names.forEach((name) => vm.runInContext(read(name), context));
  const context = vm.createContext(scope);
  vm.runInContext(read("worker.js"), context);
  require("../sample.js");
  const parsed = parse(globalThis.DedupeSample.text);
  const guess = match.guessColumns(parsed.headers);
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(guess).forEach((type) => {
      if (guess[type] >= 0) record[type] = row[guess[type]];
    });
    return record;
  });
  const options = { closeNames: true, emailDomains: false };
  [null, parsed.rows.map((row) => row[0])].forEach((ids, index) => {
    scope.onmessage({ data: { ticket: index + 1, records, options, ids } });
    const reply = JSON.parse(JSON.stringify(sent[index]));
    const here = match.findDuplicates(records, options);
    assert.equal(reply.ticket, index + 1);
    assert.deepEqual(reply.result, JSON.parse(JSON.stringify(here)));
    assert.deepEqual(reply.keys, keys.groupKeys(here.groups, records, parsed.rows, ids ? 0 : -1));
    assert.ok(reply.keys.length > 0);
  });
  // Sent the rows with the records, as the page does for a large file it read
  // itself, the worker counts the fill rates the way the page would.
  const health = require("../health.js");
  const before = sent.length;
  scope.onmessage({ data: { ticket: 7, records, options, ids: null, rows: parsed.rows, columns: parsed.headers.length } });
  const filled = JSON.parse(JSON.stringify(sent[before]));
  assert.deepEqual(filled.fill, health.fillRates(parsed.rows, parsed.headers.length, match.findDuplicates(records, options).groups));
  assert.deepEqual([filled.fill.records, filled.fill.inGroups, filled.fill.columns.length], [27, filled.result.stats.recordsInGroups, 10]);
  // Rows that are not a list, or a column count that is not a number, break nothing.
  scope.onmessage({ data: { ticket: 8, records, options, ids: null, rows: "x", columns: 10 } });
  assert.equal(sent[before + 1].fill, null);
  scope.onmessage({ data: { ticket: 8, records, options, ids: null, rows: parsed.rows, columns: "__proto__" } });
  assert.deepEqual(JSON.parse(JSON.stringify(sent[before + 2].fill)), { records: 27, inGroups: filled.fill.inGroups, columns: [] });
  sent.length = before;
  // A job it cannot read is reported, not thrown.
  scope.onmessage({ data: { ticket: 9, records: null, options } });
  assert.deepEqual(JSON.parse(JSON.stringify(sent[2])), { ticket: 9, failed: true });
  // Asked to compare rows it was never given to read: reported, not thrown.
  scope.onmessage({ data: { ticket: 10, held: true, map: guess, options, idColumn: -1 } });
  assert.deepEqual(JSON.parse(JSON.stringify(sent[3])), { ticket: 10, failed: true });
});

// Runs worker.js the way a browser would, with nothing in reach but what it loads.
function startWorker() {
  const vm = require("node:vm");
  const sent = [];
  const loaded = [];
  const scope = { postMessage: (message) => sent.push(JSON.parse(JSON.stringify(message))) };
  scope.self = scope;
  scope.importScripts = (...names) =>
    names.forEach((name) => {
      loaded.push(name);
      vm.runInContext(read(name), context);
    });
  const context = vm.createContext(scope);
  vm.runInContext(read("worker.js"), context);
  return { scope, sent, loaded };
}

test("the worker reads a large CSV file into the same table the page would", () => {
  const { parse } = require("../csv.js");
  const { scope, sent, loaded } = startWorker();
  assert.deepEqual(loaded, ["csv.js", "match.js", "keys.js", "ignore.js", "nicknames.js", "compare.js", "health.js", "preview.js"]);
  const lines = ["Account ID;Account Name;Phone;Note"];
  for (let i = 0; i < 12000; i++) lines.push(`A-${i};"Company ${i % 9000}; Inc";555-010-${String(i % 100).padStart(4, "0")};"line one\nline two"`);
  const text = "\ufeff" + lines.join("\r\n");
  const here = parse(text, { maxRows: 200000 });
  scope.onmessage({ data: { ticket: 4, text, maxRows: 200000 } });
  const last = sent[sent.length - 1];
  assert.deepEqual(last, { ticket: 4, table: { ok: true, headers: here.headers, truncated: false, count: 12000 } });
  // The rows come back in pieces of 5,000 at most, in order, and nothing else is sent.
  const pieces = sent.slice(0, -1);
  assert.deepEqual(pieces.map((piece) => [piece.ticket, piece.rows.length, Object.keys(piece).length]), [[4, 5000, 2], [4, 5000, 2], [4, 2000, 2]]);
  assert.deepEqual([].concat(...pieces.map((piece) => piece.rows)), here.rows);
  assert.equal(here.rows[11999][1], "Company 2999; Inc");

  // The same row limit as the page, and the same word when it is reached.
  sent.length = 0;
  scope.onmessage({ data: { ticket: 5, text, maxRows: 7000 } });
  const capped = parse(text, { maxRows: 7000 });
  assert.deepEqual(sent[sent.length - 1], { ticket: 5, table: { ok: true, headers: capped.headers, truncated: true, count: 7000 } });
  assert.deepEqual([].concat(...sent.slice(0, -1).map((piece) => piece.rows)), capped.rows);

  // A file that is not CSV gets the page's own message, and no rows.
  ["", "Name,Email", "Name\u0000,Email\nA,b"].forEach((bad, index) => {
    sent.length = 0;
    scope.onmessage({ data: { ticket: 6 + index, text: bad, maxRows: 200000 } });
    assert.deepEqual(sent, [{ ticket: 6 + index, table: { ok: false, message: parse(bad).message } }]);
  });
});

test("the worker compares the rows it read and finds what the page would", () => {
  const match = require("../match.js");
  const keys = require("../keys.js");
  const { parse } = require("../csv.js");
  require("../sample.js");
  const text = globalThis.DedupeSample.text;
  const parsed = parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  const options = { closeNames: true, emailDomains: false };
  const here = JSON.parse(JSON.stringify(match.findDuplicates(records, options)));
  assert.ok(here.groups.length > 0);
  const { scope, sent } = startWorker();
  scope.onmessage({ data: { ticket: 1, text, maxRows: 200000 } });
  [-1, 0].forEach((idColumn, index) => {
    sent.length = 0;
    scope.onmessage({ data: { ticket: 2 + index, held: true, map, options, idColumn } });
    // The fill rates come from the rows it holds, counted the way the page counts them.
    const fill = require("../health.js").fillRates(parsed.rows, parsed.headers.length, here.groups);
    assert.deepEqual(sent, [{ ticket: 2 + index, result: here, keys: keys.groupKeys(here.groups, records, parsed.rows, idColumn), fill }]);
  });
  // A column position that is not a whole number from 0 up is not used.
  sent.length = 0;
  scope.onmessage({ data: { ticket: 4, held: true, map: Object.assign({}, map, { phone: "__proto__", email: -1, website: 1.5 }), options, idColumn: -1 } });
  const fewer = records.map((record) => {
    const copy = Object.assign({}, record);
    delete copy.phone;
    delete copy.email;
    delete copy.website;
    return copy;
  });
  assert.deepEqual(sent[0].result, JSON.parse(JSON.stringify(match.findDuplicates(fewer, options))));
  // A file that failed to read leaves nothing behind to compare.
  sent.length = 0;
  scope.onmessage({ data: { ticket: 5, text: "", maxRows: 200000 } });
  scope.onmessage({ data: { ticket: 6, held: true, map, options, idColumn: -1 } });
  assert.deepEqual(sent[1], { ticket: 6, failed: true });
});

test("only a large CSV file is read in the worker, and the page can always read it itself", () => {
  const app = read("app.js");
  assert.match(app, /var READ_AWAY_FROM = 2 \* 1024 \* 1024;/);
  // One way in: a CSV file of that size or more, after the size check and the workbook checks.
  assert.equal(app.match(/readAway\(/g).length, 2);
  assert.match(app, /\} else if \(file\.size >= READ_AWAY_FROM && typeof Worker !== "undefined"\) \{\s*readAway\(decodeText\(bytes\), file\.name, load\);\s*\} else loadText\(decodeText\(bytes\), file\.name, false\);/);
  // The sample, a second list and a decisions file are read in the page as before.
  assert.match(app, /loadText\(window\.DedupeSample\.text, window\.DedupeSample\.name, true\);/);
  // The fallback reads the same text with the same reader and the same row limit.
  assert.match(app, /function readHere\(\) \{\s*stopWorker\(\);\s*if \(load !== state\.loads\) return;/);
  assert.match(app, /if \(load === state\.loads\) loadTable\(window\.DedupeCsv\.parse\(text, \{ maxRows: MAX_ROWS \}\), fileName, false\);/);
  assert.ok(app.match(/readHere\(\);/g).length >= 3);
  // The worker keeps to the same row limit, which the page sends.
  assert.match(read("worker.js"), /self\.DedupeCsv\.parse\(job\.text, \{ maxRows: job\.maxRows \}\)/);
});

// ---- The ignore list ----

test("the worker leaves out ignored values the same way the page does, and keeps the keys", () => {
  const match = require("../match.js");
  const keys = require("../keys.js");
  const ignore = require("../ignore.js");
  const { parse } = require("../csv.js");
  require("../sample.js");
  const text = globalThis.DedupeSample.text;
  const parsed = parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  const options = { closeNames: false, emailDomains: false, ignore: ["Redfern Property Group", "https://www.lanternfish.example/", "(555) 010-0105"] };
  const plain = match.findDuplicates(records, { closeNames: false, emailDomains: false });
  const here = JSON.parse(JSON.stringify(match.findDuplicates(ignore.apply(records, options.ignore).records, options)));
  assert.equal(plain.groups.length, 8);
  assert.equal(here.groups.length, 6);
  // Both ways in: rows the worker read itself, and records the page sends.
  const { scope, sent } = startWorker();
  scope.onmessage({ data: { ticket: 1, text, maxRows: 200000 } });
  sent.length = 0;
  scope.onmessage({ data: { ticket: 2, held: true, map, options, idColumn: -1 } });
  scope.onmessage({ data: { ticket: 3, records, options, ids: null } });
  // The keys come from the records as they are in the file, not the emptied copies.
  const made = keys.groupKeys(here.groups, records, parsed.rows, -1);
  assert.deepEqual(sent, [
    { ticket: 2, result: here, keys: made, fill: require("../health.js").fillRates(parsed.rows, parsed.headers.length, here.groups) },
    // Records sent without their rows get no fill rates, and the page counts them itself.
    { ticket: 3, result: here, keys: made, fill: null },
  ]);
  // A list that is not a list of text changes nothing and breaks nothing.
  const same = JSON.parse(JSON.stringify(plain));
  [undefined, null, "billing@harborpine.example", { length: 1, 0: "billing@harborpine.example" }, [null, 7, {}, ["x"]], ["__proto__", "constructor"]].forEach((bad, index) => {
    sent.length = 0;
    scope.onmessage({ data: { ticket: 10 + index, records, options: { closeNames: false, emailDomains: false, ignore: bad }, ids: null } });
    assert.deepEqual(sent[0].result, same, "list " + index);
  });
  assert.equal({}.email, undefined);
  // The matching itself takes no list of values: one handed to it does nothing.
  // The emptying happens before it. Its only hook is a function, which the
  // page and the worker both get from ignore.js for the email domain signal.
  assert.deepEqual(JSON.parse(JSON.stringify(match.findDuplicates(records, options))), same);
  assert.equal(read("match.js").match(/options\.ignore/g).length, 3);
  assert.match(read("match.js"), /typeof options\.ignore === "function" \? options\.ignore : null/);
  // With email domains on, a listed website stops that signal in the worker as it does in the page.
  const domainOptions = { closeNames: false, emailDomains: true, ignore: ["harborpine.example"] };
  const domainHere = JSON.parse(
    JSON.stringify(match.findDuplicates(ignore.apply(records, domainOptions.ignore).records, ignore.forMatching(domainOptions, domainOptions.ignore))),
  );
  sent.length = 0;
  scope.onmessage({ data: { ticket: 30, records, options: domainOptions, ids: null } });
  assert.deepEqual(sent[0].result, domainHere);
  assert.ok(!JSON.stringify(domainHere).includes("harborpine.example"));
});

test("the ignore list is typed text, shown as text, and goes nowhere but the comparison", () => {
  const app = read("app.js");
  assert.match(html, /<textarea id="ignore-list" rows="3" spellcheck="false" autocomplete="off" aria-describedby="ignore-help"><\/textarea>/);
  // It is read in one place, when a comparison starts.
  assert.equal(app.match(/byId\("ignore-list"\)\.value/g).length, 2);
  assert.equal(app.match(/DedupeIgnore\.read\(/g).length, 1);
  assert.match(app, /note\.textContent =\s*plural\(ignore\.values\.length, "value", "values"\) \+ " ignored\./);
  assert.match(html, /The list stays in this page\./);
});
