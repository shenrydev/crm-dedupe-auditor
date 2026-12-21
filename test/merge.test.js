const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeGroup } = require("../merge.js");

const none = { name: -1, website: -1, email: -1, phone: -1 };

test("the merged record starts as the record to keep", () => {
  const rows = [
    ["Acme", "acme.example", "555-010-0101"],
    ["Acme", "acme.example", "555-010-0101"],
  ];
  const merged = mergeGroup(rows, [0, 1], 1, none);
  assert.equal(merged.keeper, 1);
  assert.deepEqual(merged.values, rows[1]);
  assert.equal(merged.filled, 0);
  assert.equal(merged.conflicts, 0);
  assert.ok(merged.fields.every((field) => field.source === "keeper" && field.from === 1));
});

test("empty cells are filled from another record, and the row is noted", () => {
  const rows = [
    ["Acme", "", ""],
    ["Acme", "acme.example", ""],
    ["Acme", "", "555-010-0101"],
  ];
  const merged = mergeGroup(rows, [0, 1, 2], 0, none);
  assert.deepEqual(merged.values, ["Acme", "acme.example", "555-010-0101"]);
  assert.equal(merged.filled, 2);
  assert.deepEqual(
    merged.fields.map((field) => [field.source, field.from]),
    [["keeper", 0], ["filled", 1], ["filled", 2]],
  );
});

test("placeholders such as N/A count as empty and are filled", () => {
  const rows = [
    ["Acme", "N/A", "unknown"],
    ["Acme", "acme.example", "-"],
  ];
  const merged = mergeGroup(rows, [0, 1], 0, none);
  assert.deepEqual(merged.values, ["Acme", "acme.example", "unknown"]);
  assert.equal(merged.fields[1].source, "filled");
  assert.equal(merged.fields[2].source, "empty");
  assert.equal(merged.fields[2].from, -1);
  assert.equal(merged.filled, 1);
});

test("a fill comes from the first record in file order that has a value", () => {
  const rows = [["", "x"], ["first", "x"], ["second", "x"]];
  const merged = mergeGroup(rows, [0, 1, 2], 0, none);
  assert.equal(merged.values[0], "first");
  assert.equal(merged.fields[0].from, 1);
  // The value that lost is still reported.
  assert.equal(merged.fields[0].conflict, true);
  assert.deepEqual(merged.fields[0].others, [{ row: 2, value: "second" }]);
});

test("different real values are a conflict and the keeper's value wins", () => {
  const rows = [
    ["Acme", "Tampa"],
    ["Acme", "Denver"],
    ["Acme", "Boise"],
    ["Acme", "denver"],
  ];
  const merged = mergeGroup(rows, [0, 1, 2, 3], 0, none);
  assert.equal(merged.values[1], "Tampa");
  assert.equal(merged.conflicts, 1);
  assert.equal(merged.fields[0].conflict, false);
  // Each different value is listed once, with the first row that holds it.
  assert.deepEqual(merged.fields[1].others, [
    { row: 1, value: "Denver" },
    { row: 2, value: "Boise" },
  ]);
});

test("capitals and extra spaces are not a conflict", () => {
  const rows = [["Tampa  Bay"], [" tampa bay "]];
  assert.equal(mergeGroup(rows, [0, 1], 0, none).conflicts, 0);
});

test("matched columns are compared after cleaning", () => {
  const rows = [
    ["Harbor & Pine Logistics", "https://www.harborpine.example", "Billing@Harborpine.example", "(555) 010-0101"],
    ["Harbor and Pine Logistics, Inc.", "harborpine.example/contact", "billing@harborpine.example", "555.010.0101"],
  ];
  const mapping = { name: 0, website: 1, email: 2, phone: 3 };
  assert.equal(mergeGroup(rows, [0, 1], 0, mapping).conflicts, 0);
  // Without the mapping the cells are plain text. Only the email, which
  // differs in capitals alone, still agrees.
  assert.equal(mergeGroup(rows, [0, 1], 0, none).conflicts, 3);
});

test("a value that cannot be cleaned is compared as plain text", () => {
  const rows = [["call the office"], ["Call the office"], ["555-010-0101"]];
  const merged = mergeGroup(rows, [0, 1, 2], 0, { phone: 0 });
  assert.deepEqual(merged.fields[0].others, [{ row: 2, value: "555-010-0101" }]);
});

test("the original rows are not changed", () => {
  const rows = [["Acme", ""], ["Acme", "acme.example"]];
  const copy = JSON.parse(JSON.stringify(rows));
  mergeGroup(rows, [0, 1], 0, none);
  assert.deepEqual(rows, copy);
});

test("a large group stays fast", () => {
  const rows = [];
  for (let i = 0; i < 20000; i++) rows.push(["Acme", "id-" + i, i % 2 ? "" : "x"]);
  const members = rows.map((row, index) => index);
  const started = Date.now();
  const merged = mergeGroup(rows, members, 0, none);
  assert.equal(merged.fields[1].others.length, 19999);
  assert.ok(Date.now() - started < 2000);
});
