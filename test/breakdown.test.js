const test = require("node:test");
const assert = require("node:assert/strict");
const { countByColumn } = require("../breakdown.js");

test("each value gets its record count, duplicate count, and share", () => {
  const rows = [["a", "Dana"], ["b", "Dana"], ["c", "Dana"], ["d", "Marcus"], ["e", "Marcus"]];
  const result = countByColumn(rows, 1, [true, true, false, false, false]);
  assert.equal(result.values, 2);
  assert.deepEqual(result.rows, [
    { value: "Dana", blank: false, records: 3, duplicates: 2, share: (2 / 3) * 100 },
    { value: "Marcus", blank: false, records: 2, duplicates: 0, share: 0 },
  ]);
  assert.deepEqual(result.omitted, { values: 0, records: 0, duplicates: 0 });
});

test("values are sorted by duplicate count, then record count, then name", () => {
  const rows = [["Web"], ["Web"], ["Event"], ["Event"], ["Event"], ["Referral"], ["Referral"], ["Ads"], ["Ads"]];
  const inGroup = [true, true, true, true, false, false, false, false, false];
  const result = countByColumn(rows, 0, inGroup);
  assert.deepEqual(
    result.rows.map((row) => row.value),
    ["Event", "Web", "Ads", "Referral"],
  );
});

test("capitals and outer spaces do not split a value", () => {
  const result = countByColumn([["Web Form"], [" web form "], ["WEB FORM"]], 0, [true, false, true]);
  assert.equal(result.values, 1);
  assert.equal(result.rows[0].value, "Web Form");
  assert.equal(result.rows[0].records, 3);
  assert.equal(result.rows[0].duplicates, 2);
});

test("blank cells and placeholders are counted together", () => {
  const result = countByColumn([[""], ["N/A"], [" "], ["unknown"], ["Dana"], [null]], 0, [true, false, false, false, false, false]);
  assert.equal(result.values, 2);
  assert.deepEqual(result.rows[0], { value: "", blank: true, records: 5, duplicates: 1, share: 20 });
});

test("the limit caps the table and the rest is added up", () => {
  const rows = [];
  const inGroup = [];
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j <= i; j++) {
      rows.push(["owner " + i]);
      inGroup.push(j < i);
    }
  }
  const result = countByColumn(rows, 0, inGroup, { limit: 3 });
  assert.equal(result.values, 10);
  assert.deepEqual(
    result.rows.map((row) => [row.value, row.records, row.duplicates]),
    [["owner 9", 10, 9], ["owner 8", 9, 8], ["owner 7", 8, 7]],
  );
  assert.deepEqual(result.omitted, { values: 7, records: 28, duplicates: 21 });
});

test("the default limit is 50 values", () => {
  const rows = [];
  for (let i = 0; i < 5000; i++) rows.push(["value " + i]);
  const result = countByColumn(rows, 0, []);
  assert.equal(result.rows.length, 50);
  assert.equal(result.omitted.values, 4950);
  assert.equal(result.omitted.records, 4950);
});

test("an empty file gives an empty table", () => {
  assert.deepEqual(countByColumn([], 0, []), { rows: [], values: 0, omitted: { values: 0, records: 0, duplicates: 0 } });
});

test("the built-in sample has an owner column to try this on", () => {
  require("../sample.js");
  const { parse } = require("../csv.js");
  const { findDuplicates, guessColumns, guessAddressColumns } = require("../match.js");
  const parsed = parse(globalThis.DedupeSample.text);
  const column = parsed.headers.indexOf("Account Owner");
  assert.notEqual(column, -1);
  const map = Object.assign(guessColumns(parsed.headers), guessAddressColumns(parsed.headers));
  const found = findDuplicates(
    parsed.rows.map((row) => ({ name: row[map.name], website: row[map.website], email: row[map.email], phone: row[map.phone], address: row[map.address], city: row[map.city], postal: row[map.postal] })),
  );
  const inGroup = parsed.rows.map(() => false);
  found.groups.forEach((group) => group.members.forEach((member) => (inGroup[member] = true)));
  const result = countByColumn(parsed.rows, column, inGroup);
  assert.equal(found.stats.records, 27);
  assert.equal(found.stats.groups, 8);
  assert.equal(found.stats.strongGroups, 5);
  // Two different companies in one building: joined by the address alone.
  const last = found.groups[found.groups.length - 1];
  assert.deepEqual(last.reasons.map((reason) => reason.type), ["address"]);
  assert.equal(last.confidence, "review");
  assert.deepEqual(
    result.rows.map((row) => [row.blank ? "(blank)" : row.value, row.records, row.duplicates]),
    [
      ["Dana Whitlock", 7, 6],
      ["Marcus Oyelaran", 7, 4],
      ["Priya Venkat", 6, 3],
      ["(blank)", 4, 2],
      ["Tomas Ashgrove", 3, 1],
    ],
  );
});
