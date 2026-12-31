// The nickname list: first names that stand for the same name. It is built
// around the shared matching engine, which is not changed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const csv = require("../csv.js");
const match = require("../match.js");
const keys = require("../keys.js");
const ignore = require("../ignore.js");
const explain = require("../explain.js");
const compare = require("../compare.js");
const nicknames = require("../nicknames.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");

// A made-up contact list. None of these people or companies exist.
const CONTACTS = [
  "Contact ID,First Name,Last Name,Company,Email,Phone",
  "C-1,Bob,Marsh,Harbor & Pine Logistics,bob.marsh@harborpine.example,555-010-0131",
  "C-2,Robert,Marsh,Harbor and Pine Logistics Inc.,,555-010-0131",
  "C-3,Liz,Okafor,Brightwell Analytics,liz@brightwell.example,555-010-0132",
  "C-4,Elizabeth,Okafor,Brightwell Analytics,,",
  "C-5,Tom,Reyes,Copperline Roofing,tom@copperline.example,555-010-0133",
  "C-6,Tomas,Reyes,Copperline Roofing,,555-010-0134",
  "C-7,Dana,Whitlock,Quill & Ledger Accounting,dana@quillledger.example,555-010-0135",
  "C-8,William,Ashgrove,Summit Row Coffee,will@summitrow.example,555-010-0136",
  "C-9,Bill,Ashgrove,Summit Row Coffee Co.,,555-010-0137",
].join("\n");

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

const STARTER = nicknames.read(nicknames.STARTER.join("\n")).lines;
const rowsOf = (result) => result.groups.map((group) => group.members.map((member) => member + 2).join(","));
const find = (records, lines) => match.findDuplicates(nicknames.apply(records, lines).records, {});

// Runs worker.js the way a browser would, with nothing in reach but what it loads.
function startWorker() {
  const sent = [];
  const scope = { postMessage: (message) => sent.push(JSON.parse(JSON.stringify(message))) };
  scope.self = scope;
  scope.importScripts = (...names) => names.forEach((name) => vm.runInContext(read(name), context));
  const context = vm.createContext(scope);
  vm.runInContext(read("worker.js"), context);
  return { scope, sent };
}

test("the box is read one set of names on a line, however the names are split", () => {
  const found = nicknames.read("Bob, Robert\r\n  Liz ; Beth = Elizabeth \n\nTom\tThomas\n");
  assert.deepEqual(found, { lines: [["Bob", "Robert"], ["Liz", "Beth", "Elizabeth"], ["Tom", "Thomas"]], unusable: 0, over: 0 });
  // A name is taken once on a line, whatever its capitals or accents.
  assert.deepEqual(nicknames.read("José, JOSE, Joe").lines, [["José", "Joe"]]);
  assert.deepEqual(nicknames.read(null), { lines: [], unusable: 0, over: 0 });
  assert.deepEqual(nicknames.read(undefined).lines, []);
});

test("a line that cannot stand for two names is counted and left off", () => {
  const long = "x".repeat(nicknames.MAX_LENGTH + 1);
  const many = Array.from({ length: nicknames.MAX_NAMES + 1 }, (unused, index) => "name" + "abcdefghij"[index]).join(", ");
  const found = nicknames.read(["Bob", "Bob, bob", "Bob, N/A", "Bob, " + long, many, ", ,", "Dave, David"].join("\n"));
  assert.deepEqual(found, { lines: [["Dave", "David"]], unusable: 6, over: 0 });
  // Exactly the most names a line may hold is fine.
  const full = Array.from({ length: nicknames.MAX_NAMES }, (unused, index) => "name" + "abcdefghij"[index]).join(", ");
  assert.equal(nicknames.read(full).lines[0].length, nicknames.MAX_NAMES);
});

test("lines past the limit are counted and left off", () => {
  const text = Array.from({ length: nicknames.MAX_LINES + 3 }, (unused, index) => "aa" + index + ", bb" + index).join("\n");
  const found = nicknames.read(text);
  assert.equal(found.lines.length, nicknames.MAX_LINES);
  assert.equal(found.over, 3);
  assert.equal(nicknames.MAX_LINES, 500);
});

test("every name on a line stands for the longest one, whatever the order", () => {
  const one = nicknames.compile([["Bob", "Robert", "Rob"]]);
  assert.deepEqual([...one.stand.entries()].sort(), [["bob", "robert"], ["rob", "robert"], ["robert", "robert"]]);
  assert.deepEqual([one.names, one.joined], [3, 0]);
  const other = nicknames.compile([["Robert", "Rob", "Bob"]]);
  assert.deepEqual([...other.stand.entries()].sort(), [...one.stand.entries()].sort());
  // A tie on length goes to the first in the alphabet.
  assert.equal(nicknames.compile([["Jon", "Jan"]]).stand.get("jon"), "jan");
  assert.equal(nicknames.compile([["Jan", "Jon"]]).stand.get("jon"), "jan");
});

test("two lines that share a name are joined, and the page is told", () => {
  const found = nicknames.compile([["Al", "Albert"], ["Liz", "Elizabeth"], ["Al", "Alan"]]);
  assert.equal(found.joined, 1);
  assert.equal(found.stand.get("alan"), "albert");
  assert.equal(found.stand.get("al"), "albert");
  assert.equal(found.stand.get("liz"), "elizabeth");
  // The same line twice changes nothing but is still counted as joined.
  const twice = nicknames.compile([["Bob", "Robert"], ["Bob", "Robert"]]);
  assert.deepEqual([twice.names, twice.joined], [2, 1]);
});

test("the starter list is short, readable, and no name is on two lines", () => {
  const found = nicknames.read(nicknames.STARTER.join("\n"));
  assert.deepEqual([found.lines.length, found.unusable, found.over], [nicknames.STARTER.length, 0, 0]);
  assert.ok(nicknames.STARTER.length >= 30 && nicknames.STARTER.length <= 80);
  const compiled = nicknames.compile(found.lines);
  assert.equal(compiled.joined, 0);
  const names = found.lines.flat();
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length);
  assert.equal(compiled.names, names.length);
  for (const name of names) assert.match(name, /^[A-Z][a-z]+$/);
  assert.equal(compiled.stand.get("bob"), "robert");
  assert.equal(compiled.stand.get("liz"), "elizabeth");
  assert.equal(compiled.stand.get("bill"), "william");
});

test("with no list the records are passed on as they are", () => {
  const { records } = load(CONTACTS);
  for (const none of [undefined, null, [], "Bob, Robert", 7, {}, [[]], [["Bob"]], [[7, null]], [null, 7, "x"]]) {
    const applied = nicknames.apply(records, none);
    assert.equal(applied.records, records);
    assert.equal(applied.cells, 0);
  }
});

test("only the first name is swapped, in a copy, and the file's records are never changed", () => {
  const records = [
    { firstName: "  BOB ", lastName: "Bob", company: "Bob & Bob Ltd", name: "Bob Marsh", email: "bob@site.example" },
    { firstName: "Robert", lastName: "Marsh" },
    { firstName: "Dana", lastName: "Robert" },
    { lastName: "Bob" },
    { firstName: "", lastName: "Bob" },
    { firstName: null, lastName: "Bob" },
  ];
  const before = JSON.stringify(records);
  const applied = nicknames.apply(records, [["Bob", "Robert"]]);
  assert.equal(JSON.stringify(records), before);
  assert.equal(applied.cells, 1);
  assert.deepEqual(applied.records[0], { firstName: "robert", lastName: "Bob", company: "Bob & Bob Ltd", name: "Bob Marsh", email: "bob@site.example" });
  // A record that needs no swap is the very same object.
  for (const index of [1, 2, 3, 4, 5]) assert.equal(applied.records[index], records[index]);
  assert.deepEqual(nicknames.swaps(records, [["Bob", "Robert"]]), [{ index: 0, from: "bob", to: "robert" }]);
  assert.deepEqual(nicknames.swaps(records, null), []);
});

test("the made-up contact list: 1 group with nicknames off, 3 with the starter list on", () => {
  const { records } = load(CONTACTS);
  const off = match.findDuplicates(records, {});
  assert.deepEqual(rowsOf(off), ["2,3"]);
  assert.equal(off.groups[0].confidence, "review");
  const applied = nicknames.apply(records, STARTER);
  assert.equal(applied.cells, 4);
  const on = match.findDuplicates(applied.records, {});
  assert.deepEqual(rowsOf(on), ["2,3", "4,5", "9,10"]);
  assert.deepEqual([on.stats.groups, on.stats.strongGroups, on.stats.recordsInGroups], [3, 1, 6]);
  // Bob and Robert share a phone too, so two kinds of value agree.
  assert.equal(on.groups[0].confidence, "strong");
  assert.deepEqual(on.groups[0].reasons.map((reason) => reason.label + ": " + reason.value), [
    "Same phone: 5550100131",
    "Same person at the same company: robert marsh at harbor and pine logistics",
  ]);
  // A nickname match alone is a person match alone: it needs review.
  assert.equal(on.groups[1].confidence, "review");
  // Tom and Tomas are not on the starter list, so they stay apart.
  assert.ok(!rowsOf(on).includes("6,7"));
  assert.deepEqual(rowsOf(find(records, STARTER.concat([["Tom", "Tomas"]]))), ["2,3", "4,5", "6,7", "9,10"]);
});

test("nicknames need the same last name and the same company to match", () => {
  const records = [
    { firstName: "Bob", lastName: "Marsh", company: "Harbor & Pine" },
    { firstName: "Robert", lastName: "Marsh", company: "Brightwell" },
    { firstName: "Robert", lastName: "Mash", company: "Harbor & Pine" },
    { firstName: "Robert", lastName: "Marsh" },
  ];
  assert.equal(find(records, [["Bob", "Robert"]]).groups.length, 0);
  // A company name or a full name that holds a nickname is left alone.
  const companies = [{ name: "Bob's Diner" }, { name: "Robert's Diner" }, { name: "Bob Marsh" }, { name: "Robert Marsh" }];
  assert.equal(nicknames.apply(companies, [["Bob", "Robert"], ["Bobs", "Roberts"]]).cells, 0);
  assert.equal(find(companies, [["Bob", "Robert"]]).groups.length, 0);
});

test("the sample accounts give the same groups and the same keys with the nickname list in force", () => {
  require("../sample.js");
  const { records, rows } = load(globalThis.DedupeSample.text);
  const plain = match.findDuplicates(records, {});
  assert.deepEqual([plain.stats.groups, plain.stats.strongGroups, plain.stats.recordsInGroups], [8, 5, 16]);
  // An account list has no first name column, so nothing is swapped.
  const applied = nicknames.apply(records, STARTER);
  assert.equal(applied.cells, 0);
  assert.deepEqual(match.findDuplicates(applied.records, {}), plain);
  assert.deepEqual(keys.groupKeys(match.findDuplicates(applied.records, {}).groups, records, rows, 0), keys.groupKeys(plain.groups, records, rows, 0));
});

test("a group that is the same with nicknames on keeps its key, so a saved decision still fits", () => {
  const { records, rows } = load(CONTACTS);
  const off = match.findDuplicates(records, {});
  const on = find(records, STARTER);
  // Keys are made from the records as they are in the file, not the swapped copies.
  for (const idColumn of [-1, 0]) {
    const before = keys.groupKeys(off.groups, records, rows, idColumn);
    const after = keys.groupKeys(on.groups, records, rows, idColumn);
    assert.equal(after[0], before[0]);
    assert.equal(new Set(after).size, 3);
  }
});

test("the explanation says which first names were compared as another", () => {
  const { records } = load(CONTACTS);
  const on = find(records, STARTER);
  const why = on.groups.map((group) => explain.groupWhy(group, records, { nicknames: STARTER }));
  assert.deepEqual(why[0].ties.map((tie) => tie.text), [
    "Same phone 5550100131 on rows 2 and 3",
    "Same person at the same company robert marsh at harbor and pine logistics on rows 2 and 3",
  ]);
  assert.equal(why[0].partial, false);
  assert.deepEqual(why[0].swapped, [{ row: 2, from: "bob", to: "robert" }]);
  assert.deepEqual(why[1].swapped, [{ row: 4, from: "liz", to: "elizabeth" }]);
  assert.deepEqual(why[2].swapped, [{ row: 10, from: "bill", to: "william" }]);
  // Without the list the same group is explained as before, with nothing added.
  const off = match.findDuplicates(records, {});
  assert.deepEqual(Object.keys(explain.groupWhy(off.groups[0], records, {})), ["ties", "partial"]);
  assert.deepEqual(Object.keys(explain.groupWhy(off.groups[0], records, { nicknames: [] })), ["ties", "partial"]);
});

test("a second file and an earlier export are compared with the same nickname list", () => {
  const { records } = load(CONTACTS);
  const incoming = [
    { firstName: "Rob", lastName: "Marsh", company: "Harbor and Pine Logistics" },
    { firstName: "Beth", lastName: "Okafor", company: "Brightwell Analytics" },
    { firstName: "Tomasz", lastName: "Reyes", company: "Copperline Roofing" },
  ];
  assert.equal(compare.check(records, incoming, {}).stats.matched, 0);
  const checked = compare.check(records, incoming, { nicknames: STARTER });
  assert.deepEqual([checked.stats.matched, checked.stats.fresh, checked.stats.pairs], [2, 1, 4]);
  assert.deepEqual(checked.rows[0].matches.map((found) => found.index + 2), [2, 3]);
  assert.deepEqual(checked.rows[2].matches, []);
  // The earlier export: its groups are found with the list too.
  const now = { records, ids: null, groups: find(records, STARTER).groups.map((group) => ({ members: group.members, confidence: group.confidence })) };
  const then = { records: records.slice(0, 4), ids: null };
  const trend = compare.trend(then, now, { nicknames: STARTER });
  assert.deepEqual([trend.then.groups, trend.now.groups, trend.counts], [2, 3, { fresh: 1, resolved: 0, changed: 0, same: 2 }]);
  // Without it the earlier export has the one phone group only.
  assert.equal(compare.trend(then, now, {}).then.groups, 1);
});

test("the worker swaps nicknames the same way the page does, and a list that is not a list changes nothing", () => {
  const { records, rows, map } = load(CONTACTS);
  const options = { closeNames: false, emailDomains: false, ignore: [], nicknames: STARTER };
  const here = JSON.parse(JSON.stringify(find(records, STARTER)));
  const { scope, sent } = startWorker();
  scope.onmessage({ data: { ticket: 1, text: CONTACTS, maxRows: 200000 } });
  sent.length = 0;
  scope.onmessage({ data: { ticket: 2, held: true, map, options, idColumn: -1 } });
  scope.onmessage({ data: { ticket: 3, records, options, ids: null } });
  const made = keys.groupKeys(here.groups, records, rows, -1);
  assert.deepEqual(sent[0].result, here);
  assert.deepEqual(sent[0].keys, made);
  assert.deepEqual(sent[1].result, here);
  const plain = JSON.parse(JSON.stringify(match.findDuplicates(records, {})));
  [undefined, null, "Bob, Robert", { length: 1, 0: ["Bob", "Robert"] }, [null, 7, {}, "x"], [["__proto__", "constructor"]], [["Bob"]]].forEach((bad, index) => {
    sent.length = 0;
    scope.onmessage({ data: { ticket: 10 + index, records, options: { closeNames: false, emailDomains: false, nicknames: bad }, ids: null } });
    assert.deepEqual(sent[0].result, plain, "list " + index);
  });
  assert.equal({}.bob, undefined);
});

test("hostile names in a list are only ever compared as text", () => {
  const lines = nicknames.read('<img src=x onerror=alert(1)>, =cmd|x\n__proto__, constructor\nBob, Robert').lines;
  assert.equal(lines.length, 3);
  const compiled = nicknames.compile(lines);
  assert.equal(compiled.stand.get("proto"), "constructor");
  assert.equal(Object.prototype.constructor, Object);
  const records = [{ firstName: "__proto__", lastName: "A", company: "X Co" }, { firstName: "constructor", lastName: "A", company: "X Co" }];
  assert.equal(find(records, lines).groups.length, 1);
  // The matching engine takes no list of names: one handed to it does nothing.
  const { records: contacts } = load(CONTACTS);
  assert.deepEqual(match.findDuplicates(contacts, { nicknames: STARTER }), match.findDuplicates(contacts, {}));
  assert.doesNotMatch(read("match.js"), /nickname/i);
});

test("the page keeps nicknames off until ticked, outside the engine, and says the command line tool has none", () => {
  const html = read("index.html");
  const app = read("app.js");
  assert.match(html, /<input id="nicknames" type="checkbox" aria-describedby="nicknames-help" \/>/);
  assert.doesNotMatch(html, /id="nicknames"[^>]*checked/);
  assert.match(html, /<textarea id="nickname-list" rows="8" spellcheck="false" autocomplete="off" aria-describedby="nickname-help"><\/textarea>/);
  // None in force unless the box is ticked and a first name column is picked.
  assert.match(app, /function nicknameLines\(map\) \{\s*return byId\("nicknames"\)\.checked && map\.firstName >= 0 \? state\.nicknames\.lines : \[\];\s*\}/);
  // The swap happens before the engine is called, in the page and in the worker.
  assert.match(app, /var named = window\.DedupeNicknames\.apply\(records, options\.nicknames\);/);
  assert.match(app, /window\.DedupeMatch\.findDuplicates\(window\.DedupeIgnore\.apply\(named\.records, options\.ignore\)\.records,/);
  assert.match(read("worker.js"), /var named = self\.DedupeNicknames\.apply\(records, job\.options \? job\.options\.nicknames : null\)\.records;/);
  // The list is typed text, held in the page, and never stored.
  assert.equal(app.match(/byId\("nickname-list"\)\.value/g).length, 7);
  assert.match(app, /The companion command line tool has no nickname option, so its groups can differ from these\./);
  const readme = read("README.md");
  assert.match(readme, /The \[Dedupe CLI\]\([^)]+\) has no nickname option/);
  assert.match(readme, /It is off by default\./);
});

test("the nickname files have no long dashes", () => {
  for (const name of ["nicknames.js", "test/nicknames.test.js"]) assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
});

test("the README shows the made-up contact list, and that list gives the figures the README states", () => {
  const readme = read("README.md");
  // The list sits in a code block right after the sentence that introduces it.
  const shown = /here is a made-up one of 9 people, with Contact ID, First Name, Last Name, Company, Email and Phone columns:\n\n```\n([^`]+)\n```\n/.exec(readme);
  assert.ok(shown, "the README has the contact list in a code block");
  assert.equal(shown[1], CONTACTS);
  const { rows, records } = load(shown[1]);
  assert.equal(rows.length, 9);
  const off = match.findDuplicates(records, {});
  assert.deepEqual([off.stats.groups, off.stats.recordsInGroups], [1, 2]);
  assert.deepEqual(off.groups[0].reasons.map((reason) => reason.label), ["Same phone"]);
  assert.match(readme, /With nicknames off the page finds 1 group holding 2 records, by the shared phone number\./);
  const applied = nicknames.apply(records, STARTER);
  const on = match.findDuplicates(applied.records, {});
  assert.deepEqual([on.stats.groups, on.stats.recordsInGroups, on.stats.strongGroups, applied.cells], [3, 6, 1, 4]);
  assert.match(readme, /it finds 3 groups holding 6 records, 1 of them a strong match, and says "Nicknames on: 4 first names were compared as another name on the nickname list"/);
  assert.ok(!rowsOf(on).includes("6,7"));
  assert.equal(find(records, STARTER.concat(nicknames.read("Tom, Tomas").lines)).stats.groups, 4);
  assert.match(readme, /Add the line `Tom, Tomas` and there are 4 groups\./);
  // The full table of tools is the one list of them.
  assert.doesNotMatch(readme, /More tools in this series/);
  assert.equal(readme.match(/^## More free GTM tools$/gm).length, 1);
});
