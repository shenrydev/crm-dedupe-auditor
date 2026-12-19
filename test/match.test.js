const test = require("node:test");
const assert = require("node:assert/strict");
const {
  findDuplicates,
  guessColumns,
  normalizeName,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
} = require("../match.js");

test("company names lose case, punctuation, legal endings and a leading 'the'", () => {
  for (const variant of ["Acme Inc.", "ACME, Incorporated", "The Acme Company", "acme co", "Acme Corp LLC"]) {
    assert.equal(normalizeName(variant), "acme", variant);
  }
  assert.equal(normalizeName("Harbor & Pine Logistics"), "harbor and pine logistics");
  assert.equal(normalizeName("Café Société"), "cafe societe");
  assert.equal(normalizeName("O'Neil's"), "oneils");
});

test("a name that is only a legal word or 'the' is kept, not erased", () => {
  assert.equal(normalizeName("The Company"), "company");
  assert.equal(normalizeName("Co"), "co");
});

test("placeholder values are never a signal", () => {
  for (const junk of ["", "  ", "N/A", "unknown", "TEST", "-", null, undefined]) {
    assert.equal(normalizeName(junk), "", String(junk));
    assert.equal(normalizeDomain(junk), "", String(junk));
  }
});

test("websites reduce to a bare domain", () => {
  for (const variant of [
    "acme.com",
    "www.acme.com",
    "https://www.Acme.com/",
    "http://acme.com/about?ref=1#top",
    "acme.com:8080/x",
    "https://user@acme.com",
  ]) {
    assert.equal(normalizeDomain(variant), "acme.com", variant);
  }
  assert.equal(normalizeDomain("shop.acme.co.uk"), "shop.acme.co.uk");
  assert.equal(normalizeDomain("not a website"), "");
  assert.equal(normalizeDomain("localhost"), "");
});

test("emails are lowercased and must look like emails", () => {
  assert.equal(normalizeEmail(" Jo@Acme.COM "), "jo@acme.com");
  assert.equal(normalizeEmail("jo at acme"), "");
  assert.equal(normalizeEmail("jo@acme"), "");
});

test("phone numbers reduce to digits", () => {
  for (const variant of ["+1 (555) 010-0199", "555.010.0199", "1-555-010-0199", "555 010 0199 ext. 22"]) {
    assert.equal(normalizePhone(variant), "5550100199", variant);
  }
  assert.equal(normalizePhone("12345"), "");
  assert.equal(normalizePhone("000-000-0000"), "");
  assert.equal(normalizePhone(""), "");
});

test("records sharing two kinds of signal form a strong group", () => {
  const result = findDuplicates([
    { name: "Acme Inc.", website: "https://www.acme.com" },
    { name: "Globex", website: "globex.com" },
    { name: "ACME, Incorporated", website: "acme.com/about" },
  ]);
  assert.equal(result.groups.length, 1);
  assert.deepEqual(result.groups[0].members, [0, 2]);
  assert.equal(result.groups[0].confidence, "strong");
  assert.deepEqual(result.groups[0].reasons.map((r) => r.type).sort(), ["name", "website"]);
});

test("an exact email match is strong on its own", () => {
  const result = findDuplicates([
    { name: "Jo Park", email: "jo@acme.com" },
    { name: "Joanna Park", email: "JO@ACME.COM" },
  ]);
  assert.equal(result.groups[0].confidence, "strong");
});

test("a single shared name is flagged for review, not as strong", () => {
  const result = findDuplicates([
    { name: "John Smith", email: "john@acme.com" },
    { name: "John Smith", email: "jsmith@globex.com" },
  ]);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].confidence, "review");
});

test("links chain: A matches B on name, B matches C on phone", () => {
  const result = findDuplicates([
    { name: "Acme", phone: "555-010-0101" },
    { name: "Acme Inc", phone: "555-010-0199" },
    { name: "Acme West", phone: "(555) 010-0199" },
  ]);
  assert.equal(result.groups.length, 1);
  assert.deepEqual(result.groups[0].members, [0, 1, 2]);
});

test("records with nothing in common are not grouped", () => {
  const result = findDuplicates([
    { name: "Acme", website: "acme.com" },
    { name: "Globex", website: "globex.com" },
    { name: "", website: "" },
    { name: "N/A", website: "n/a" },
  ]);
  assert.equal(result.groups.length, 0);
  assert.equal(result.stats.shareAffected, 0);
});

test("a value shared by too many records is set aside instead of merging them all", () => {
  const records = [];
  for (let i = 0; i < 30; i++) records.push({ name: "Branch " + i, phone: "555-010-0100" });
  const result = findDuplicates(records, { maxShared: 25 });
  assert.equal(result.groups.length, 0);
  assert.deepEqual(result.tooCommon, [{ type: "phone", label: "Same phone", value: "5550100100", count: 30 }]);
});

test("stats add up", () => {
  const result = findDuplicates([
    { email: "a@x.com" },
    { email: "a@x.com" },
    { email: "a@x.com" },
    { email: "b@x.com" },
    { email: "b@x.com" },
    { email: "c@x.com" },
  ]);
  assert.deepEqual(result.stats, {
    records: 6,
    groups: 2,
    strongGroups: 2,
    recordsInGroups: 5,
    extraRecords: 3,
    shareAffected: (5 / 6) * 100,
  });
  assert.deepEqual(result.groups.map((g) => g.members.length), [3, 2]);
});

test("empty input is fine", () => {
  const result = findDuplicates([]);
  assert.equal(result.groups.length, 0);
  assert.equal(result.stats.shareAffected, 0);
});

test("handles a large file quickly", () => {
  const records = [];
  for (let i = 0; i < 100000; i++) {
    records.push({ name: "Company " + (i % 90000), website: "site" + i + ".example", phone: "" });
  }
  const start = Date.now();
  const result = findDuplicates(records);
  assert.equal(result.groups.length, 10000);
  assert.ok(Date.now() - start < 5000);
});

test("column guesses read common CRM headers", () => {
  assert.deepEqual(guessColumns(["Id", "Account Name", "Website", "Phone", "Billing City"]), {
    name: 1,
    website: 2,
    email: -1,
    phone: 3,
  });
  assert.deepEqual(guessColumns(["First Name", "Email Address", "Mobile Phone", "Company"]), {
    name: 3,
    website: -1,
    email: 1,
    phone: 2,
  });
  assert.deepEqual(guessColumns(["a", "b"]), { name: -1, website: -1, email: -1, phone: -1 });
});
