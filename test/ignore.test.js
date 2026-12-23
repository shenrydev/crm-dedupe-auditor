const test = require("node:test");
const assert = require("node:assert/strict");
const csv = require("../csv.js");
const match = require("../match.js");
const ignore = require("../ignore.js");

// Made-up records. Three companies share one switchboard number and one
// generic mailbox. Rows 2 and 3 are also the same company by name and website.
const FIXTURE = [
  "Name,Website,Phone,Email,Street,City,Postal Code",
  "Harbor & Pine Logistics,harborpine.example,(555) 010-0100,frontdesk@sharedoffice.example,410 Harbor Way,Tampa,33602",
  '"Harbor and Pine Logistics, Inc.",www.harborpine.example,555.010.0100,,,Tampa,',
  "Brightwell Analytics,brightwell.example,+1 555 010 0100,FrontDesk@SharedOffice.example,88 Canal Street,Austin,78701",
  "Old Mill Bakery,oldmillbakery.example,555-010-0112,frontdesk@sharedoffice.example,15 Tannery Row,Portland,97205",
  "Copperline Roofing,sharedoffice.example,555-010-0105,office@copperline.example,73 Quarry Drive,Boise,83702",
].join("\n");

function load(text) {
  const parsed = csv.parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  return parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
}

const rowsOf = (result) => result.groups.map((group) => group.members.map((member) => member + 2).join(","));

test("a shared phone number and a generic mailbox stop linking records", () => {
  const records = load(FIXTURE);
  assert.deepEqual(rowsOf(match.findDuplicates(records)), ["2,3,4,5"]);
  const list = ignore.read("555-010-0100\nfrontdesk@sharedoffice.example");
  assert.deepEqual(list, { values: ["555-010-0100", "frontdesk@sharedoffice.example"], unusable: 0, over: 0 });
  const applied = ignore.apply(records, list.values);
  // Three phone cells and three email cells, however they were typed.
  assert.equal(applied.cells, 6);
  const result = match.findDuplicates(applied.records);
  assert.deepEqual(rowsOf(result), ["2,3"]);
  assert.deepEqual(result.groups[0].reasons.map((reason) => reason.type).sort(), ["name", "website"]);
});

test("the records given are never changed, and untouched records are passed on as they are", () => {
  const records = load(FIXTURE);
  const before = JSON.stringify(records);
  const applied = ignore.apply(records, ["555-010-0100"]);
  assert.equal(JSON.stringify(records), before);
  assert.notEqual(applied.records[0], records[0]);
  assert.equal(applied.records[0].phone, "");
  assert.equal(applied.records[0].name, records[0].name);
  assert.equal(applied.records[3], records[3]);
  assert.equal(applied.records[4], records[4]);
  // No list: the same records come back, not a copy.
  for (const none of [[], undefined, null, "", "555-010-0100", 5, {}, [""], ["N/A"]]) {
    const same = ignore.apply(records, none);
    assert.equal(same.records, records);
    assert.equal(same.cells, 0);
  }
});

test("a full email address is only ever an email, and a domain is only a website or a name", () => {
  const records = load(FIXTURE);
  // The mailbox is ignored. The website on the same domain is left alone.
  const mailbox = ignore.apply(records, ["frontdesk@sharedoffice.example"]).records;
  assert.equal(mailbox[4].website, "sharedoffice.example");
  assert.equal(mailbox[0].email, "");
  // The domain is ignored as a website. Emails on it are left alone.
  const domain = ignore.apply(records, ["https://www.sharedoffice.example/contact"]);
  assert.equal(domain.cells, 1);
  assert.equal(domain.records[4].website, "");
  assert.equal(domain.records[0].email, records[0].email);
});

test("a name and a street address are cleaned the way the matching cleans them", () => {
  const records = [
    { name: "The Harbor & Pine Logistics Company", address: "410 Harbor Way, Suite 5", phone: "555-010-0101" },
    { name: "harbor and pine logistics inc", address: "410 harbor way #5", phone: "555-010-0102" },
    { name: "Old Mill Bakery", address: "15 Tannery Row", phone: "555-010-0103" },
  ];
  assert.equal(match.findDuplicates(records).groups.length, 1);
  const applied = ignore.apply(records, ["Harbor and Pine Logistics", "410 Harbor Way Ste 5"]);
  assert.equal(applied.cells, 4);
  assert.equal(match.findDuplicates(applied.records).groups.length, 0);
  assert.equal(applied.records[2], records[2]);
});

test("the box is read one value to a line, each once, with a limit", () => {
  const read = ignore.read("  555-010-0100  \r\n\r\nINFO@site.example\rinfo@site.example\n555-010-0100\nN/A\n-\n.\n" + "x".repeat(201));
  assert.deepEqual(read.values, ["555-010-0100", "INFO@site.example"]);
  // "N/A", "-" and "." clean down to nothing, and one line is too long.
  assert.equal(read.unusable, 4);
  assert.equal(read.over, 0);
  for (const empty of ["", "   \n \n", null, undefined]) assert.deepEqual(ignore.read(empty), { values: [], unusable: 0, over: 0 });
  const many = [];
  for (let i = 0; i < ignore.MAX_VALUES + 5; i++) many.push("mailbox" + i + "@site.example");
  const capped = ignore.read(many.join("\n"));
  assert.equal(capped.values.length, 200);
  assert.equal(capped.over, 5);
  // Past the limit nothing is looked for, even when the list is handed over whole.
  assert.equal(ignore.compile(many).used, 200);
  assert.equal(ignore.compile(many).sets.email.has("mailbox204@site.example"), false);
});

test("odd text on the list does no harm", () => {
  const records = load(FIXTURE);
  const odd = ["__proto__", "constructor", "<img src=x onerror=alert(1)>", "=HYPERLINK(\"http://evil.example\")", "toString"];
  const applied = ignore.apply(records, odd);
  assert.equal(applied.cells, 0);
  assert.equal({}.name, undefined);
  assert.deepEqual(rowsOf(match.findDuplicates(applied.records)), ["2,3,4,5"]);
});

test("the second list check leaves the ignored values out too", () => {
  const base = load(FIXTURE);
  const incoming = [{ name: "Vireo Health Partners", phone: "555 010 0100" }, { name: "Old Mill Bakery Co", phone: "" }];
  assert.equal(match.crossCheck(base, incoming).stats.matched, 2);
  const list = ["555-010-0100"];
  const checked = match.crossCheck(ignore.apply(base, list).records, ignore.apply(incoming, list).records);
  assert.equal(checked.stats.matched, 1);
  assert.equal(checked.rows[0].matched, false);
});

test("the ignore list adds little to a 200,000 record run", () => {
  const records = [];
  for (let i = 0; i < 200000; i++) records.push({ name: "Company " + i, email: i % 50 === 0 ? "info@site.example" : "team@site" + i + ".example", phone: "555-010-" + String(i % 10000).padStart(4, "0") });
  const started = Date.now();
  const applied = ignore.apply(records, ["info@site.example", "555-010-0007"]);
  const took = Date.now() - started;
  assert.equal(applied.cells, 4000 + 20);
  assert.ok(took < 5000, "took " + took + " ms");
});

// ---- Fixes from the code review ----

test("a phone number written with dots is ignored as a phone number", () => {
  const ignore = require("../ignore.js");
  const match = require("../match.js");
  ["555.010.0100", "1.800.555.0100", "(555) 010-0100 x12"].forEach((typed) => {
    const sets = ignore.compile([typed]).sets;
    assert.equal(sets.phone.size, 1, typed);
    assert.equal(sets.website.size, 0, typed);
    assert.equal(sets.name.size, 0, typed);
  });
  const records = [{ name: "Acme", phone: "(555) 010-0100" }, { name: "Bolt", phone: "555-010-0100" }];
  const applied = ignore.apply(records, ["555.010.0100"]);
  assert.equal(applied.cells, 2);
  assert.equal(match.findDuplicates(applied.records, ignore.forMatching({}, ["555.010.0100"])).groups.length, 0);
  // A real site is still a site.
  assert.equal(ignore.compile(["acme.example"]).sets.website.size, 1);
});

test("a listed website also stops the company email domain from linking records", () => {
  const ignore = require("../ignore.js");
  const match = require("../match.js");
  const records = [
    { name: "Ann", email: "ann@acme.example", website: "acme.example" },
    { name: "Bob", email: "bob@acme.example" },
  ];
  const options = { emailDomains: true, ignore: ["acme.example"] };
  assert.equal(match.findDuplicates(records, { emailDomains: true }).groups.length, 1);
  const found = match.findDuplicates(ignore.apply(records, options.ignore).records, ignore.forMatching(options, options.ignore));
  assert.equal(found.groups.length, 0);
  // The options given are not changed, and with no list they pass through as they are.
  assert.deepEqual(options.ignore, ["acme.example"]);
  assert.equal(typeof ignore.forMatching(options, []).ignore, "undefined");
  // The same email address on two records still links them.
  const same = [{ name: "A", email: "x@acme.example" }, { name: "B", email: "x@acme.example" }];
  assert.equal(match.findDuplicates(ignore.apply(same, ["acme.example"]).records, ignore.forMatching({}, ["acme.example"])).groups.length, 1);
  const cross = match.crossCheck([records[0]], [records[1]], ignore.forMatching({ emailDomains: true }, ["acme.example"]));
  assert.equal(cross.stats.matched, 0);
});
