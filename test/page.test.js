// Checks how the page wires up the merge map and the keep rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");

test("the merge map button starts disabled and says why", () => {
  assert.match(html, /<button type="button" id="export-map" class="button" aria-describedby="map-note" disabled>Download merge map<\/button>/);
  assert.match(html, /<p id="map-note" class="help" role="status"><\/p>/);
  // It is enabled only while a record ID column is chosen.
  assert.match(app, /var has = Number\(byId\("col-id"\)\.value\) >= 0;\s*byId\("export-map"\)\.disabled = !has;/);
  assert.match(app, /"The merge map needs a Record ID column\. Choose one in step 2\."/);
});

test("the merge map leaves out groups marked not a duplicate and is saved by the one download helper", () => {
  const body = app.match(/function exportMap\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(body, /if \(!state\.result \|\| idColumn < 0\) return;/);
  assert.match(body, /visibleGroups\(\)\.filter\(function \(group\) \{\s*return group\.decision !== "not";\s*\}\)/);
  assert.match(body, /window\.DedupeMerge\.mergeMap\(groups, state\.rows, idColumn, \{\s*why: function \(group\) \{\s*return keeperWhy\(group\)\.short;\s*\},\s*\}\)/);
  assert.match(body, /download\(map\.table, "merge-map\.csv"\);/);
  assert.doesNotMatch(body, /Blob|serialize/);
});

test("every merge on the page uses the keep rules, and the record ID never takes one", () => {
  assert.equal(app.match(/DedupeMerge\.mergeGroup\(/g).length, 1);
  assert.match(app, /DedupeMerge\.mergeGroup\(state\.rows, group\.members, group\.keeper, map, \{\s*ignore: state\.expected,\s*prefer: keepRules\(\),\s*dateColumn: Number\(byId\("keep-date"\)\.value\),\s*\}\)/);
  assert.match(app, /function keepRules\(\) \{\s*return window\.DedupeMerge\.activeRules\(state\.rules, Number\(byId\("col-id"\)\.value\)\);/);
  // The preview and the merged records download both go through that one merge.
  assert.equal(app.match(/merged\(group, map\)/g).length, 3);
  // A new file starts with no rules.
  assert.match(app, /function buildRules\(\) \{\s*state\.rules = new Map\(\);/);
});

test("each keep rule picker has a label, and the list sits in a collapsed section", () => {
  assert.match(html, /<details id="rules-details">\s*<summary>Choose a keep rule for a column<\/summary>/);
  assert.doesNotMatch(html, /<details id="rules-details" open/);
  assert.match(app, /select\.id = "rule-" \+ column;/);
  assert.match(app, /var label = make\("label", "", header\);\s*label\.htmlFor = select\.id;/);
  // The picker offers the rules from merge.js and nothing typed by hand.
  assert.match(app, /window\.DedupeMerge\.KEEP_RULES\.forEach\(function \(rule\) \{\s*var option = make\("option", "", rule\.label\);/);
});

test("the merged records download says which fields a keep rule chose", () => {
  assert.match(app, /"Fields filled from other rows", "Conflicting fields", "Fields chosen by a keep rule"\]\.concat\(/);
});

test("every group card says which record is suggested to keep and the rule that picked it", () => {
  // One place asks, with the rule and the date column picked in step 2.
  assert.match(
    app,
    /function keeperWhy\(group\) \{\s*var dateColumn = Number\(byId\("keep-date"\)\.value\);\s*return window\.DedupeMerge\.keeperWhy\(state\.rows, group\.members, group\.keeper, \{\s*rule: byId\("keep-rule"\)\.value,\s*dateColumn: dateColumn,\s*dateName: state\.headers\[dateColumn\],\s*\}\);/,
  );
  assert.equal(app.match(/DedupeMerge\.keeperWhy\(/g).length, 1);
  // The words go on the card as text, and are hidden for a group marked "Not a duplicate".
  assert.match(app, /make\("span", "keep-why-label", "Suggested keep: row " \+ \(group\.keeper \+ 2\) \+ "\."\)/);
  assert.match(app, /keepNote\.appendChild\(document\.createTextNode\(" " \+ kept\.text\)\);/);
  assert.match(app, /if \(keepNote\) keepNote\.hidden = group\.decision === "not";/);
  // The record to keep is still picked by the shared engine and nowhere else.
  assert.equal(app.match(/DedupeMatch\.chooseKeepers\(/g).length, 1);
});

test("the fill rates table is built as text, downloaded by the one helper, and worked out in the worker for a large file", () => {
  assert.match(html, /<details id="fill">\s*<summary>Field fill rates: records in duplicate groups against the rest<\/summary>/);
  assert.doesNotMatch(html, /<details id="fill" open/);
  assert.match(html, /<button type="button" id="export-fill" class="button">Download fill rates as CSV<\/button>/);
  assert.match(html, /<th scope="col">Column<\/th>\s*<th scope="col">All records<\/th>\s*<th scope="col">In duplicate groups<\/th>\s*<th scope="col">Outside groups<\/th>/);
  assert.match(app, /byId\("export-fill"\)\.addEventListener\("click", exportFill\);/);
  const save = app.match(/function exportFill\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(save, /download\(window\.DedupeHealth\.fillTable\(state\.headers, state\.fill\), "field-fill-rates\.csv"\);/);
  assert.doesNotMatch(save, /Blob|serialize/);
  const show = app.match(/function renderFill\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(show, /row\.appendChild\(make\("th", "", state\.headers\[index\]\)\);/);
  // A large file: the worker's answer is used when it fits the file on screen.
  // Otherwise, and for a small file, the page counts.
  assert.match(app, /finish\(event\.data\.result, map, moveFocus, event\.data\.fill\);/);
  assert.match(
    app,
    /state\.fill =\s*fill && Array\.isArray\(fill\.columns\) && fill\.columns\.length === state\.headers\.length && fill\.records === state\.rows\.length\s*\? fill\s*: window\.DedupeHealth\.fillRates\(state\.rows, state\.headers\.length, result\.groups\);/,
  );
  assert.equal(app.match(/DedupeHealth\.fillRates\(/g).length, 1);
  const worker = read("worker.js");
  assert.match(worker, /var rows = job\.held \? held : job\.rows;/);
  assert.match(worker, /var fill = Array\.isArray\(rows\) \? self\.DedupeHealth\.fillRates\(rows, job\.held \? heldColumns : job\.columns, result\.groups\) : null;/);
});

test("a new main file lets go of the second file of step 4 and the earlier export of step 5", () => {
  const load = app.match(/function loadTable\(parsed, fileName, isSample\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(load, /clearCross\(\);\s*clearTrend\(\);[\s\S]*run\(true\);/);
  const clear = app.match(/function clearCross\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(clear, /state\.cross = null;/);
  // A read or a match still under way for the old file is dropped too.
  assert.match(clear, /crossTurn\+\+;\s*secondLoads\.cross\+\+;\s*cancelSide\("cross-read"\);\s*cancelSide\("cross"\);/);
  assert.match(clear, /byId\("cross-status"\)\.textContent = "";\s*byId\("cross-results"\)\.hidden = true;/);
});

test("the copy has no long dashes", () => {
  for (const name of ["index.html", "app.js", "worker.js", "merge.js", "ignore.js", "review.js", "style.css", "README.md", "SECURITY.md"]) {
    assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
  }
});
