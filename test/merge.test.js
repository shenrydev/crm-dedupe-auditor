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

// ---- Keep rules ----

const { mergeMap, activeRules, KEEP_RULES } = require("../merge.js");
const rule = (column, name) => ({ prefer: new Map([[column, name]]), dateColumn: 2 });

test("the keep rules are the six the command line tool takes", () => {
  assert.deepEqual(
    KEEP_RULES.map((entry) => entry.value),
    ["kept", "longest", "newest", "oldest", "most-common", "filled-first"],
  );
  KEEP_RULES.forEach((entry) => assert.ok(entry.label.length > 0));
});

test("with no rule, or the kept rule, a merge is what it was before", () => {
  const rows = [
    ["Acme", "555-010-0101", "2020-01-01"],
    ["Acme Corp", "555-010-0199", "2021-01-01"],
  ];
  const plain = mergeGroup(rows, [0, 1], 0, none);
  const kept = mergeGroup(rows, [0, 1], 0, none, rule(0, "kept"));
  assert.deepEqual(kept.values, plain.values);
  assert.equal(kept.conflicts, plain.conflicts);
  assert.equal(kept.settled, 0);
  assert.equal(plain.settled, 0);
  assert.equal(plain.fields[0].rule, "");
});

test("longest takes the longest value and the conflict is settled", () => {
  const rows = [
    ["Acme", "x", ""],
    ["Acme Corporation", "x", ""],
    ["Acme Co", "x", ""],
  ];
  const merged = mergeGroup(rows, [0, 1, 2], 0, none, rule(0, "longest"));
  assert.equal(merged.values[0], "Acme Corporation");
  const field = merged.fields[0];
  assert.deepEqual([field.source, field.from, field.rule, field.settled, field.conflict, field.replaced], ["rule", 1, "longest", true, false, "Acme"]);
  // The values passed over are still listed.
  assert.deepEqual(field.others, [{ row: 0, value: "Acme" }, { row: 2, value: "Acme Co" }]);
  assert.equal(merged.conflicts, 0);
  assert.equal(merged.settled, 1);
});

test("a tie between different values keeps the kept value and reports the conflict", () => {
  const rows = [
    ["Acme One", "x", "2020-01-01"],
    ["Acme Two", "x", "2020-01-01"],
  ];
  ["longest", "most-common", "newest", "oldest"].forEach((name) => {
    const merged = mergeGroup(rows, [0, 1], 1, none, rule(0, name));
    const field = merged.fields[0];
    assert.equal(merged.values[0], "Acme Two", name);
    assert.deepEqual([field.source, field.from, field.rule, field.settled, field.conflict], ["keeper", 1, name, false, true], name);
    assert.deepEqual(field.others, [{ row: 0, value: "Acme One" }], name);
    assert.equal(merged.conflicts, 1, name);
    assert.equal(merged.settled, 0, name);
  });
});

test("a tie between values that mean the same goes to the kept record", () => {
  const rows = [
    ["a", "(555) 010-0101", ""],
    ["a", "555.010.0101", ""],
    ["a", "+1 555 0100101", ""],
  ];
  const phone = { name: -1, website: -1, email: -1, phone: 1 };
  const tied = mergeGroup([["a", "555-010-0101"], ["a", "555.010.0101"]], [0, 1], 1, phone, { prefer: new Map([[1, "longest"]]) });
  assert.deepEqual([tied.values[1], tied.fields[1].settled, tied.fields[1].from, tied.fields[1].conflict], ["555.010.0101", true, 1, false]);
  // Rows 0 and 2 are as long as each other and are one phone number, so the kept one wins.
  const longer = mergeGroup(rows, [0, 1, 2], 2, phone, { prefer: new Map([[1, "longest"]]) });
  assert.deepEqual([longer.values[1], longer.fields[1].from, longer.fields[1].settled], ["+1 555 0100101", 2, true]);
  assert.deepEqual(longer.fields[1].others, []);
});

test("newest and oldest go by the date column", () => {
  const rows = [
    ["Old name", "x", "2019-03-03"],
    ["New name", "x", "2023-06-01"],
    ["", "x", "2024-01-01"],
    ["", "x", "soon"],
  ];
  const members = [0, 1, 2, 3];
  const newest = mergeGroup(rows, members, 0, none, rule(0, "newest"));
  // Row 2 is newer but has no value, so it is not a candidate. Row 3 has no
  // value either, so its unreadable date does not matter.
  assert.deepEqual([newest.values[0], newest.fields[0].from, newest.fields[0].replaced], ["New name", 1, "Old name"]);
  assert.deepEqual(newest.fields[0].unread, []);
  const oldest = mergeGroup(rows, members, 1, none, rule(0, "oldest"));
  assert.deepEqual([oldest.values[0], oldest.fields[0].from], ["Old name", 0]);
  // No date column, or no date that can be read: the rule settles nothing.
  const noColumn = mergeGroup(rows, members, 1, none, { prefer: new Map([[0, "newest"]]) });
  assert.deepEqual([noColumn.values[0], noColumn.fields[0].settled, noColumn.fields[0].conflict], ["New name", false, true]);
  const unread = mergeGroup([["A", "x", "soon"], ["B", "x", ""]], [0, 1], 0, none, rule(0, "newest"));
  assert.deepEqual([unread.values[0], unread.fields[0].settled, unread.conflicts], ["A", false, 1]);
  assert.deepEqual(unread.fields[0].unread, []);
});

test("newest and oldest settle nothing when only some of the dates can be read, and name the rows", () => {
  // Day first: 25/12/2023 cannot be read, while 05/06/2024 reads as May 6.
  // Picking among the dates that can be read would call row 1 the newest.
  const rows = [
    ["December value", "x", "25/12/2023"],
    ["June value", "x", "05/06/2024"],
    ["Third value", "x", "2021-01-01"],
  ];
  ["newest", "oldest"].forEach((name) => {
    const merged = mergeGroup(rows, [0, 1, 2], 2, none, rule(0, name));
    const field = merged.fields[0];
    assert.deepEqual([field.value, field.from, field.source, field.settled, field.conflict], ["Third value", 2, "keeper", false, true], name);
    assert.deepEqual(field.unread, [0], name);
    assert.equal(field.rule, name);
    assert.equal(merged.settled, 0);
    // Both other values are still listed as the conflict.
    assert.deepEqual(field.others, [{ row: 0, value: "December value" }, { row: 1, value: "June value" }]);
  });
  // A blank date is a date that cannot be read.
  const blank = mergeGroup([["A", "x", "2024-01-01"], ["B", "x", ""], ["C", "x", "n/a"]], [0, 1, 2], 0, none, rule(0, "oldest"));
  assert.deepEqual([blank.fields[0].settled, blank.fields[0].unread], [false, [1, 2]]);
  // When the values agree there is nothing to settle and no conflict to show.
  const agree = mergeGroup([["Same", "x", "25/12/2023"], ["same", "x", "2024-01-01"]], [0, 1], 0, none, rule(0, "newest"));
  assert.deepEqual([agree.fields[0].settled, agree.fields[0].conflict, agree.fields[0].unread], [false, false, [0]]);
  // Other rules and other fields are not touched.
  const longest = mergeGroup(rows, [0, 1, 2], 2, none, { prefer: new Map([[0, "longest"]]), dateColumn: 2 });
  assert.deepEqual([longest.values[0], longest.fields[0].unread, longest.fields[1].unread], ["December value", [], []]);
  // The page says so in the merge preview.
  const app = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "app.js"), "utf8");
  assert.match(app, /if \(field\.unread\.length > 0\) \{/);
  assert.match(app, /could not be read, so the " \+ \(field\.rule === "newest" \? "newest" : "oldest"\) \+ " record is not known\. The kept value stays\. Check this field by hand\."/);
});

test("most common takes the value most records agree on", () => {
  const rows = [
    ["Acme Ltd", "x", ""],
    ["Acme", "x", ""],
    ["ACME", "x", ""],
  ];
  const merged = mergeGroup(rows, [0, 1, 2], 0, none, rule(0, "most-common"));
  assert.deepEqual([merged.values[0], merged.fields[0].from, merged.fields[0].source, merged.conflicts], ["Acme", 1, "rule", 0]);
  // The kept record's own spelling wins among the values that agree.
  const own = mergeGroup(rows, [0, 1, 2], 2, none, rule(0, "most-common"));
  assert.deepEqual([own.values[0], own.fields[0].from, own.fields[0].source], ["ACME", 2, "keeper"]);
});

test("first filled takes the first real value in file order, wherever the kept record is", () => {
  const rows = [
    ["N/A", "x", ""],
    ["First", "x", ""],
    ["Second", "x", ""],
  ];
  const merged = mergeGroup(rows, [2, 0, 1], 2, none, rule(0, "filled-first"));
  assert.deepEqual([merged.values[0], merged.fields[0].from, merged.fields[0].replaced], ["First", 1, "Second"]);
  assert.equal(merged.filled, 0);
});

test("a rule that fills an empty kept cell counts as filled, and a column empty everywhere stays empty", () => {
  const rows = [
    ["", "", ""],
    ["Acme", "", ""],
  ];
  const merged = mergeGroup(rows, [0, 1], 0, none, { prefer: new Map([[0, "longest"], [1, "longest"]]) });
  assert.deepEqual([merged.fields[0].source, merged.fields[0].from, merged.fields[0].settled, merged.fields[0].replaced], ["filled", 1, true, ""]);
  assert.deepEqual([merged.fields[1].source, merged.fields[1].settled], ["empty", false]);
  assert.equal(merged.filled, 1);
  assert.equal(merged.settled, 1);
});

test("a rule wins over a column left out of conflicts", () => {
  const rows = [
    ["Acme", "x", "2020-01-01"],
    ["Acme", "x", "2022-01-01"],
  ];
  const merged = mergeGroup(rows, [0, 1], 0, none, { ignore: [2], prefer: new Map([[2, "newest"]]), dateColumn: 2 });
  assert.deepEqual([merged.values[2], merged.fields[2].settled, merged.fields[2].expected], ["2022-01-01", true, false]);
  assert.equal(merged.expected, 0);
});

test("the record ID column and unknown rule names never take a rule", () => {
  const choices = new Map([[0, "longest"], [1, "kept"], [2, "newest"], [3, "__proto__"], [4, "constructor"]]);
  assert.deepEqual(Array.from(activeRules(choices, 0)), [[2, "newest"]]);
  assert.deepEqual(Array.from(activeRules(choices, -1)), [[0, "longest"], [2, "newest"]]);
  assert.equal(activeRules(undefined, -1).size, 0);
});

// ---- Merge map ----

const group = (members, keeper, key, confidence) => ({ members, keeper, key, confidence: confidence || "strong" });

test("the merge map has one row per record to merge away, in the command line tool's columns", () => {
  const rows = [["A-1", "Acme"], ["A-2", "Acme"], ["A-3", "Acme"], ["A-4", "Bolt"], ["A-5", "Bolt"]];
  const map = mergeMap([group([0, 1, 2], 1, "g-1"), group([3, 4], 3, "g-2", "review")], rows, 0);
  assert.deepEqual(map.table, [
    ["Winner ID", "Loser ID", "Group key", "Match", "Winner row", "Loser row"],
    ["A-2", "A-1", "g-1", "Strong match", 3, 2],
    ["A-2", "A-3", "g-1", "Strong match", 3, 4],
    ["A-4", "A-5", "g-2", "Needs review", 5, 6],
  ]);
  assert.deepEqual([map.pairs, map.reviewPairs, map.emptyId, map.sharedId], [3, 1, 0, 0]);
});

test("a merge is left out when a record has no ID, and a group when an ID is not unique", () => {
  const rows = [["A-1"], [""], ["N/A"], ["A-4"], ["A-5"], ["A-5"], ["A-7"], ["A-8"], [" A-9 "]];
  const map = mergeMap([group([0, 1, 2], 0, "g-1"), group([3, 4], 3, "g-2"), group([6, 7, 8], 8, "g-3"), group([1, 6], 1, "g-4")], rows, 0);
  assert.deepEqual(map.table.slice(1), [
    ["A-9", "A-7", "g-3", "Strong match", 10, 8],
    ["A-9", "A-8", "g-3", "Strong match", 10, 9],
  ]);
  // g-1 loses both merges (blank and N/A), g-4 has a winner with no ID, g-2 holds an ID that is on two rows.
  assert.deepEqual([map.pairs, map.emptyId, map.sharedId], [2, 3, 1]);
});

test("an ID that looks like a formula is neutralized when the merge map is written", () => {
  const { serialize } = require("../csv.js");
  const rows = [["=cmd|' /C calc'!A0"], ["@SUM(1)"], ["+A1"], ["-5"]];
  const map = mergeMap([group([0, 1], 0, "g-1"), group([2, 3], 2, "g-2")], rows, 0);
  assert.equal(serialize(map.table.slice(1)), "'=cmd|' /C calc'!A0,'@SUM(1),g-1,Strong match,2,3\r\n'+A1,-5,g-2,Strong match,4,5");
});

test("no groups, no rows", () => {
  assert.deepEqual(mergeMap([], [["A-1"]], 0), {
    table: [["Winner ID", "Loser ID", "Group key", "Match", "Winner row", "Loser row"]],
    pairs: 0,
    reviewPairs: 0,
    emptyId: 0,
    sharedId: 0,
  });
});
