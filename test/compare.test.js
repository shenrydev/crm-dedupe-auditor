// A second file matched against the first, and an earlier export compared
// with this one.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const csv = require("../csv.js");
const match = require("../match.js");
const keys = require("../keys.js");
const ignore = require("../ignore.js");
const compare = require("../compare.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");
const plain = (value) => JSON.parse(JSON.stringify(value));

// A file read the way the page reads it: columns picked by their headers.
function load(text) {
  const parsed = csv.parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  return { headers: parsed.headers, rows: parsed.rows, map, records };
}

function sample() {
  require("../sample.js");
  const now = load(globalThis.DedupeSample.text);
  const then = load(globalThis.DedupeSample.earlier.text);
  const leads = load(globalThis.DedupeSample.incoming.text);
  return { now, then, leads, groups: match.findDuplicates(now.records).groups };
}

const ids = (file) => file.rows.map((row) => row[0]);
// The groups as the page sends them: who is in each, and how sure the match is.
const slim = (groups) => groups.map((group) => ({ members: group.members, confidence: group.confidence }));
const statuses = (result) => result.groups.map((entry) => entry.status);

// ---- A second file matched against the first ----

test("the sample lead list: 4 of 8 rows match, in 5 pairs, and one row matches two records", () => {
  const { now, leads } = sample();
  const result = compare.check(now.records, leads.records, {});
  assert.deepEqual(result.stats, { incoming: 8, matched: 4, fresh: 4, shareMatched: 50, pairs: 5 });
  // File rows are two more than positions: the header row, and counting from 1.
  const listed = result.rows.map((entry) => entry.matches.map((found) => [found.index + 2, found.why]));
  assert.deepEqual(listed, [
    [[2, ["Same name"]], [4, ["Same name"]]],
    [[3, ["Same website"]]],
    [[2, ["Same email"]]],
    [],
    [],
    [[3, ["Same phone"]]],
    [],
    [],
  ]);
  result.rows.forEach((entry) => assert.equal(entry.more, 0));
});

test("it says what the matching's own check says, and only adds to it", () => {
  const { now, leads } = sample();
  const result = compare.check(now.records, leads.records, {});
  const own = match.crossCheck(now.records, leads.records, {});
  assert.deepEqual(
    result.rows.map((entry) => ({ matched: entry.matched, baseIndex: entry.baseIndex, reasons: entry.reasons })),
    own.rows,
  );
  // The first record listed is the one the matching names.
  result.rows.forEach((entry) => {
    if (entry.matched) assert.equal(entry.matches[0].index, entry.baseIndex);
    else assert.equal(entry.baseIndex, -1);
  });
  const { pairs, ...rest } = result.stats;
  assert.deepEqual(rest, own.stats);
  assert.equal(pairs, 5);
});

test("one pair says everything the two records share", () => {
  const base = [
    { name: "Acme Tools", phone: "555-010-0101", email: "a@acme.example" },
    { name: "Other", phone: "(555) 010-0101" },
    { name: "ACME TOOLS, INC." },
  ];
  const result = compare.check(base, [{ name: "Acme Tools Inc", phone: "555.010.0101" }], {});
  assert.deepEqual(result.rows[0].matches, [
    { index: 0, why: ["Same phone", "Same name"] },
    { index: 1, why: ["Same phone"] },
    { index: 2, why: ["Same name"] },
  ]);
  assert.equal(result.stats.pairs, 3);
});

test("the ignore list and the email domain choice hold for the second file", () => {
  const { now, leads } = sample();
  const result = compare.check(now.records, leads.records, { ignore: ["billing@harborpine.example", "555-010-0102"] });
  assert.equal(result.stats.matched, 2);
  assert.equal(result.stats.pairs, 3);
  // The files themselves are left as they were.
  assert.equal(now.records[0].email, "billing@harborpine.example");
  assert.equal(leads.records[2].email, "billing@harborpine.example");

  const base = [{ email: "ap@brightwell.example" }];
  const incoming = [{ email: "sales@brightwell.example" }];
  assert.equal(compare.check(base, incoming, {}).stats.matched, 0);
  const on = compare.check(base, incoming, { emailDomains: true });
  assert.deepEqual(on.rows[0].matches, [{ index: 0, why: ["Same company email domain"] }]);
  // A listed website stops the domain match, as it does in the main check.
  assert.equal(compare.check(base, incoming, { emailDomains: true, ignore: ["brightwell.example"] }).stats.matched, 0);
});

test("a value on more than 25 records is not a match, and a long list of matches is cut at 25", () => {
  const shared = (count, phone) => Array.from({ length: count }, (_, i) => ({ name: "Branch " + i, phone }));
  // 26 records share the number: a default value, not a match.
  assert.equal(compare.check(shared(26, "555-010-0100"), [{ phone: "555 010 0100" }], {}).stats.matched, 0);
  // 25 share it: all 25 are listed.
  const all = compare.check(shared(25, "555-010-0100"), [{ phone: "555 010 0100" }], {});
  assert.equal(all.rows[0].matches.length, 25);
  assert.equal(all.rows[0].more, 0);
  // 25 by phone and 25 others by email: the first 25 are listed and the rest are counted.
  const base = shared(25, "555-010-0100").concat(Array.from({ length: 25 }, (_, i) => ({ name: "Desk " + i, email: "info@site.example" })));
  const both = compare.check(base, [{ phone: "555 010 0100", email: "INFO@site.example" }], {});
  assert.equal(compare.MAX_MATCHES, 25);
  assert.equal(both.rows[0].matches.length, 25);
  assert.equal(both.rows[0].more, 25);
  assert.equal(both.stats.pairs, 25);
  assert.deepEqual(both.rows[0].matches.map((found) => found.index), Array.from({ length: 25 }, (_, i) => i));
});

test("empty files, empty records and odd values break nothing", () => {
  assert.deepEqual(compare.check([], [], {}).stats, { incoming: 0, matched: 0, fresh: 0, shareMatched: 0, pairs: 0 });
  assert.equal(compare.check([{ name: "Acme" }], [], undefined).stats.matched, 0);
  assert.equal(compare.check([], [{ name: "Acme" }], null).rows[0].matched, false);
  const odd = [{}, { name: null, phone: undefined, email: 7 }, { name: "__proto__" }, { name: "constructor", website: "constructor.example" }, { name: "N/A", phone: "000-000-0000" }];
  const result = compare.check(odd, odd, { ignore: [null, 7, {}, "__proto__"] });
  assert.equal(result.rows.length, 5);
  assert.equal(result.rows[0].matched, false);
  // A placeholder is never a match, not even with itself.
  assert.equal(result.rows[4].matched, false);
  assert.deepEqual(result.rows[3].matches, [{ index: 3, why: ["Same website", "Same name"] }]);
  assert.equal({}.name, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "matches"), false);
});

// ---- Finding a column of one file in another ----

test("a column is found in the other file by its header", () => {
  const first = ["Account ID", "Account Name", "Phone", "Phone", "Notes"];
  assert.equal(compare.sameColumn(first, 1, ["Phone", "  account name ", "Account ID"]), 1);
  assert.equal(compare.sameColumn(first, 0, ["Phone", "account name", "ACCOUNT ID"]), 2);
  // The second "Phone" here is the second "Phone" there, or the only one.
  assert.equal(compare.sameColumn(first, 3, ["Phone", "x", "Phone"]), 2);
  assert.equal(compare.sameColumn(first, 2, ["Phone", "x", "Phone"]), 0);
  assert.equal(compare.sameColumn(first, 3, ["x", "Phone"]), 1);
  // No such column, or a position that is not one.
  assert.equal(compare.sameColumn(first, 4, ["Phone", "Account Name"]), -1);
  assert.equal(compare.sameColumn(first, -1, first), -1);
  assert.equal(compare.sameColumn(first, 9, first), -1);
  assert.equal(compare.sameColumn(first, "1", first), -1);
  assert.equal(compare.sameColumn(first, 1.5, first), -1);
  assert.equal(compare.sameColumn(null, 0, first), -1);
  assert.equal(compare.sameColumn(first, 0, undefined), -1);
  assert.equal(compare.sameColumn(["__proto__"], 0, ["constructor", "__PROTO__ "]), 1);
  assert.equal(compare.sameColumn([null], 0, ["a", ""]), 1);
});

// ---- An earlier export compared with this one ----

test("the sample: 6 groups then, 8 now, 3 new, 1 resolved, 1 changed, 4 unchanged", () => {
  const { now, then, groups } = sample();
  const result = compare.trend({ records: then.records, ids: null }, { records: now.records, ids: null, groups: slim(groups) }, {});
  assert.deepEqual(result.then, { records: 23, groups: 6, strongGroups: 5, recordsInGroups: 13, extraRecords: 7 });
  assert.deepEqual(result.now, { records: 27, groups: 8, strongGroups: 5, recordsInGroups: 16, extraRecords: 8 });
  assert.deepEqual(result.counts, { fresh: 3, resolved: 1, changed: 1, same: 4 });
  assert.equal(result.direction, "growing");
  // New groups first, then the changed, the resolved and the unchanged.
  assert.deepEqual(statuses(result), ["new", "new", "new", "changed", "resolved", "same", "same", "same", "same"]);
  // Group numbers on the page are one more than positions.
  assert.deepEqual(result.groups.map((entry) => entry.now + 1), [3, 6, 8, 5, 0, 1, 2, 4, 7]);
  // Each new group holds one record that was not in the earlier export.
  result.groups.slice(0, 3).forEach((entry) => assert.deepEqual([entry.recordsThen, entry.recordsNow, entry.added, entry.gone], [0, 2, 1, 0]));
  // One group went from three records to two: one was merged away.
  assert.deepEqual([result.groups[3].recordsThen, result.groups[3].recordsNow, result.groups[3].added, result.groups[3].gone], [3, 2, 0, 1]);
  // One group is gone: one of its two records is no longer in the file.
  const resolved = result.groups[4];
  assert.deepEqual([resolved.now, resolved.recordsThen, resolved.recordsNow, resolved.gone], [-1, 2, 0, 1]);
  assert.deepEqual(result.thenGroups[resolved.then[0]].members.map((member) => then.rows[member][0]), ["A-0998", "A-1012"]);
  assert.match(result.thenGroups[resolved.then[0]].why.join("; "), /Same phone: 5550100112/);
  // Every count adds up.
  assert.equal(result.counts.fresh + result.counts.changed + result.counts.same, result.now.groups);
});

test("with a record ID column the sample gives the same counts, and the keys are the page's keys", () => {
  const { now, then, groups } = sample();
  const result = compare.trend({ records: then.records, ids: ids(then) }, { records: now.records, ids: ids(now), groups: slim(groups) }, {});
  assert.deepEqual(result.counts, { fresh: 3, resolved: 1, changed: 1, same: 4 });
  const made = keys.groupKeys(groups, now.records, now.rows, 0);
  result.groups.forEach((entry) => {
    if (entry.now >= 0) assert.equal(entry.key, made[entry.now]);
    else assert.equal(entry.key, "");
    if (entry.status === "same") assert.deepEqual(entry.thenKeys, [entry.key]);
    if (entry.status === "new") assert.deepEqual(entry.thenKeys, []);
  });
  // Without one, the keys are the ones made from the cleaned values.
  const loose = compare.trend({ records: then.records, ids: null }, { records: now.records, ids: null, groups: slim(groups) }, {});
  const looseKeys = keys.groupKeys(groups, now.records, now.rows, -1);
  loose.groups.forEach((entry) => {
    if (entry.now >= 0) assert.equal(entry.key, looseKeys[entry.now]);
  });
});

// A small pair of exports to bend one way and another.
function pair(thenRecords, nowRecords, options, withIds) {
  const groups = match.findDuplicates(ignore.apply(nowRecords, options && options.ignore).records, ignore.forMatching(options || {}, options && options.ignore)).groups;
  return compare.trend(
    { records: thenRecords, ids: withIds ? thenRecords.map((record) => record.id) : null },
    { records: nowRecords, ids: withIds ? nowRecords.map((record) => record.id) : null, groups: slim(groups) },
    options,
  );
}

test("an export compared with itself is all unchanged, and holding steady", () => {
  const { now, groups } = sample();
  const result = compare.trend({ records: now.records, ids: null }, { records: now.records, ids: null, groups: slim(groups) }, {});
  assert.deepEqual(result.counts, { fresh: 0, resolved: 0, changed: 0, same: 8 });
  assert.equal(result.direction, "flat");
  assert.deepEqual(result.then, result.now);
  // Sorting the newer export changes nothing: a record is known by what it is, not where it sits.
  const turned = now.records.slice().reverse();
  const turnedGroups = match.findDuplicates(turned).groups;
  const again = compare.trend({ records: now.records, ids: null }, { records: turned, ids: null, groups: slim(turnedGroups) }, {});
  assert.deepEqual(again.counts, { fresh: 0, resolved: 0, changed: 0, same: 8 });
});

test("a cleanup shows as shrinking, and says whether the records were merged or fixed", () => {
  const then = [
    { id: "1", name: "Acme Tools", phone: "555-010-0101" },
    { id: "2", name: "Acme Tools Inc", phone: "555-010-0101" },
    { id: "3", name: "Birch Lane", email: "hi@birch.example" },
    { id: "4", name: "Birch Ln Co", email: "hi@birch.example" },
    { id: "5", name: "Cedar Row" },
  ];
  // Record 2 was merged away. Record 4 was given its own email.
  const now = [then[0], then[2], { id: "4", name: "Birch Ln Co", email: "team@birchln.example" }, then[4]];
  const result = pair(then, now, {}, true);
  assert.deepEqual(result.counts, { fresh: 0, resolved: 2, changed: 0, same: 0 });
  assert.equal(result.direction, "shrinking");
  assert.deepEqual(result.groups.map((entry) => [entry.status, entry.recordsThen, entry.gone]), [["resolved", 2, 1], ["resolved", 2, 0]]);
  assert.equal(result.now.groups, 0);
  assert.equal(result.then.groups, 2);
});

test("a group that gains a record, loses one, or joins another is changed, not new", () => {
  const a = { id: "1", name: "Acme Tools", phone: "555-010-0101" };
  const b = { id: "2", name: "Acme Tools Inc", phone: "555-010-0101" };
  const c = { id: "3", name: "Acme Tools LLC", email: "c@acme.example" };
  const d = { id: "4", name: "Delta Yard", email: "d@delta.example" };
  const e = { id: "5", name: "Delta Yard Co", email: "d@delta.example" };
  // Gains one.
  let result = pair([a, b, d], [a, b, c, d], {}, true);
  assert.deepEqual(result.counts, { fresh: 0, resolved: 0, changed: 1, same: 0 });
  assert.deepEqual([result.groups[0].recordsThen, result.groups[0].recordsNow, result.groups[0].added, result.groups[0].gone], [2, 3, 1, 0]);
  assert.equal(result.direction, "growing");
  // Loses one but is still a group.
  result = pair([a, b, c], [a, c], {}, true);
  assert.deepEqual(statuses(result), ["changed"]);
  assert.deepEqual([result.groups[0].recordsThen, result.groups[0].recordsNow, result.groups[0].gone], [3, 2, 1]);
  assert.equal(result.direction, "shrinking");
  // Two earlier groups joined by one new record that ties them together.
  const bridge = { id: "6", name: "Acme Tools", email: "d@delta.example" };
  result = pair([a, b, d, e], [a, b, d, e, bridge], {}, true);
  assert.deepEqual(result.counts, { fresh: 0, resolved: 0, changed: 1, same: 0 });
  assert.deepEqual(result.groups[0].then, [0, 1]);
  assert.equal(result.groups[0].thenKeys.length, 2);
  assert.deepEqual([result.groups[0].recordsThen, result.groups[0].recordsNow, result.groups[0].added], [4, 5, 1]);
  // One fewer group, but more records in groups: that is neither growing nor shrinking.
  assert.equal(result.direction, "mixed");
});

test("with a record ID an edited record is the same record, and without one it is not", () => {
  const then = [
    { id: "1", name: "Acme Tools", phone: "555-010-0101" },
    { id: "2", name: "Acme Tools Inc", phone: "555-010-0101", email: "ap@acme.example" },
  ];
  // The second record got a website since. It is still the same pair.
  const now = [then[0], Object.assign({}, then[1], { website: "acme.example" })];
  assert.deepEqual(pair(then, now, {}, true).counts, { fresh: 0, resolved: 0, changed: 0, same: 1 });
  const loose = pair(then, now, {}, false);
  assert.deepEqual(loose.counts, { fresh: 0, resolved: 0, changed: 1, same: 0 });
  assert.deepEqual([loose.groups[0].added, loose.groups[0].gone], [1, 1]);
  // A record with a blank ID falls back to its values, as the group keys do.
  const blank = pair(then.map((r) => Object.assign({}, r, { id: " " })), then.map((r) => Object.assign({}, r, { id: "" })), {}, true);
  assert.deepEqual(blank.counts, { fresh: 0, resolved: 0, changed: 0, same: 1 });
});

test("the earlier export is compared with the same choices: the ignore list, close names, email domains", () => {
  const then = [
    { name: "Lantern Fish", phone: "555-010-0100" },
    { name: "Lanternfish", phone: "555-010-0100" },
    { name: "Other Co", phone: "555-010-0100" },
  ];
  // The shared switchboard number is on the ignore list, so it ties nothing then or now.
  assert.equal(pair(then, then, { ignore: ["555-010-0100"] }, false).then.groups, 0);
  const close = pair(then, then, { ignore: ["555-010-0100"], closeNames: true }, false);
  assert.deepEqual(close.counts, { fresh: 0, resolved: 0, changed: 0, same: 1 });
  assert.equal(close.then.recordsInGroups, 2);
  const mail = [{ email: "ap@brightwell.example" }, { email: "sales@brightwell.example" }];
  assert.equal(pair(mail, mail, {}, false).then.groups, 0);
  assert.equal(pair(mail, mail, { emailDomains: true }, false).then.groups, 1);
  assert.equal(pair(mail, mail, { emailDomains: true, ignore: ["brightwell.example"] }, false).then.groups, 0);
  // The records handed in are never changed.
  assert.deepEqual(then[0], { name: "Lantern Fish", phone: "555-010-0100" });
});

test("empty exports and hostile record IDs break nothing", () => {
  const none = compare.trend({ records: [], ids: null }, { records: [], ids: null, groups: [] }, undefined);
  assert.deepEqual(none.counts, { fresh: 0, resolved: 0, changed: 0, same: 0 });
  assert.equal(none.direction, "flat");
  assert.deepEqual(none.groups, []);
  // Nothing before: every group is new. Nothing now: every group is resolved.
  const two = [{ name: "Acme", phone: "555-010-0101" }, { name: "Acme Inc", phone: "555-010-0101" }];
  assert.deepEqual(statuses(pair([], two, {}, false)), ["new"]);
  const gone = pair(two, [], {}, false);
  assert.deepEqual(statuses(gone), ["resolved"]);
  assert.equal(gone.groups[0].gone, 2);
  // IDs that are names of things every object has, formulas and markup are only ever compared as text.
  const odd = ["__proto__", "constructor", "=HYPERLINK(\"http://evil.example\")", "<img src=x onerror=alert(1)>", "toString", "hasOwnProperty"];
  const records = odd.map((id, index) => ({ id, name: "Company " + (index >> 1), phone: "555-010-01" + String(index >> 1).padStart(2, "0") }));
  const result = pair(records, records.slice().reverse(), {}, true);
  assert.deepEqual(result.counts, { fresh: 0, resolved: 0, changed: 0, same: 3 });
  assert.equal({}.status, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "then"), false);
  // An ids list that is not a list is taken as no IDs at all.
  const loose = compare.trend({ records: two, ids: "12" }, { records: two, ids: { length: 2 }, groups: slim(match.findDuplicates(two).groups) }, {});
  assert.deepEqual(loose.counts, { fresh: 0, resolved: 0, changed: 0, same: 1 });
  // Two rows that are the same record twice: three then and two now is a change, not the same group.
  const twin = { id: "7", name: "Twin", phone: "555-010-0133" };
  const twins = pair([twin, twin, twin], [twin, twin], {}, true);
  assert.deepEqual(statuses(twins), ["changed"]);
});

test("two exports of 100,000 records each are compared in a few seconds", () => {
  const make = (count) => {
    const records = [];
    const idList = [];
    for (let i = 0; i < count; i++) {
      const twin = i % 20 === 19 ? i - 7 : i;
      records.push({ name: "Company " + twin + (twin === i ? " Holdings" : " HOLDINGS INC."), email: "team@site" + i + ".example" });
      idList.push("A-" + i);
    }
    return { records, ids: idList };
  };
  const then = make(90000);
  const now = make(100000);
  now.groups = slim(match.findDuplicates(now.records).groups);
  const started = Date.now();
  const result = compare.trend(then, now, {});
  const took = Date.now() - started;
  assert.deepEqual(result.counts, { fresh: 500, resolved: 0, changed: 0, same: 4500 });
  assert.equal(result.direction, "growing");
  assert.ok(took < 20000, "the comparison took " + took + " ms");
  const leads = now.records.slice(99000).concat(make(1000).records.map((record) => ({ name: "Fresh " + record.name, email: "x" + record.email })));
  const checkStarted = Date.now();
  const checked = compare.check(now.records, leads, {});
  assert.equal(checked.stats.matched, 1000);
  assert.ok(Date.now() - checkStarted < 20000);
});

// ---- The background worker ----

// Runs worker.js the way a browser would, with nothing in reach but what it loads.
function startWorker() {
  const vm = require("node:vm");
  const sent = [];
  const scope = { postMessage: (message) => sent.push(plain(message)) };
  scope.self = scope;
  scope.importScripts = (...names) => names.forEach((name) => vm.runInContext(read(name), context));
  const context = vm.createContext(scope);
  vm.runInContext(read("worker.js"), context);
  return { scope, sent };
}

test("the worker matches a second file and compares an earlier export the same way the page does", () => {
  const { now, then, leads, groups } = sample();
  const { scope, sent } = startWorker();
  const options = { emailDomains: false, ignore: ["Redfern Property Group"] };
  scope.onmessage({ data: { ticket: 1, base: now.records, incoming: leads.records, options } });
  assert.deepEqual(sent[0], { ticket: 1, cross: plain(compare.check(now.records, leads.records, options)) });
  assert.equal(sent[0].cross.stats.pairs, 5);

  const choices = { closeNames: false, emailDomains: false, ignore: ["Redfern Property Group"] };
  const kept = match.findDuplicates(ignore.apply(now.records, choices.ignore).records, ignore.forMatching(choices, choices.ignore)).groups;
  const job = { then: { records: then.records, ids: ids(then) }, now: { records: now.records, ids: ids(now), groups: slim(kept) }, options: choices };
  scope.onmessage({ data: Object.assign({ ticket: 2 }, job) });
  assert.deepEqual(sent[1], { ticket: 2, trend: plain(compare.trend(job.then, job.now, job.options)) });
  assert.deepEqual(sent[1].trend.counts, { fresh: 3, resolved: 1, changed: 1, same: 3 });
  assert.equal(groups.length - kept.length, 1);

  // A job it cannot read is reported, not thrown.
  scope.onmessage({ data: { ticket: 3, base: null, incoming: leads.records, options } });
  scope.onmessage({ data: { ticket: 4, then: { records: "x" }, now: job.now, options } });
  scope.onmessage({ data: { ticket: 5, then: job.then, now: null, options } });
  assert.deepEqual(sent.slice(2), [{ ticket: 3, failed: true }, { ticket: 4, failed: true }, { ticket: 5, failed: true }]);
  // The jobs it had before still work, and the rows it holds for the main file are not touched.
  scope.onmessage({ data: { ticket: 6, text: globalThis.DedupeSample.text, maxRows: 200000 } });
  scope.onmessage({ data: { ticket: 7, base: now.records, incoming: leads.records, options } });
  sent.length = 0;
  scope.onmessage({ data: { ticket: 8, held: true, map: now.map, options: {}, idColumn: -1 } });
  assert.equal(sent[0].result.groups.length, 8);
});

// ---- How the page is wired ----

test("step 4 keeps everything it had, and gains the workbook reader, the ID picker and the pairs download", () => {
  // What was there before is still there under the same names.
  for (const id of ["cross", "cross-file", "cross-sample", "cross-status", "cross-error", "cross-results", "cross-total", "cross-matched", "cross-fresh", "cross-share", "cross-columns", "cross-filter", "cross-export", "cross-head", "cross-rows", "cross-more"]) {
    assert.equal(html.match(new RegExp('id="' + id + '"', "g")).length, 1, id);
  }
  assert.match(html, /<option value="all">All rows<\/option>\s*<option value="matched">Already in your file<\/option>\s*<option value="fresh">New only<\/option>/);
  // The checked list keeps its file name and its first three columns. The new column comes after them.
  assert.match(app, /var rows = \[\["Status", "Matches row in first file", "Why", "All matching rows in first file"\]\.concat\(cross\.headers\)\];/);
  assert.match(app, /download\(rows, "checked-list\.csv"\);/);
  // New: a workbook can be the second file, its record ID can be named, and the pairs can be saved.
  assert.match(html, /<label for="cross-file">Second file \(CSV or \.xlsx\)<\/label>/);
  assert.match(html, /<label for="cross-id">Record ID column in the second file<\/label>\s*<select id="cross-id"><\/select>/);
  assert.match(html, /<button type="button" id="cross-export-pairs" class="button" aria-describedby="cross-pairs">Download matched pairs<\/button>/);
  assert.match(app, /var rows = \[\["Second file row", "Second file ID", "First file row", "First file ID", "Why"\]\];/);
  assert.match(app, /download\(rows, "matched-pairs\.csv"\);/);
  // The check itself is the one in compare.js, in the page and in the worker.
  assert.equal(app.match(/DedupeCompare\.check\(/g).length, 1);
  assert.doesNotMatch(app, /DedupeMatch\.crossCheck/);
});

test("step 5 has a labelled file picker, a sample, the four counts and a filter", () => {
  assert.match(html, /<section id="trend" class="panel" aria-labelledby="step-trend" hidden>\s*<h2 id="step-trend">5\. Compare with an earlier export<\/h2>/);
  assert.match(html, /<label for="trend-file">Earlier export \(CSV or \.xlsx\)<\/label>/);
  assert.match(html, /<button type="button" id="trend-sample" class="button" hidden>Try it with a sample earlier export<\/button>/);
  assert.match(html, /<p id="trend-error" class="error" role="alert" hidden><\/p>/);
  assert.match(html, /<p id="trend-verdict" class="trend-verdict" role="status"><\/p>/);
  const labels = [...html.matchAll(/<dt>([^<]+)<\/dt>\s*<dd id="trend-([a-z]+)">/g)].map((found) => [found[1], found[2]]);
  assert.deepEqual(labels, [["Groups then", "then"], ["Groups now", "now"], ["New groups", "new"], ["Resolved groups", "resolved"]]);
  const choices = html.match(/<select id="trend-filter">([\s\S]*?)<\/select>/)[1];
  assert.deepEqual([...choices.matchAll(/value="([a-z]+)"/g)].map((found) => found[1]), ["all", "new", "resolved", "changed", "same"]);
  // The comparison is the one in compare.js, run with the choices the groups on screen were found with.
  assert.equal(app.match(/DedupeCompare\.trend\(/g).length, 1);
  assert.match(app, /return window\.DedupeCompare\.trend\(then, now, options\);/);
  // A column the earlier export lacks stops the comparison, and the page says which.
  assert.match(app, /"The earlier export has no column named " \+ missing\.join\(", "\)/);
  // An earlier export is dropped when another first file is loaded.
  assert.match(app, /clearTrend\(\);\s*byId\("trend"\)\.hidden = false;\s*byId\("trend-sample"\)\.hidden = !isSample;/);
  // The comparison is saved by the one download helper, which neutralizes formulas.
  assert.match(app, /download\(rows, "duplicate-trend\.csv"\);/);
});

test("a large second file or earlier export is worked on in the background, with the page as the fallback", () => {
  // The same two thresholds as the first file.
  assert.match(app, /if \(file\.size < READ_AWAY_FROM \|\| typeof Worker === "undefined"\) \{\s*finished\(here\(\)\);/);
  assert.match(app, /if \(base\.length \+ incoming\.length < BUSY_FROM \|\| typeof Worker === "undefined"\) \{\s*show\(here\(\)\);/);
  assert.match(app, /if \(trend\.rows\.length \+ state\.rows\.length < BUSY_FROM \|\| typeof Worker === "undefined"\) \{\s*show\(here\(\)\);/);
  // Every job handed to the worker can be done in the page, and is when the worker fails or cannot start.
  assert.equal(app.match(/sideWork\(\s*(lane \+ "-read"|"cross"|"trend"),/g).length, 3);
  assert.match(app, /if \(reply\.failed \|\| !answer \|\| \(reply\.table && reply\.table\.ok && reply\.table\.count !== job\.rows\.length\)\) \{\s*sideHere\(job\);/);
  assert.match(app, /\} catch \(error\) \{\s*sideBroke\(null\);\s*\}/);
  assert.match(app, /side\.onerror = sideBroke;/);
  // A new comparison of the first file drops the work that hangs on the old one.
  assert.match(app, /if \(workerBusy\) stopWorker\(\);\s*cancelSide\("cross"\);\s*cancelSide\("trend"\);/);
});

test("the sample comes with an earlier export of the same columns", () => {
  const { now, then } = sample();
  assert.deepEqual(then.headers, now.headers);
  assert.equal(then.rows.length, 23);
  assert.equal(globalThis.DedupeSample.earlier.name, "sample-accounts-last-year.csv");
  now.headers.forEach((header, column) => assert.equal(compare.sameColumn(now.headers, column, then.headers), column));
  // Every record in it is in the newer file, cell for cell, but the two that were merged away since.
  const current = new Set(now.rows.map((row) => row.join("\u0001")));
  const gone = then.rows.filter((row) => !current.has(row.join("\u0001"))).map((row) => row[0]);
  assert.deepEqual(gone, ["A-0998", "A-0999"]);
});

test("the new files have no long dashes", () => {
  for (const name of ["compare.js", "sample.js", "test/compare.test.js"]) {
    assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
  }
});

test("with no record ID, an exact copy added to a group or removed from one is counted", () => {
  const a = { name: "Acme Tools", phone: "555-010-0101" };
  const other = { name: "Cedar Row", phone: "555-010-0155" };
  // Then two copies, now three.
  let result = pair([a, a, other], [a, a, a, other], {}, false);
  assert.deepEqual(statuses(result), ["changed"]);
  assert.deepEqual([result.groups[0].recordsThen, result.groups[0].recordsNow, result.groups[0].added, result.groups[0].gone], [2, 3, 1, 0]);
  assert.equal(result.direction, "growing");
  // Then three copies, now two.
  result = pair([a, a, a, other], [a, a, other], {}, false);
  assert.deepEqual(statuses(result), ["changed"]);
  assert.deepEqual([result.groups[0].recordsThen, result.groups[0].recordsNow, result.groups[0].added, result.groups[0].gone], [3, 2, 0, 1]);
  // Then three copies, now one: the group is resolved and two records are gone.
  result = pair([a, a, a, other], [a, other], {}, false);
  assert.deepEqual(result.groups.map((entry) => [entry.status, entry.recordsThen, entry.gone]), [["resolved", 3, 2]]);
  // The same copies on both sides are unchanged, with nothing added or gone.
  result = pair([a, a, other], [other, a, a], {}, false);
  assert.deepEqual(result.groups.map((entry) => [entry.status, entry.added, entry.gone]), [["same", 0, 0]]);
  // A copy that differs only in how it is written is the same identity.
  const written = { name: "ACME TOOLS", phone: "(555) 010-0101" };
  result = pair([a, a], [a, a, written], {}, false);
  assert.deepEqual([result.groups[0].status, result.groups[0].added, result.groups[0].gone], ["changed", 1, 0]);
  // With record IDs nothing changes: each record is its own identity.
  const withIds = [1, 2, 3].map((id) => Object.assign({ id: String(id) }, a));
  result = pair(withIds.slice(0, 2), withIds, {}, true);
  assert.deepEqual([result.groups[0].status, result.groups[0].added, result.groups[0].gone], ["changed", 1, 0]);
});

test("when the groups and the records in them move opposite ways, the verdict says both", () => {
  const a = { id: "1", name: "Acme Tools", phone: "555-010-0101" };
  const b = { id: "2", name: "Acme Tools Inc", phone: "555-010-0101" };
  const d = { id: "4", name: "Delta Yard", email: "d@delta.example" };
  const e = { id: "5", name: "Delta Yard Co", email: "d@delta.example" };
  const bridge = { id: "6", name: "Acme Tools", email: "d@delta.example" };
  // Two pairs joined into one group of five: fewer groups, more records in them.
  let result = pair([a, b, d, e], [a, b, d, e, bridge], {}, true);
  assert.deepEqual([result.then.groups, result.then.recordsInGroups, result.now.groups, result.now.recordsInGroups], [2, 4, 1, 5]);
  assert.equal(result.direction, "mixed");
  let said = compare.verdict(result);
  assert.equal(said, "Fewer duplicate groups, but more records in them: 2 groups holding 4 records in the earlier export, 1 group holding 5 records now.");
  assert.doesNotMatch(said, /growing|shrinking|steady/);
  // The other way round: one group of five split into two pairs.
  result = pair([a, b, d, e, bridge], [a, b, d, e], {}, true);
  assert.deepEqual([result.then.groups, result.then.recordsInGroups, result.now.groups, result.now.recordsInGroups], [1, 5, 2, 4]);
  assert.equal(result.direction, "mixed");
  said = compare.verdict(result);
  assert.equal(said, "More duplicate groups, but fewer records in them: 1 group holding 5 records in the earlier export, 2 groups holding 4 records now.");
  assert.doesNotMatch(said, /growing|shrinking|steady/);
  // Both moving the same way, or one of them level, keeps the single word.
  assert.equal(pair([a, b], [a, b, d, e], {}, true).direction, "growing");
  assert.equal(pair([a, b, d, e], [a, b, d], {}, true).direction, "shrinking");
  assert.equal(compare.verdict(pair([a, b, d, e], [a, b, d], {}, true)), "Duplicates are shrinking: 2 groups in the earlier export, 1 now.");
  assert.equal(compare.verdict(pair([a, b], [a, b], {}, true)), "Duplicates are holding steady: 1 group in the earlier export, 1 now.");
  // The sample reads as it did, and the page writes the sentence with this function.
  const { now, then, groups } = sample();
  const sampled = compare.trend({ records: then.records, ids: ids(then) }, { records: now.records, ids: ids(now), groups: slim(groups) }, {});
  assert.equal(compare.verdict(sampled, (value) => String(value)), "Duplicates are growing: 6 groups in the earlier export, 8 now.");
  assert.match(app, /byId\("trend-verdict"\)\.textContent = window\.DedupeCompare\.verdict\(result,/);
  // Counts are written by the function it is given.
  assert.match(compare.verdict({ direction: "growing", then: { groups: 1200 }, now: { groups: 1300 } }, (value) => value.toLocaleString("en-US")), /1,200 groups .* 1,300 now/);
});
