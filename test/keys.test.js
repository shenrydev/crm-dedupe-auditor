const test = require("node:test");
const assert = require("node:assert/strict");
const csv = require("../csv.js");
const match = require("../match.js");
const keys = require("../keys.js");

// Made-up records. Row 8 has spaces round its ID and row 9 has no ID at all.
const FIXTURE = [
  "Record ID,Account Name,Website,Phone,Email,Street,City,Postal Code",
  "R-1,Harbor & Pine Logistics,https://www.harborpine.example,(555) 010-0101,billing@harborpine.example,410 Harbor Way,Tampa,33602",
  'R-2,"Harbor and Pine Logistics, Inc.",harborpine.example/contact,555.010.0101,,410 Harbor Way,Tampa,33602',
  "R-3,Brightwell Analytics,www.brightwell.example,555-010-0104,finance@brightwell.example,88 Canal Street,Austin,78701",
  "R-4,BRIGHTWELL ANALYTICS CORP,http://brightwell.example/about,,Finance@Brightwell.example,,Austin,",
  'R-5,Juniper Gate Staffing,junipergate.example,555-010-0126,hello@junipergate.example,"220 Foundry Lane, Suite 5",Boise,83702',
  "R-6,Orchard Quay Software,orchardquay.example,555-010-0127,team@orchardquay.example,220 Foundry Ln #5,Boise,83702",
  " R-7 ,Café Société,cafesociete.example,555-010-0128,bonjour@cafesociete.example,9 Mill Drive,Madison,53703",
  ",Cafe Societe Ltd,,+1 555 010 0128,,9 Mill Dr,Madison,53703",
  "R-9,Old Mill Bakery,oldmillbakery.example,555-010-0112,hi@oldmillbakery.example,15 Tannery Row,Portland,97205",
].join("\n");

// The page's own path from a file to its groups, with a key on each.
function audit(text, idHeader) {
  const parsed = csv.parse(text);
  const mapping = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(mapping).forEach((type) => {
      if (mapping[type] >= 0) record[type] = row[mapping[type]];
    });
    return record;
  });
  const groups = match.findDuplicates(records).groups;
  const made = keys.groupKeys(groups, records, parsed.rows, idHeader ? parsed.headers.indexOf(idHeader) : -1);
  groups.forEach((group, index) => {
    group.key = made[index];
  });
  return { parsed, groups };
}

const rowsOf = (group) => group.members.map((member) => member + 2).join(",");

test("the hash and the group key give fixed, known values", () => {
  assert.equal(keys.hash(""), "811c9fc501000193");
  assert.equal(keys.hash("abc"), "1a4660f0c4fda4ee");
  assert.equal(keys.groupKey(["id:A-1", "id:A-2"]), "g-fb793aedc6fc9179");
});

test("groupKey ignores the order of the members and changes when a member is added", () => {
  const key = keys.groupKey(["id:A-1", "id:A-2"]);
  assert.match(key, /^g-[0-9a-f]{16}$/);
  assert.equal(keys.groupKey(["id:A-2", "id:A-1"]), key);
  assert.notEqual(keys.groupKey(["id:A-1", "id:A-2", "id:A-3"]), key);
  assert.notEqual(keys.groupKey(["id:A-1", "id:A-3"]), key);
  assert.notEqual(keys.groupKey(["id:A-1\nid:A-2"]), key);
  // Many different groups get different keys.
  const seen = new Set();
  for (let i = 0; i < 20000; i++) seen.add(keys.groupKey([`id:A-${i}`, `id:A-${i + 1}`]));
  assert.equal(seen.size, 20000);
});

test("a record is known by its ID, or by its cleaned values when it has none", () => {
  const record = { name: "Acme Inc.", phone: "(555) 010-0101" };
  assert.equal(keys.identity(record, " A-1 "), "id:A-1");
  assert.equal(keys.identity(record, undefined), "values:||5550100101|acme||");
  assert.equal(keys.identity(record, "  "), keys.identity(record, undefined));
  assert.equal(keys.identity({ name: "ACME", phone: "555.010.0101" }, null), keys.identity(record, ""));
});

// The expected keys below were produced by the command line tool
// (crm-dedupe-cli 0.2.0, "audit --out") on the same fixture, with and without
// "--id". They are written out here so this test needs nothing outside this
// repo. If one changes, saved decisions stop carrying over between the two tools.
test("group keys are the same as the command line tool makes for the same records", () => {
  const withId = audit(FIXTURE, "Record ID").groups;
  assert.deepEqual(
    withId.map((group) => [rowsOf(group), group.key]),
    [
      ["2,3", "g-618bde48576d2867"],
      ["4,5", "g-0e5c152edc06090e"],
      ["8,9", "g-4547146aaf67eec7"],
      ["6,7", "g-95aee07b24bcce22"],
    ],
  );
  const noId = audit(FIXTURE).groups;
  assert.deepEqual(
    noId.map((group) => [rowsOf(group), group.key]),
    [
      ["2,3", "g-2636f0b976f6e798"],
      ["4,5", "g-fcec977c1545c7e2"],
      ["8,9", "g-0edec3a78662ab41"],
      ["6,7", "g-8c3f8007796442e9"],
    ],
  );
});

test("group keys do not depend on where the rows sit in the file", () => {
  const lines = FIXTURE.split("\n");
  const shuffled = [lines[0]].concat(lines.slice(1).reverse()).join("\n");
  ["Record ID", ""].forEach((id) => {
    assert.deepEqual(audit(shuffled, id).groups.map((group) => group.key).sort(), audit(FIXTURE, id).groups.map((group) => group.key).sort());
  });
});

test("with an ID column a key survives an edit to the record, and without one it does not", () => {
  const edited = FIXTURE.replace("(555) 010-0101", "555-010-0188");
  assert.equal(audit(edited, "Record ID").groups[0].key, "g-618bde48576d2867");
  assert.notEqual(audit(edited).groups[0].key, "g-2636f0b976f6e798");
  // The same value typed another way is the same record either way.
  assert.equal(audit(FIXTURE.replace("(555) 010-0101", "+1 555 010 0101")).groups[0].key, "g-2636f0b976f6e798");
});

test("decisions are read from a file this page saved", () => {
  const saved = csv.parse(
    [
      "\ufeffGroup,Group key,Decision,Match,Why,Row to keep,Rows in group",
      "1,g-618bde48576d2867,Merge,Strong match,Same phone: 5550100101,2,2; 3",
      "2,g-0e5c152edc06090e,Not a duplicate,Strong match,Same email: finance@brightwell.example,,4; 5",
      "3,g-4547146aaf67eec7,Undecided,Strong match,Same phone: 5550100128,8,8; 9",
    ].join("\r\n"),
  );
  const read = keys.readDecisions(saved.headers, saved.rows);
  assert.equal(read.ok, true);
  assert.deepEqual([...read.decisions], [["g-618bde48576d2867", "merge"], ["g-0e5c152edc06090e", "not"]]);
  assert.equal(read.notUnderstood, 0);
});

test("decisions are read from a groups file, where a key is on one row per record", () => {
  // The shape the command line tool saves, and this page's own groups file.
  const saved = csv.parse(
    [
      "Group,Match,Why,Suggested action,Row in file,Group key,Decision,Record ID,Decision (2)",
      "1,Strong match,Same phone,Keep,2,g-618bde48576d2867,,R-1,ignored",
      "1,Strong match,Same phone,Merge into row 2,3,g-618bde48576d2867,not a duplicate,R-2,ignored",
      "2,Strong match,Same email,Keep,4,g-0e5c152edc06090e,Merge,R-3,",
      "2,Strong match,Same email,Merge into row 4,5,g-0e5c152edc06090e,'NOT A DUPE.,R-4,",
      "3,Needs review,Same address,Keep,6,g-95aee07b24bcce22,merge,R-5,",
      "3,Needs review,Same address,Merge into row 6,7,g-95aee07b24bcce22,maybe later,R-6,",
      "4,Needs review,Same name,Keep,8,,Merge,R-7,",
    ].join("\n"),
  );
  const read = keys.readDecisions(saved.headers, saved.rows);
  assert.deepEqual([...read.decisions].sort(), [
    ["g-0e5c152edc06090e", "not"],
    ["g-618bde48576d2867", "not"],
    ["g-95aee07b24bcce22", "merge"],
  ]);
  // "maybe later", and a decision with no key beside it.
  assert.equal(read.notUnderstood, 2);
});

test("a file without the two columns is refused, and the columns are found in any letter case", () => {
  const refused = keys.readDecisions(["Group", "Decision"], [["1", "Merge"]]);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /"Group key" column and "Decision" column/);
  assert.equal(keys.readDecisions(["Group key"], []).ok, false);
  const read = keys.readDecisions([" GROUP KEY ", "decision"], [["g-1", "Merge"]]);
  assert.deepEqual([...read.decisions], [["g-1", "merge"]]);
});

test("saved decisions go back on the groups with the same key, and the rest are counted", () => {
  const { groups } = audit(FIXTURE, "Record ID");
  const decisions = new Map([
    ["g-618bde48576d2867", "not"],
    ["g-95aee07b24bcce22", "merge"],
    ["g-0000000000000000", "merge"],
    ["g-ffffffffffffffff", "not"],
  ]);
  const result = keys.matchDecisions(groups, decisions);
  assert.deepEqual(
    result.restored.map((entry) => [rowsOf(entry.group), entry.decision]),
    [["2,3", "not"], ["6,7", "merge"]],
  );
  assert.equal(result.unmatched, 2);
  assert.deepEqual(keys.matchDecisions(groups, new Map()), { restored: [], unmatched: 0 });
  // A group that gains a member has a new key, so its old decision is not put back.
  const grown = audit(FIXTURE + "\nR-10,Harbor Pine,harborpine.example,,,,,", "Record ID").groups;
  assert.equal(keys.matchDecisions(grown, decisions).restored.length, 1);
  assert.equal(keys.matchDecisions(grown, decisions).unmatched, 3);
});

test("a hostile decisions file cannot reach built-in properties or run anything", () => {
  const rows = [
    ["__proto__", "Merge"],
    ["constructor", "Not a duplicate"],
    ["toString", "merge"],
    ["g-618bde48576d2867", "__proto__"],
    ["g-618bde48576d2867", "constructor"],
    ["g-0e5c152edc06090e", "=HYPERLINK(\"http://evil.example\")"],
    ["<img src=x onerror=alert(1)>", "Merge"],
    ["g-4547146aaf67eec7", "valueOf"],
    [null, undefined],
  ];
  const read = keys.readDecisions(["Group key", "Decision"], rows);
  assert.equal(read.ok, true);
  assert.equal(read.decisions instanceof Map, true);
  assert.deepEqual([...read.decisions.keys()], ["__proto__", "constructor", "toString", "<img src=x onerror=alert(1)>"]);
  assert.equal(read.notUnderstood, 4);
  assert.equal({}.polluted, undefined);
  // None of them is the key of a real group, so nothing is restored.
  const result = keys.matchDecisions(audit(FIXTURE, "Record ID").groups, read.decisions);
  assert.deepEqual(result.restored, []);
  assert.equal(result.unmatched, 4);
  // Only "merge" and "not" ever come out, whatever was typed.
  read.decisions.forEach((decision) => assert.match(decision, /^(merge|not)$/));
});

test("a decisions file with 200,000 rows is read and matched quickly", () => {
  const rows = [];
  for (let i = 0; i < 200000; i++) rows.push(["g-" + String(i).padStart(16, "0"), i % 3 === 0 ? "Not a duplicate" : i % 3 === 1 ? "Merge" : "x".repeat(50)]);
  const groups = [];
  for (let i = 0; i < 50000; i++) groups.push({ key: "g-" + String(i * 2).padStart(16, "0") });
  const started = Date.now();
  const read = keys.readDecisions(["Group key", "Decision"], rows);
  const result = keys.matchDecisions(groups, read.decisions);
  assert.ok(Date.now() - started < 3000, "took too long");
  assert.equal(read.notUnderstood, 66666);
  assert.equal(result.restored.length + result.unmatched, read.decisions.size);
});

test("a decisions file saved with a record ID column restores nothing until the same column is picked, and the page says how to fix it", () => {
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
  const groups = match.findDuplicates(records, {}).groups;
  const withId = keys.groupKeys(groups, records, parsed.rows, 0);
  const without = keys.groupKeys(groups, records, parsed.rows, -1);
  assert.ok(groups.length > 0);
  // Saved with the Account ID column picked, every group marked "Merge".
  const saved = new Map(withId.map((key) => [key, "merge"]));
  // After a reload the picker is back on "Not used": nothing fits.
  const after = keys.matchDecisions(groups.map((group, index) => ({ key: without[index] })), saved);
  assert.deepEqual([after.restored.length, after.unmatched], [0, groups.length]);
  const hint = keys.unmatchedHint(after.unmatched, false);
  assert.equal(hint, " If the file was saved with a Record ID column picked, pick the same Record ID column in step 2 and load the file again.");
  // With the column picked again they all fit and there is nothing to say.
  const again = keys.matchDecisions(groups.map((group, index) => ({ key: withId[index] })), saved);
  assert.deepEqual([again.restored.length, again.unmatched], [groups.length, 0]);
  assert.equal(keys.unmatchedHint(again.unmatched, true), "");
  // A column is picked now and keys still do not fit: the file may have been saved with another, or none.
  assert.match(keys.unmatchedHint(3, true), /^ Keys are made from the Record ID column\. If the file was saved with another Record ID column, or with none, choose the same in step 2 and load the file again\.$/);
  // Odd counts say nothing and throw nothing.
  [0, -1, NaN, undefined, null, "x"].forEach((odd) => assert.equal(keys.unmatchedHint(odd, false), ""));
  // The page adds it to the status line under "Load decisions".
  const app = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "app.js"), "utf8");
  assert.match(app, /" in the file matched no group here\." \+\s*window\.DedupeKeys\.unmatchedHint\(found\.unmatched, Number\(byId\("col-id"\)\.value\) >= 0\) \+/);
});
