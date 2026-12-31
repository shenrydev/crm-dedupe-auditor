// The column mapping of the merged records file: new names, a new order,
// the audit columns kept or left out, and a small JSON file to keep it in.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const csv = require("../csv.js");
const outmap = require("../outmap.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");

const HEADERS = ["Account ID", "Account Name", "Website", "Phone"];
// The table as the page builds it: eight audit cells, then the file's cells.
const TABLE = [
  outmap.AUDIT.concat(HEADERS),
  [1, "Strong match", "Merge", 2, "4", "", "Phone", "", "A-1001", "Harbor & Pine Logistics", "harborpine.example", "(555) 010-0101"],
  [2, "Needs review", "Undecided", 15, "22", "Website (row 22)", "", "", "A-1014", "Redfern Property Group", "redfern.example", "555-010-0114"],
];

test("a file starts with every column under its own name, and the saved table is what it was before", () => {
  const mapping = outmap.create(HEADERS);
  assert.deepEqual(mapping, { dropAudit: false, columns: [{ source: 0, name: "" }, { source: 1, name: "" }, { source: 2, name: "" }, { source: 3, name: "" }] });
  // Cell for cell the table the page saved before there was a mapping.
  assert.deepEqual(outmap.apply(mapping, TABLE, HEADERS), TABLE);
  assert.equal(csv.serialize(outmap.apply(mapping, TABLE, HEADERS)), csv.serialize(TABLE));
  assert.deepEqual(outmap.describe(mapping, HEADERS), { renamed: 0, moved: 0, dropAudit: false, repeated: [] });
  // The audit columns are the ones the page writes, in the same order.
  assert.deepEqual(outmap.AUDIT, ["Group", "Match", "Decision", "Kept row", "Merged rows", "Fields filled from other rows", "Conflicting fields", "Fields chosen by a keep rule"]);
  const written = app.match(/\["Group", "Match", "Decision", "Kept row", "Merged rows", "Fields filled from other rows", "Conflicting fields", "Fields chosen by a keep rule"\]\.concat\(/);
  assert.ok(written);
});

test("columns are renamed, moved and saved without the audit columns", () => {
  let mapping = outmap.create(HEADERS);
  mapping = outmap.rename(mapping, 1, "  Name ", HEADERS);
  mapping = outmap.rename(mapping, 0, "External ID", HEADERS);
  mapping = outmap.move(mapping, 0, 1);
  assert.deepEqual(mapping.columns, [{ source: 1, name: "Name" }, { source: 0, name: "External ID" }, { source: 2, name: "" }, { source: 3, name: "" }]);
  assert.deepEqual(outmap.describe(mapping, HEADERS), { renamed: 2, moved: 2, dropAudit: false, repeated: [] });
  const kept = outmap.apply(mapping, TABLE, HEADERS);
  assert.deepEqual(kept[0], outmap.AUDIT.concat(["Name", "External ID", "Website", "Phone"]));
  assert.deepEqual(kept[1].slice(8), ["Harbor & Pine Logistics", "A-1001", "harborpine.example", "(555) 010-0101"]);
  assert.deepEqual(kept[1].slice(0, 8), TABLE[1].slice(0, 8));
  const dropped = outmap.apply(outmap.dropAudit(mapping, true), TABLE, HEADERS);
  assert.deepEqual(dropped, [
    ["Name", "External ID", "Website", "Phone"],
    ["Harbor & Pine Logistics", "A-1001", "harborpine.example", "(555) 010-0101"],
    ["Redfern Property Group", "A-1014", "redfern.example", "555-010-0114"],
  ]);
  // The table given is never changed.
  assert.equal(TABLE[0].length, 12);
  assert.equal(TABLE[1][8], "A-1001");
});

test("a move off either end, or of a column that is not there, changes nothing", () => {
  const mapping = outmap.create(HEADERS);
  for (const [position, delta] of [[0, -1], [3, 1], [-1, 1], [4, -1], [1.5, 1], ["1", 1], [1, NaN], [NaN, 1]]) {
    assert.deepEqual(outmap.move(mapping, position, delta), mapping, position + " " + delta);
  }
  assert.notEqual(outmap.move(mapping, 0, 1), mapping);
  assert.deepEqual(outmap.move(outmap.move(mapping, 0, 1), 1, -1), mapping);
  assert.deepEqual(outmap.rename(mapping, 9, "x", HEADERS), mapping);
});

test("a blank name or the column's own name puts it back", () => {
  let mapping = outmap.rename(outmap.create(HEADERS), 2, "URL", HEADERS);
  assert.equal(outmap.nameOf(mapping.columns[2], HEADERS), "URL");
  for (const back of ["", "   ", null, undefined, "Website", " Website "]) {
    const again = outmap.rename(mapping, 2, back, HEADERS);
    assert.equal(again.columns[2].name, "", String(back));
    assert.equal(outmap.nameOf(again.columns[2], HEADERS), "Website");
  }
  // A name is trimmed, cut at 200 characters and cleared of characters that hide text.
  mapping = outmap.rename(mapping, 2, "x".repeat(500), HEADERS);
  assert.equal(mapping.columns[2].name.length, outmap.MAX_NAME);
  assert.equal(outmap.MAX_NAME, 200);
  assert.equal(outmap.cleanName(" Web\u202esite\u0000\n "), "Web site");
});

test("two saved columns with one name are reported, capitals ignored, audit columns included", () => {
  let mapping = outmap.rename(outmap.create(HEADERS), 0, "phone", HEADERS);
  assert.deepEqual(outmap.describe(mapping, HEADERS).repeated, ["Phone"]);
  mapping = outmap.rename(mapping, 1, "Group", HEADERS);
  assert.deepEqual(outmap.describe(mapping, HEADERS).repeated, ["Group", "Phone"]);
  // With the audit columns left out, "Group" is used once.
  assert.deepEqual(outmap.describe(outmap.dropAudit(mapping, true), HEADERS).repeated, ["Phone"]);
});

test("a mapping saved as JSON loads back to the same mapping and the same file", () => {
  let mapping = outmap.create(HEADERS);
  mapping = outmap.rename(mapping, 1, "Name", HEADERS);
  mapping = outmap.move(mapping, 3, -1);
  mapping = outmap.dropAudit(mapping, true);
  const text = outmap.serialize(mapping, HEADERS);
  assert.deepEqual(JSON.parse(text), {
    tool: "crm-dedupe-auditor",
    kind: "merged-records-columns",
    version: 1,
    dropAuditColumns: true,
    columns: [
      { from: "Account ID", to: "Account ID" },
      { from: "Account Name", to: "Name" },
      { from: "Phone", to: "Phone" },
      { from: "Website", to: "Website" },
    ],
  });
  assert.ok(text.endsWith("}\n"));
  const loaded = outmap.parse(text, HEADERS);
  assert.deepEqual(loaded, { ok: true, mapping, matched: 4, unknown: 0, added: 0, skipped: 0 });
  assert.deepEqual(outmap.apply(loaded.mapping, TABLE, HEADERS), outmap.apply(mapping, TABLE, HEADERS));
  // A file that starts with a byte order mark, as some editors save it, loads the same.
  assert.deepEqual(outmap.parse("\ufeff" + text, HEADERS).mapping, mapping);
  // Only names, the order and one yes or no are in the file: nothing from a record.
  assert.doesNotMatch(text, /A-1001|harborpine|555/);
});

test("a mapping fits an export with the same columns in another order, more columns, or fewer", () => {
  const text = JSON.stringify({ columns: [{ from: "account name", to: "Name" }, { from: " PHONE ", to: "Main Phone" }, { from: "Fax", to: "Fax Number" }] });
  const other = ["Phone", "Owner", "Account Name"];
  const loaded = outmap.parse(text, other);
  assert.deepEqual([loaded.ok, loaded.matched, loaded.unknown, loaded.added, loaded.skipped], [true, 2, 1, 1, 0]);
  // Listed columns first, in the mapping's order. The rest follow under their own names.
  assert.deepEqual(loaded.mapping.columns, [{ source: 2, name: "Name" }, { source: 0, name: "Main Phone" }, { source: 1, name: "" }]);
  assert.equal(loaded.mapping.dropAudit, false);
  // A header used twice: the first entry goes to the first column of that name.
  const twice = outmap.parse(JSON.stringify({ columns: [{ from: "Phone", to: "Mobile" }, { from: "Phone", to: "Office" }, { from: "Phone", to: "Third" }] }), ["Phone", "Name", "phone"]);
  assert.deepEqual(twice.mapping.columns, [{ source: 0, name: "Mobile" }, { source: 2, name: "Office" }, { source: 1, name: "" }]);
  assert.equal(twice.unknown, 1);
  // No "to", or a blank one, keeps the name in the file.
  const bare = outmap.parse(JSON.stringify({ columns: [{ from: "Phone" }, { from: "Owner", to: "  " }, { from: "Account Name", to: 7 }] }), other);
  assert.deepEqual(bare.mapping.columns.map((column) => column.name), ["", "", ""]);
});

test("a file that is not a column mapping is refused with a plain message", () => {
  const refused = [
    "",
    "hello",
    "{",
    "null",
    "7",
    '"text"',
    "[]",
    '[{"from":"Phone","to":"x"}]',
    "{}",
    '{"columns":"Phone"}',
    '{"columns":{"0":{"from":"Phone"}}}',
    '{"kind":"something-else","columns":[]}',
    "Group key,Decision\ng-1,Merge",
  ];
  for (const text of refused) {
    const found = outmap.parse(text, HEADERS);
    assert.equal(found.ok, false, text);
    assert.match(found.message, /not a column mapping saved from this page/, text);
  }
  for (const notText of [null, undefined, 7, {}, ["{}"]]) assert.equal(outmap.parse(notText, HEADERS).ok, false);
  assert.match(outmap.parse(JSON.stringify({ version: 2, columns: [] }), HEADERS).message, /format this page does not read/);
  assert.match(outmap.parse(" ".repeat(outmap.MAX_TEXT + 1), HEADERS).message, /too large/);
  const many = JSON.stringify({ columns: Array.from({ length: outmap.MAX_COLUMNS + 1 }, () => 0) });
  assert.match(outmap.parse(many, HEADERS).message, /too many columns/);
});

test("a hostile mapping can only name and order columns", () => {
  const text = JSON.stringify({
    tool: "<script>alert(1)</script>",
    dropAuditColumns: "yes",
    __proto__: { polluted: true },
    constructor: { prototype: { polluted: true } },
    columns: [
      { from: "Account Name", to: '=HYPERLINK("http://site.example","x")' },
      { from: "__proto__", to: "x" },
      { from: "constructor", to: "x" },
      { from: "Phone", to: "<img src=x onerror=alert(1)>\u202e\u0007" + "y".repeat(400) },
      { from: "Website", to: { toString: "x" } },
      { from: ["Account ID"], to: "x" },
      null,
      7,
      "Phone",
      [],
      { to: "no from" },
    ],
  }).replace('"dropAuditColumns"', '"__proto__":{"polluted":true},"dropAuditColumns"');
  const loaded = outmap.parse(text, HEADERS);
  assert.equal(loaded.ok, true);
  assert.equal({}.polluted, undefined);
  // "yes" is not true: the audit columns stay unless the file says true.
  assert.equal(loaded.mapping.dropAudit, false);
  assert.deepEqual([loaded.matched, loaded.unknown, loaded.skipped, loaded.added], [3, 2, 6, 1]);
  assert.deepEqual(loaded.mapping.columns.map((column) => column.source), [1, 3, 2, 0]);
  const names = loaded.mapping.columns.map((column) => column.name);
  assert.equal(names[1].length, 200);
  assert.doesNotMatch(names[1], /[\u0000-\u001f\u202e]/);
  assert.equal(names[2], "");
  // Every column of the file is still saved, once, with its own cells.
  const saved = outmap.apply(loaded.mapping, TABLE, HEADERS);
  assert.equal(saved[0].length, 12);
  assert.deepEqual(saved[1].slice(8), ["Harbor & Pine Logistics", "(555) 010-0101", "harborpine.example", "A-1001"]);
  // A name that starts like a formula is neutralized when the file is written.
  const line = csv.serialize(saved).split("\r\n")[0];
  assert.ok(line.includes(`"'=HYPERLINK(""http://site.example"",""x"")"`));
  assert.doesNotMatch(line, /,=HYPERLINK/);
});

test("the page saves the merged records through the mapping and the one download helper", () => {
  const save = app.match(/function exportMerged\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(save, /download\(window\.DedupeOutmap\.apply\(state\.outmap, rows, state\.headers\), "merged-records\.csv"\);/);
  assert.doesNotMatch(save, /Blob|serialize/);
  assert.equal(app.match(/DedupeOutmap\.apply\(/g).length, 1);
  // A new file starts with its own names, its own order and the audit columns.
  assert.match(app, /function buildOutmap\(\) \{\s*state\.outmap = window\.DedupeOutmap\.create\(state\.headers\);/);
  assert.match(app, /buildRules\(\);\s*buildOutmap\(\);/);
  assert.match(html, /<details id="outmap">\s*<summary>Columns of the merged records file<\/summary>/);
  assert.doesNotMatch(html, /<details id="outmap" open/);
  assert.match(html, /<input id="outmap-drop" type="checkbox" aria-describedby="outmap-drop-help" \/>/);
  assert.doesNotMatch(html, /id="outmap-drop"[^>]*checked/);
});

test("every column line has a labelled name box and two move buttons that say what they move", () => {
  const body = app.match(/function renderOutmap\(focus\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(body, /input\.type = "text";\s*input\.id = "outmap-name-" \+ column\.source;\s*input\.maxLength = window\.DedupeOutmap\.MAX_NAME;/);
  assert.match(body, /label\.htmlFor = input\.id;/);
  assert.match(body, /button\.setAttribute\("aria-label", "Move " \+ header \+ " " \+ \(choice\.way < 0 \? "up" : "down"\)\);/);
  assert.match(body, /button\.disabled = choice\.off;/);
  // The focus goes back to a move button of the column that was moved.
  assert.match(body, /if \(target\) target\.focus\(\);/);
  // Headers and names go on the page as text and as a box's value.
  assert.match(body, /var label = make\("label", "", header\);/);
  assert.doesNotMatch(body, /innerHTML/);
});

test("the mapping file is small, read as text, and saved as JSON with column names only", () => {
  assert.match(html, /<input id="outmap-file" type="file" accept="\.json,application\/json" \/>/);
  assert.match(app, /if \(file\.size > MAX_MAPPING_BYTES\) \{\s*showError\("outmap-error", "That file is too large to be a column mapping\. Check that you picked the right one\."\);\s*return;/);
  assert.match(app, /reader\.onload = function \(\) \{\s*loadOutmap\(String\(reader\.result\), file\.name\);/);
  const load = app.match(/function loadOutmap\(text, fileName\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(load, /var read = window\.DedupeOutmap\.parse\(text, state\.headers\);\s*if \(!read\.ok\) \{/);
  // The page never parses JSON itself, and nothing else in it does.
  assert.doesNotMatch(app, /JSON\.parse/);
  for (const name of ["csv.js", "match.js", "keys.js", "ignore.js", "nicknames.js", "health.js", "merge.js", "breakdown.js", "review.js", "explain.js", "compare.js", "preview.js", "worker.js"]) {
    assert.doesNotMatch(read(name), /JSON\./, name);
  }
  assert.equal(read("outmap.js").match(/JSON\.parse\(/g).length, 1);
  assert.equal(read("outmap.js").match(/JSON\.stringify\(/g).length, 1);
});

test("the mapping files have no long dashes", () => {
  for (const name of ["outmap.js", "test/outmap.test.js"]) assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
});
