// The search box, the filters, bulk decisions and undo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const csv = require("../csv.js");
const match = require("../match.js");
const keys = require("../keys.js");
const review = require("../review.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");

// The sample file, grouped the way the page groups it when it first loads.
function sampleGroups() {
  require("../sample.js");
  const parsed = csv.parse(globalThis.DedupeSample.text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  const groups = match.findDuplicates(records).groups;
  const made = keys.groupKeys(groups, records, parsed.rows, -1);
  groups.forEach((group, index) => {
    group.number = index + 1;
    group.key = made[index];
    group.decision = "";
  });
  return { groups, rows: parsed.rows };
}

const numbers = (groups) => groups.map((group) => group.number);

test("with no search and no filter every group is shown, in order", () => {
  const { groups, rows } = sampleGroups();
  assert.equal(groups.length, 8);
  for (const filters of [undefined, {}, { confidence: "all", decision: "any", reason: "any", search: "" }, { search: "   " }, { confidence: "__proto__", decision: "constructor", reason: "toString", search: null }]) {
    assert.deepEqual(numbers(review.filterGroups(groups, rows, filters)), [1, 2, 3, 4, 5, 6, 7, 8]);
  }
});

test("the reason filter keeps groups that matched in that way", () => {
  const { groups, rows } = sampleGroups();
  const by = (reason) => review.filterGroups(groups, rows, { reason });
  for (const choice of review.REASONS) {
    if (choice.types === null) continue;
    const shown = by(choice.value);
    assert.ok(shown.length > 0, choice.value);
    shown.forEach((group) => assert.ok(group.reasons.some((reason) => choice.types.includes(reason.type))));
    groups.filter((group) => !shown.includes(group)).forEach((group) => assert.ok(!group.reasons.some((reason) => choice.types.includes(reason.type))));
  }
  assert.deepEqual(
    review.REASONS.map((choice) => [choice.value, by(choice.value).length]),
    [["any", 8], ["email", 2], ["phone", 2], ["name", 6], ["website", 4], ["address", 4]],
  );
});

test("a company email domain counts as email, and a similar name or a person counts as name", () => {
  const group = (number, type) => ({ number, key: "g-" + number, confidence: "review", decision: "", members: [], reasons: [{ type, label: "", value: "" }] });
  const groups = ["email", "emailDomain", "phone", "name", "closeName", "person", "website", "address"].map((type, index) => group(index + 1, type));
  const by = (reason) => numbers(review.filterGroups(groups, [], { reason }));
  assert.deepEqual(by("email"), [1, 2]);
  assert.deepEqual(by("phone"), [3]);
  assert.deepEqual(by("name"), [4, 5, 6]);
  assert.deepEqual(by("website"), [7]);
  assert.deepEqual(by("address"), [8]);
  // Every kind of match the matching can report is under one of the choices.
  const covered = [].concat(...review.REASONS.filter((choice) => choice.types).map((choice) => choice.types));
  const reported = [...read("match.js").matchAll(/type: "([A-Za-z]+)"/g)].map((found) => found[1]);
  assert.ok(reported.length >= 8);
  reported.forEach((type) => assert.ok(covered.includes(type), type));
});

test("search looks at the cells, the reasons, the group number and the key, whatever the capitals", () => {
  const { groups, rows } = sampleGroups();
  const find = (search) => numbers(review.filterGroups(groups, rows, { search }));
  // A cell of a record: the owner column, which is not matched on.
  assert.deepEqual(find("tomas ashgrove"), [8]);
  assert.deepEqual(find("BRIGHTWELL"), [2]);
  // Every word has to be found, in any order and anywhere in the group.
  assert.deepEqual(find("boise copperline"), [3]);
  assert.deepEqual(find("copperline austin"), []);
  // The cleaned value in a reason, which is in no cell as typed.
  assert.deepEqual(find("5550100105"), [3]);
  assert.deepEqual(find("same address"), [1, 2, 4, 8]);
  // The group number and the key.
  assert.deepEqual(find("group 7"), [7]);
  assert.deepEqual(find(groups[4].key.toUpperCase()), [5]);
  assert.deepEqual(find("no such text anywhere"), []);
  // Odd text is only ever looked for.
  assert.deepEqual(find("<img src=x onerror=alert(1)>"), []);
  assert.deepEqual(find(".*"), []);
  // Only the first 200 characters are used.
  assert.deepEqual(find("brightwell" + " ".repeat(200) + "zzzz"), [2]);
});

test("search and the filters narrow together", () => {
  const { groups, rows } = sampleGroups();
  groups[0].decision = "merge";
  groups[2].decision = "not";
  const find = (filters) => numbers(review.filterGroups(groups, rows, filters));
  assert.deepEqual(find({ decision: "merge" }), [1]);
  assert.deepEqual(find({ decision: "not" }), [3]);
  assert.deepEqual(find({ decision: "undecided" }), [2, 4, 5, 6, 7, 8]);
  assert.deepEqual(find({ confidence: "strong" }), [1, 2, 3, 4, 5]);
  assert.deepEqual(find({ confidence: "review" }), [6, 7, 8]);
  assert.deepEqual(find({ confidence: "strong", reason: "phone", decision: "undecided" }), []);
  assert.deepEqual(find({ confidence: "strong", reason: "address", search: "portland" }), [4]);
  assert.deepEqual(find({ confidence: "review", reason: "address", search: "portland" }), []);
});

test("searching 10,000 groups is quick enough to follow the typing", () => {
  const rows = [];
  const groups = [];
  for (let i = 0; i < 20000; i++) rows.push(["A-" + i, "Company " + (i >> 1), "team@site" + (i >> 1) + ".example", "Tampa", "Owner " + (i % 12)]);
  for (let i = 0; i < 10000; i++) groups.push({ number: i + 1, key: "g-" + i, confidence: "strong", decision: "", members: [2 * i, 2 * i + 1], reasons: [{ type: "email", label: "Same email", value: "team@site" + i + ".example" }] });
  const started = Date.now();
  const found = review.filterGroups(groups, rows, { search: "site9999.example owner 6" });
  assert.deepEqual(numbers(found), [10000]);
  assert.ok(Date.now() - started < 1000);
});

test("the page offers the same reasons, a labelled search box and a count that is announced", () => {
  const options = [...html.match(/<select id="reason-filter">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((found) => ({ value: found[1], label: found[2] }));
  assert.deepEqual(options, review.REASONS.map((choice) => ({ value: choice.value, label: choice.label })));
  assert.match(html, /<label for="reason-filter">Reason<\/label>/);
  assert.match(html, /<label for="search">Search<\/label>\s*<input type="search" id="search" maxlength="200" autocomplete="off" spellcheck="false" aria-describedby="shown-count" \/>/);
  assert.match(html, /<p id="shown-count" class="help" role="status" hidden><\/p>/);
  // One place decides what is shown, and the list, the count and the downloads all use it.
  assert.equal(app.match(/DedupeReview\.filterGroups\(/g).length, 1);
  assert.match(app, /function visibleGroups\(\) \{\s*return window\.DedupeReview\.filterGroups\(state\.result\.groups, state\.rows, \{\s*confidence: byId\("filter"\)\.value,\s*decision: byId\("decision-filter"\)\.value,\s*reason: byId\("reason-filter"\)\.value,\s*search: byId\("search"\)\.value,\s*\}\);/);
  assert.match(app, /var groups = visibleGroups\(\);[\s\S]*?renderShownCount\(groups\.length\);/);
  // The decisions download still lists every group.
  assert.match(app.match(/function exportDecisions\(\) \{[\s\S]*?\n  \}\n/)[0], /state\.result\.groups\.forEach\(/);
  // A new file starts with an empty search and no reason picked.
  assert.match(app, /byId\("reason-filter"\)\.value = "any";\s*byId\("search"\)\.value = "";/);
});
