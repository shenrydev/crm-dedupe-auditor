const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeGroup, expectedToDiffer, leftOut } = require("../merge.js");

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

// ---- Columns that are expected to differ ----

// 40 made-up records: an ID that is always different, a date that nearly
// always is, an owner shared by many, a note on a few, and a name.
function manyRows() {
  const rows = [];
  for (let i = 0; i < 40; i++) {
    rows.push(["A-" + (1000 + i), "2024-01-" + String((i % 39) + 1).padStart(2, "0"), "Owner " + (i % 4), i < 5 ? "Note " + i : "", "Company " + i]);
  }
  return rows;
}

test("a column that is different on nearly every record is expected to differ", () => {
  const rows = manyRows();
  // ID: 40 of 40 distinct. Date: 39 of 40. Owner: 4 of 40. Company: 40 of 40.
  assert.deepEqual(expectedToDiffer(rows, 5), [0, 1, 4]);
  // The columns matched on are never picked, however distinct they are.
  assert.deepEqual(expectedToDiffer(rows, 5, { skip: [4] }), [0, 1]);
});

test("the line is 95 in 100: one repeat in 20 passes, two do not", () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push(["v" + Math.max(i, 1), "w" + Math.max(i, 2)]);
  assert.deepEqual(expectedToDiffer(rows, 2), [0]);
});

test("capitals, extra spaces, blanks and placeholders do not make a value distinct", () => {
  const rows = [];
  for (let i = 0; i < 30; i++) rows.push([i % 2 ? "web  form" : " Web Form ", i < 25 ? "ID" + i : ["", "N/A", "unknown", " ", "-"][i - 25]]);
  // Column 1 has 25 real values, all different. Its blanks are not counted.
  assert.deepEqual(expectedToDiffer(rows, 2), [1]);
});

test("a small file, or a column with too few real values, is never judged", () => {
  assert.deepEqual(expectedToDiffer(manyRows().slice(0, 19), 5), []);
  // The note column has five real values, all different. That says too little.
  assert.equal(expectedToDiffer(manyRows(), 5).indexOf(3), -1);
  assert.deepEqual(expectedToDiffer([], 3), []);
  assert.deepEqual(expectedToDiffer(manyRows(), 0), []);
});

test("the date column is always left out, and what a person ticks wins", () => {
  assert.deepEqual(leftOut([0, 4], [2], new Map()), [0, 2, 4]);
  assert.deepEqual(leftOut([4, 0], [-1]), [0, 4]);
  assert.deepEqual(leftOut([0, 4], [0, 2, 2], null), [0, 2, 4]);
  // Put the date column back, and add the owner column.
  assert.deepEqual(leftOut([0, 4], [2], new Map([[2, false], [7, true]])), [0, 4, 7]);
  assert.deepEqual(leftOut([0], [], new Map([[0, false]])), []);
  assert.deepEqual(leftOut([], [], new Map([[3, true], [1, true]])), [1, 3]);
});

test("a column expected to differ is listed but is not a conflict", () => {
  const rows = [
    ["A-1", "Acme", "2020-01-01", "Tampa"],
    ["A-2", "Acme", "2022-05-05", "Denver"],
    ["A-3", "Acme", "2022-05-05", "Tampa"],
  ];
  const plain = mergeGroup(rows, [0, 1, 2], 0, none);
  assert.equal(plain.conflicts, 3);
  assert.equal(plain.expected, 0);

  const quiet = mergeGroup(rows, [0, 1, 2], 0, none, { ignore: [0, 2] });
  assert.equal(quiet.conflicts, 1);
  assert.equal(quiet.expected, 2);
  assert.deepEqual(quiet.fields.map((field) => field.conflict), [false, false, false, true]);
  assert.deepEqual(quiet.fields.map((field) => field.expected), [true, false, true, false]);
  // The other values are still there to show.
  assert.deepEqual(quiet.fields[0].others, [{ row: 1, value: "A-2" }, { row: 2, value: "A-3" }]);
  assert.deepEqual(quiet.fields[2].others, [{ row: 1, value: "2022-05-05" }]);
  assert.deepEqual(quiet.values, plain.values);
  // A Set works as well as a list.
  assert.equal(mergeGroup(rows, [0, 1, 2], 0, none, { ignore: new Set([0, 2, 3]) }).conflicts, 0);
});

test("an ignored column is still filled, and is not marked when its values agree", () => {
  const rows = [
    ["", "Acme", "2020-01-01"],
    ["A-2", "Acme", "2020-01-01"],
  ];
  const merged = mergeGroup(rows, [0, 1], 0, none, { ignore: [0, 2] });
  assert.deepEqual(merged.values, ["A-2", "Acme", "2020-01-01"]);
  assert.equal(merged.filled, 1);
  assert.equal(merged.expected, 0);
  assert.ok(merged.fields.every((field) => !field.expected && !field.conflict));
});

test("street addresses and postal codes written two ways are not a conflict", () => {
  const rows = [
    ["100 Main Street, Suite 200", "Tampa", "33602"],
    ["100 main st #200", "TAMPA", "33602-0001"],
  ];
  assert.equal(mergeGroup(rows, [0, 1], 0, none).conflicts, 2);
  assert.equal(mergeGroup(rows, [0, 1], 0, { address: 0, city: 1, postal: 2 }).conflicts, 0);
});

test("finding the columns in a 200,000 row file is quick", () => {
  const rows = [];
  for (let i = 0; i < 200000; i++) rows.push(["ID-" + i, "Company " + (i % 150000), "Owner " + (i % 12), "2021-03-" + (i % 28), "n" + i + "@site.example", "", "Tampa", "x" + (i % 9)]);
  const started = Date.now();
  assert.deepEqual(expectedToDiffer(rows, 8), [0, 4]);
  assert.ok(Date.now() - started < 3000, "took too long");
});
