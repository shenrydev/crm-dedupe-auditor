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

test("search looks at the cells, the reasons and the group key, whatever the capitals", () => {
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
  // The group key.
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
  assert.match(app, /function visibleGroups\(\) \{\s*return window\.DedupeReview\.filterGroups\(state\.result\.groups, state\.rows, \{\s*confidence: byId\("filter"\)\.value,\s*decision: byId\("decision-filter"\)\.value,\s*reason: byId\("reason-filter"\)\.value,\s*size: byId\("size-filter"\)\.value,\s*search: byId\("search"\)\.value,\s*\}\);/);
  assert.match(app, /var groups = visibleGroups\(\);[\s\S]*?renderShownCount\(groups\.length\);/);
  // The decisions download still lists every group.
  assert.match(app.match(/function exportDecisions\(\) \{[\s\S]*?\n  \}\n/)[0], /state\.result\.groups\.forEach\(/);
  // A new file starts with an empty search and no reason picked.
  assert.match(app, /byId\("reason-filter"\)\.value = "any";\s*byId\("search"\)\.value = "";/);
});

// ---- Bulk decisions and undo ----

test("a bulk merge applies to strong matches nobody has decided on", () => {
  const { groups, rows } = sampleGroups();
  assert.deepEqual(numbers(review.bulkTargets(groups)), [1, 2, 3, 4, 5]);
  groups[1].decision = "not";
  groups[3].decision = "merge";
  // A group already marked either way is left out, so a bulk mark never overrules a person.
  assert.deepEqual(numbers(review.bulkTargets(groups)), [1, 3, 5]);
  // It follows whatever list it is given: here, the groups left by a filter.
  assert.deepEqual(numbers(review.bulkTargets(review.filterGroups(groups, rows, { reason: "phone" }))), [1, 3]);
  assert.deepEqual(review.bulkTargets(review.filterGroups(groups, rows, { confidence: "review" })), []);
  assert.deepEqual(review.bulkTargets([]), []);
});

// The page's own steps, on plain data: set decisions as one action, and take the last action back.
function reviewer(groups) {
  const history = review.createHistory();
  const byKey = new Map(groups.map((group) => [group.members.join(","), group]));
  return {
    history,
    decide(kind, list, decision) {
      const kept = history.record(kind, list.map((group) => ({ key: group.members.join(","), before: group.decision, after: decision })));
      list.forEach((group) => {
        group.decision = decision;
      });
      return kept;
    },
    undo() {
      const action = history.undo();
      if (action) action.changes.forEach((change) => (byKey.get(change.key).decision = change.before));
      return action;
    },
    decisions: () => groups.map((group) => group.decision),
  };
}

test("undo takes back the last action, single or bulk, and then the one before", () => {
  const { groups } = sampleGroups();
  const desk = reviewer(groups);
  assert.equal(desk.history.size(), 0);
  assert.equal(desk.undo(), null);
  assert.equal(desk.decide("single", [groups[1]], "not"), 1);
  assert.equal(desk.decide("single", [groups[5]], "merge"), 1);
  assert.equal(desk.decide("bulk", review.bulkTargets(groups), "merge"), 4);
  assert.deepEqual(desk.decisions(), ["merge", "not", "merge", "merge", "merge", "merge", "", ""]);
  assert.equal(desk.history.size(), 3);
  // The bulk mark goes back as one step. The two single decisions stay.
  const bulk = desk.undo();
  assert.equal(bulk.kind, "bulk");
  assert.equal(bulk.changes.length, 4);
  assert.deepEqual(desk.decisions(), ["", "not", "", "", "", "merge", "", ""]);
  assert.equal(desk.undo().kind, "single");
  assert.deepEqual(desk.decisions(), ["", "not", "", "", "", "", "", ""]);
  desk.undo();
  assert.deepEqual(desk.decisions(), ["", "", "", "", "", "", "", ""]);
  assert.equal(desk.undo(), null);
  assert.equal(desk.history.size(), 0);
});

test("undo puts back the decision a group had, not just a blank", () => {
  const { groups } = sampleGroups();
  const desk = reviewer(groups);
  desk.decide("single", [groups[0]], "not");
  desk.decide("single", [groups[0]], "merge");
  desk.undo();
  assert.equal(groups[0].decision, "not");
  // A decisions file that is loaded is one action too.
  desk.decide("load", [groups[0], groups[1], groups[2]], "merge");
  assert.deepEqual(desk.decisions().slice(0, 3), ["merge", "merge", "merge"]);
  assert.equal(desk.undo().kind, "load");
  assert.deepEqual(desk.decisions().slice(0, 3), ["not", "", ""]);
});

test("an action that changes nothing is not remembered, and only the last 100 actions are kept", () => {
  const { groups } = sampleGroups();
  const history = review.createHistory();
  assert.equal(history.record("bulk", []), 0);
  assert.equal(history.record("single", [{ key: "0,2", before: "merge", after: "merge" }]), 0);
  assert.equal(history.size(), 0);
  // Of a mixed action, only the real changes are kept.
  assert.equal(history.record("load", [{ key: "0,2", before: "", after: "merge" }, { key: "3,6", before: "not", after: "not" }]), 1);
  assert.deepEqual(history.undo(), { kind: "load", changes: [{ key: "0,2", before: "", after: "merge" }] });
  assert.equal(review.MAX_HISTORY, 100);
  for (let i = 0; i < 130; i++) history.record("single", [{ key: String(i), before: "", after: "merge" }]);
  assert.equal(history.size(), 100);
  assert.equal(history.undo().changes[0].key, "129");
  history.clear();
  assert.equal(history.size(), 0);
  assert.equal(history.undo(), null);
  const small = review.createHistory(2);
  ["a", "b", "c"].forEach((key) => small.record("single", [{ key, before: "", after: "not" }]));
  assert.deepEqual([small.undo().changes[0].key, small.undo().changes[0].key, small.undo()], ["c", "b", null]);
  assert.equal(groups.length, 8);
});

test("the page routes every decision change through one remembered step", () => {
  // The three ways a decision changes: a radio button, the bulk button, a decisions file.
  assert.equal(app.match(/decide\(\s*"(single|bulk|load)",/g).length, 3);
  assert.match(app, /function setDecision\(group, value\) \{\s*decide\("single", \[\{ group: group, decision: value \}\]\);/);
  assert.match(app, /decide\("load", found\.restored\);/);
  // Nothing else sets a decision, apart from the fresh groups of a new comparison and undo itself.
  assert.equal(app.match(/storeDecision\(/g).length, 2);
  assert.equal(app.match(/\.decision = /g).length, 3);
  assert.equal(app.match(/state\.decisions\.(set|delete)\(/g).length, 4);
  // The bulk button works on what the search and filters leave, on every page of the list.
  assert.match(app, /function bulkMerge\(\) \{\s*if \(!state\.result\) return;\s*var shown = visibleGroups\(\);\s*var targets = window\.DedupeReview\.bulkTargets\(shown\);/);
  // The history is in the page's memory, and a new file starts it empty.
  assert.match(app, /history: window\.DedupeReview\.createHistory\(\),/);
  assert.match(app, /state\.decisions = new Map\(\);\s*state\.history\.clear\(\);/);
  assert.doesNotMatch(read("review.js"), /\bdocument\b|\bwindow\b|postMessage|Storage|indexedDB/);
});

test("the bulk and undo buttons start switched off, are described, and report what they did", () => {
  assert.match(html, /<button type="button" id="bulk-merge" class="button" aria-describedby="bulk-help" disabled>Mark all shown strong matches as merge \(0\)<\/button>/);
  assert.match(html, /<button type="button" id="undo" class="button" disabled>Undo last decision<\/button>/);
  assert.match(html, /<p id="bulk-status" class="help" role="status"><\/p>/);
  assert.match(app, /bulk\.disabled = targets === 0;\s*byId\("undo"\)\.disabled = state\.history\.size\(\) === 0;/);
  // A button that switches itself off hands the keyboard focus on.
  assert.match(app, /focusFirst\(\["undo", "search"\]\);/);
  assert.match(app, /focusFirst\(\["undo", "bulk-merge", "search"\]\);/);
});

// A group of the given size, for the size filter.
const sized = (number, size) => ({ number, key: "g-" + number, confidence: "review", decision: "", reasons: [], members: Array.from({ length: size }, (unused, index) => number * 100 + index) });

test("the size filter keeps groups of 2, of 3 to 5, or of more than 5 records", () => {
  const groups = [2, 3, 4, 5, 6, 7, 40, 2].map((size, index) => sized(index + 1, size));
  const by = (size) => numbers(review.filterGroups(groups, [], { size }));
  assert.deepEqual(by("any"), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(by("2"), [1, 8]);
  assert.deepEqual(by("3to5"), [2, 3, 4]);
  assert.deepEqual(by("over5"), [5, 6, 7]);
  // Every group is under exactly one of the three sizes.
  assert.deepEqual(review.sizeCounts(groups), [8, 2, 3, 3]);
  assert.deepEqual(review.SIZES.map((choice) => choice.value), ["any", "2", "3to5", "over5"]);
});

test("a size that is missing or not known lets every group through", () => {
  const groups = [2, 4, 9].map((size, index) => sized(index + 1, size));
  for (const size of [undefined, null, "", "any", "3", "3-5", 2, "__proto__", "constructor", "toString", {}, ["2"]]) {
    assert.deepEqual(numbers(review.filterGroups(groups, [], { size })), [1, 2, 3], String(size));
  }
});

test("the size filter narrows together with the other filters, and the sample holds only pairs", () => {
  const { groups, rows } = sampleGroups();
  assert.deepEqual(review.sizeCounts(groups), [8, 8, 0, 0]);
  assert.deepEqual(numbers(review.filterGroups(groups, rows, { size: "2", reason: "phone" })).length, 2);
  assert.deepEqual(review.filterGroups(groups, rows, { size: "3to5", reason: "phone" }), []);
  const mixed = [sized(1, 2), sized(2, 4), sized(3, 4)];
  mixed[1].confidence = "strong";
  assert.deepEqual(numbers(review.filterGroups(mixed, [], { size: "3to5", confidence: "strong" })), [2]);
});

test("the page offers the same sizes, labelled, and a new file starts at any size", () => {
  const options = [...html.match(/<select id="size-filter">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((found) => ({ value: found[1], label: found[2] }));
  assert.deepEqual(options, review.SIZES.map((choice) => ({ value: choice.value, label: choice.label })));
  assert.match(html, /<label for="size-filter">Size<\/label>/);
  assert.match(app, /\["filter", "decision-filter", "reason-filter", "size-filter"\]\.forEach\(function \(id\) \{\s*byId\(id\)\.addEventListener\("change", function \(\) \{\s*state\.shown = PAGE;\s*renderGroups\(\);/);
  assert.match(app, /byId\("size-filter"\)\.value = "any";/);
});

test("each shortcut is one plain letter, and no two share a key", () => {
  const keysUsed = review.SHORTCUTS.map((entry) => entry.key);
  assert.deepEqual(keysUsed, ["j", "k", "m", "n", "u"]);
  assert.equal(new Set(keysUsed).size, keysUsed.length);
  assert.deepEqual(review.SHORTCUTS.map((entry) => entry.action), ["next", "previous", "merge", "not", "undecided"]);
  for (const entry of review.SHORTCUTS) {
    assert.equal(review.shortcutFor({ key: entry.key }, { tag: "BODY" }), entry.action);
    assert.equal(review.shortcutFor({ key: entry.key.toUpperCase() }, { tag: "article" }), entry.action);
    // A radio button or a tick box takes no typed text, so the key is free there.
    assert.equal(review.shortcutFor({ key: entry.key }, { tag: "INPUT", type: "radio" }), entry.action);
    assert.equal(review.shortcutFor({ key: entry.key }, { tag: "INPUT", type: "checkbox" }), entry.action);
    assert.equal(review.shortcutFor({ key: entry.key }, { tag: "BUTTON", type: "button" }), entry.action);
  }
});

test("a key typed into a text box or a picker, or with a modifier, is never a shortcut", () => {
  for (const target of [{ tag: "INPUT", type: "search" }, { tag: "INPUT", type: "text" }, { tag: "INPUT", type: "file" }, { tag: "INPUT" }, { tag: "TEXTAREA" }, { tag: "textarea" }, { tag: "SELECT", type: "select-one" }, { tag: "DIV", editable: true }]) {
    for (const entry of review.SHORTCUTS) assert.equal(review.shortcutFor({ key: entry.key }, target), "", JSON.stringify(target));
  }
  for (const held of ["ctrlKey", "altKey", "metaKey", "repeat"]) {
    assert.equal(review.shortcutFor({ key: "j", [held]: true }, { tag: "BODY" }), "", held);
  }
  // Shift is allowed, so the keys still work with caps lock on.
  assert.equal(review.shortcutFor({ key: "M", shiftKey: true }, { tag: "BODY" }), "merge");
  for (const key of ["a", "Enter", "ArrowDown", " ", "jj", "", "__proto__", "constructor", "toString", null, undefined, 7, {}]) {
    assert.equal(review.shortcutFor({ key }, { tag: "BODY" }), "", String(key));
  }
  assert.equal(review.shortcutFor(null, null), "");
  assert.equal(review.shortcutFor({ key: "j" }), "next");
  assert.equal(review.shortcutFor({ key: "j" }, { tag: { toString: null } }), "next");
});

test("moving between groups starts at the first, stops at each end, and never wraps", () => {
  assert.equal(review.step(-1, 8, 1), 0);
  assert.equal(review.step(-1, 8, -1), 0);
  assert.equal(review.step(0, 8, 1), 1);
  assert.equal(review.step(6, 8, 1), 7);
  assert.equal(review.step(7, 8, 1), 7);
  assert.equal(review.step(3, 8, -1), 2);
  assert.equal(review.step(0, 8, -1), 0);
  assert.equal(review.step(0, 1, 1), 0);
  // No groups, or a position that is not one: nowhere to go, or back to the start.
  assert.equal(review.step(0, 0, 1), -1);
  assert.equal(review.step(-1, 0, -1), -1);
  assert.equal(review.step(9, 8, 1), 0);
  assert.equal(review.step(NaN, 8, 1), 0);
  assert.equal(review.step(undefined, 8, -1), 0);
});

test("the shortcuts are off until a labelled box is ticked, and the page lists every key", () => {
  assert.match(html, /<input id="shortcuts" type="checkbox" aria-describedby="shortcuts-help" \/>\s*<label for="shortcuts">Use keyboard shortcuts<\/label>/);
  assert.doesNotMatch(html, /<input id="shortcuts"[^>]*checked/);
  assert.match(html, /<p id="shortcut-status" class="help" role="status"><\/p>/);
  const help = html.match(/<p class="help" id="shortcuts-help">([\s\S]*?)<\/p>/)[1];
  assert.deepEqual([...help.matchAll(/<kbd>([^<]+)<\/kbd>/g)].map((found) => found[1]), review.SHORTCUTS.map((entry) => entry.key));
  // One listener, and it does nothing unless the box is ticked and results are on screen.
  assert.equal(app.match(/addEventListener\("key/g).length, 1);
  assert.match(app, /document\.addEventListener\("keydown", function \(event\) \{\s*if \(!byId\("shortcuts"\)\.checked \|\| !state\.result \|\| byId\("results"\)\.hidden\) return;/);
  assert.match(app, /var action = window\.DedupeReview\.shortcutFor\(event, \{ tag: at\.tagName, type: at\.type, editable: at\.isContentEditable \}\);\s*if \(action === ""\) return;\s*event\.preventDefault\(\);\s*shortcut\(action\);/);
});

test("a decision made by key presses the group's own button, so it can be undone like a click", () => {
  const body = app.match(/function shortcut\(action\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(body, /byId\("decision-" \+ number \+ "-" \+ \(value \|\| "none"\)\)\.click\(\);/);
  assert.doesNotMatch(body, /storeDecision|setDecision|decide\(|\.decision = /);
  // Each card can take the focus and is named by its heading.
  assert.match(app, /card\.id = "group-" \+ group\.number;\s*card\.tabIndex = -1;\s*card\.setAttribute\("aria-labelledby", "group-title-" \+ group\.number\);/);
  assert.match(read("style.css"), /\.group:focus \{\s*outline: 2px solid var\(--accent\);/);
});
