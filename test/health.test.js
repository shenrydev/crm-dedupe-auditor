const test = require("node:test");
const assert = require("node:assert/strict");
const { profile } = require("../health.js");

const headers = ["Name", "Email", "Phone", "Website", "City"];
const rows = [
  ["Acme", "a@acme.example", "555-010-0101", "acme.example", "Tampa"],
  ["Beta", "not-an-email", "000-000-0000", "n/a", ""],
  ["N/A", "", "12", "https://beta.example/x", "unknown"],
  ["Gamma", "G@Gamma.example", "", "just words", "Boise"],
];
const mapping = { name: 0, email: 1, phone: 2, website: 3 };

test("counts filled, empty, and placeholder cells so they add up to the row count", () => {
  for (const column of profile(headers, rows, mapping)) {
    assert.equal(column.filled + column.empty + column.placeholders, rows.length, column.header);
  }
  const city = profile(headers, rows, mapping)[4];
  assert.deepEqual([city.filled, city.empty, city.placeholders], [2, 1, 1]);
  assert.equal(city.fillRate, 50);
});

test("flags emails, phones, and websites that cannot be used", () => {
  const [name, email, phone, website] = profile(headers, rows, mapping);
  assert.equal(name.problems, 0);
  assert.equal(email.problems, 1);
  assert.equal(email.problemLabel, "not a valid email");
  assert.equal(phone.problems, 2);
  assert.equal(website.problems, 1);
  assert.equal(website.placeholders, 1);
});

test("columns that are not mapped get no problem check", () => {
  const columns = profile(headers, rows, { name: -1, email: -1, phone: -1, website: -1 });
  for (const column of columns) {
    assert.equal(column.problems, 0);
    assert.equal(column.kind, "");
  }
});

test("an empty file gives zero rates, not errors", () => {
  assert.equal(profile(headers, [], mapping)[0].fillRate, 0);
});

// ---- Fill rates inside and outside the duplicate groups ----

const { fillRates, fillTable, share } = require("../health.js");

test("fill rates count real values across the file, inside the groups and outside them", () => {
  const table = [
    ["Acme", "a@acme.example", "Tampa"],
    ["Acme", "", "N/A"],
    ["Beta", "b@beta.example", ""],
    ["  ", "unknown", "Boise"],
  ];
  const fill = fillRates(table, 3, [{ members: [0, 1] }]);
  assert.deepEqual(fill, {
    records: 4,
    inGroups: 2,
    columns: [
      { filled: 3, inFilled: 2 },
      { filled: 2, inFilled: 1 },
      { filled: 2, inFilled: 1 },
    ],
  });
  // "Filled" is the same count as in the data health table.
  profile(["Name", "Email", "City"], table, {}).forEach((column, index) => assert.equal(column.filled, fill.columns[index].filled));
  // No groups: everything is outside.
  assert.deepEqual(fillRates(table, 3, []).columns.map((column) => column.inFilled), [0, 0, 0]);
  assert.equal(fillRates(table, 3, null).inGroups, 0);
  // An empty file.
  assert.deepEqual(fillRates([], 2, []), { records: 0, inGroups: 0, columns: [{ filled: 0, inFilled: 0 }, { filled: 0, inFilled: 0 }] });
});

test("fill rates on the sample: 27 records, 16 in a duplicate group", () => {
  const match = require("../match.js");
  const { parse } = require("../csv.js");
  require("../sample.js");
  const parsed = parse(globalThis.DedupeSample.text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  const fill = fillRates(parsed.rows, parsed.headers.length, match.findDuplicates(records, {}).groups);
  assert.deepEqual([fill.records, fill.inGroups], [27, 16]);
  const website = fill.columns[parsed.headers.indexOf("Website")];
  assert.deepEqual(website, { filled: 21, inFilled: 14 });
  assert.deepEqual([share(21, 27), share(14, 16), share(7, 11)], [77.8, 87.5, 63.6]);
  const email = fillTable(parsed.headers, fill)[5];
  assert.deepEqual(email, ["Billing Email", 27, 19, 70.4, 16, 12, 75, 11, 7, 63.6]);
  // Inside and outside always add up to the whole file.
  fill.columns.forEach((column) => {
    assert.ok(column.inFilled <= column.filled && column.inFilled <= fill.inGroups);
    assert.ok(column.filled - column.inFilled <= fill.records - fill.inGroups);
  });
});

test("odd rows, odd groups and odd column counts are counted safely", () => {
  const table = [["a"], null, ["b", "c", "extra"], [null, undefined], [0, false]];
  // Short rows are blank where they stop, and cells past the header are not counted.
  const fill = fillRates(table, 2, [{ members: [0, 0, 2, -1, 99, 1.5, "2", null] }, null, {}, { members: "x" }]);
  assert.equal(fill.inGroups, 2);
  assert.deepEqual(fill.columns, [{ filled: 3, inFilled: 2 }, { filled: 2, inFilled: 1 }]);
  // A column count that is not a whole number from 1 up gives no columns.
  [0, -3, 1.5, NaN, "2", undefined, null].forEach((odd) => assert.deepEqual(fillRates(table, odd, []).columns, []));
  // A member named like a property is not a row.
  assert.equal(fillRates(table, 1, [{ members: ["__proto__", "constructor", "length"] }]).inGroups, 0);
  assert.equal({}.filled, undefined);
});

test("a share is left out when there is nothing to take it of", () => {
  assert.equal(share(0, 0), null);
  assert.equal(share(5, 0), null);
  assert.equal(share(1, 3), 33.3);
  assert.equal(share(2, 3), 66.7);
  assert.equal(share(3, 3), 100);
  const table = fillTable(["Name"], fillRates([["a"], ["b"]], 1, []));
  assert.deepEqual(table[1], ["Name", 2, 2, 100, 0, 0, "", 2, 2, 100]);
  const all = fillTable(["Name"], fillRates([["a"], [""]], 1, [{ members: [0, 1] }]));
  assert.deepEqual(all[1], ["Name", 2, 1, 50, 2, 1, 50, 0, 0, ""]);
});

test("the fill rates download has one row for each column and is safe to open in a spreadsheet", () => {
  const { serialize, parse } = require("../csv.js");
  const headers = ["=HYPERLINK(\"http://evil.example\")", "+1", "@cmd", "Plain, with a comma", null];
  const table = fillTable(headers, fillRates([["a", "b", "c", "d", "e"]], 5, [{ members: [0] }]));
  assert.equal(table.length, 6);
  assert.deepEqual(table[0], [
    "Column",
    "Records",
    "Filled",
    "Filled (%)",
    "Records in duplicate groups",
    "Filled in duplicate groups",
    "Filled in duplicate groups (%)",
    "Records outside duplicate groups",
    "Filled outside duplicate groups",
    "Filled outside duplicate groups (%)",
  ]);
  const back = parse(serialize(table));
  assert.equal(back.rows[0][0], "'=HYPERLINK(\"http://evil.example\")");
  assert.equal(back.rows[2][0], "'@cmd");
  assert.equal(back.rows[3][0], "Plain, with a comma");
  assert.equal(back.rows[4][0], "");
  // Counts are numbers, so no count or share is ever read as a formula.
  table.slice(1).forEach((row) => row.slice(1).forEach((cell) => assert.ok(typeof cell === "number" || cell === "")));
});

test("a file of 200,000 rows is counted quickly", () => {
  const rows = [];
  for (let i = 0; i < 200000; i++) rows.push(["A-" + i, i % 3 === 0 ? "" : "name " + i, i % 5 === 0 ? "N/A" : "x@site.example", "", "555-010-0100"]);
  const groups = [];
  for (let i = 0; i < 200000; i += 20) groups.push({ members: [i, i + 1] });
  const started = Date.now();
  const fill = fillRates(rows, 5, groups);
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual([fill.records, fill.inGroups], [200000, 20000]);
  assert.equal(fill.columns[0].filled, 200000);
  assert.equal(fill.columns[1].filled, 200000 - 66667);
  assert.equal(fill.columns[2].filled, 160000);
  assert.equal(fill.columns[3].filled, 0);
  assert.equal(fill.columns[0].inFilled, 20000);
  // In every pair the first row is a multiple of 20, so it has no email, and a third of the rows have no name.
  assert.deepEqual([fill.columns[1].inFilled, fill.columns[2].inFilled], [13333, 10000]);
});
