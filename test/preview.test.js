// The preview of the match options: what each option would give, counted
// without changing the comparison on screen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const csv = require("../csv.js");
const match = require("../match.js");
const ignore = require("../ignore.js");
const nicknames = require("../nicknames.js");
const preview = require("../preview.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");

function load(text) {
  const parsed = csv.parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  return { headers: parsed.headers, rows: parsed.rows, map };
}

function sample() {
  require("../sample.js");
  return load(globalThis.DedupeSample.text);
}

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
const STARTER = nicknames.read(nicknames.STARTER.join("\n")).lines;
const OFF = { closeNames: false, emailDomains: false, nicknames: false };
const three = (stats) => [stats.groups, stats.strongGroups, stats.recordsInGroups];

function startWorker() {
  const sent = [];
  const scope = { postMessage: (message) => sent.push(JSON.parse(JSON.stringify(message))) };
  scope.self = scope;
  scope.importScripts = (...names) => names.forEach((name) => vm.runInContext(read(name), context));
  const context = vm.createContext(scope);
  vm.runInContext(read("worker.js"), context);
  return { scope, sent };
}

test("the sample: one line for the choices now, one for each tick box and one for each column in use", () => {
  const { map } = sample();
  const lines = preview.plan(map, OFF, map);
  assert.deepEqual(
    lines.map((line) => [line.id, line.turns, line.available]),
    [
      ["now", "", true],
      ["closeNames", "on", true],
      ["emailDomains", "on", true],
      ["nicknames", "on", false],
      ["column-name", "off", true],
      ["column-website", "off", true],
      ["column-email", "off", true],
      ["column-phone", "off", true],
      ["column-address", "off", true],
      ["column-city", "off", true],
      ["column-postal", "off", true],
    ],
  );
  assert.equal(lines[3].needs, "firstName");
  // Each line changes one choice and leaves the rest as they are.
  assert.deepEqual(lines[1].ticks, { closeNames: true, emailDomains: false, nicknames: false });
  assert.deepEqual(lines[1].map, lines[0].map);
  assert.equal(lines[4].map.name, -1);
  assert.equal(lines[4].map.website, map.website);
  // Without a street address, city and postal code go too, as in the comparison.
  assert.deepEqual([lines[8].map.address, lines[8].map.city, lines[8].map.postal], [-1, -1, -1]);
});

test("the sample counts: the choices now give what the results show, and each option says its own", () => {
  const { rows, map } = sample();
  const lines = preview.plan(map, OFF, map);
  const lists = { ignore: [], nicknames: STARTER };
  const counted = lines.map((line) => (line.available ? three(preview.count(rows, line.map, line.ticks, lists)) : null));
  assert.deepEqual(counted, [
    [8, 5, 16],
    [9, 5, 18],
    [8, 5, 16],
    null,
    [7, 4, 14],
    [7, 5, 14],
    [8, 4, 16],
    [8, 4, 16],
    [7, 5, 14],
    [8, 5, 16],
    [8, 5, 16],
  ]);
  // The first line is the comparison the page runs, number for number.
  const records = preview.toRecords(rows, lines[0].map);
  const real = match.findDuplicates(records, {}).stats;
  assert.deepEqual(preview.count(rows, lines[0].map, lines[0].ticks, lists), {
    groups: real.groups,
    strongGroups: real.strongGroups,
    recordsInGroups: real.recordsInGroups,
    extraRecords: real.extraRecords,
  });
  const now = preview.count(rows, lines[0].map, lines[0].ticks, lists);
  assert.equal(preview.change(now, preview.count(rows, lines[1].map, lines[1].ticks, lists)), "1 more group, 2 more records");
  assert.equal(preview.change(now, preview.count(rows, lines[2].map, lines[2].ticks, lists)), "No change");
  assert.equal(preview.change(now, preview.count(rows, lines[4].map, lines[4].ticks, lists)), "1 fewer group, 2 fewer records, 1 fewer strong match");
  assert.equal(preview.change(now, preview.count(rows, lines[6].map, lines[6].ticks, lists)), "same groups, same records, 1 fewer strong match");
});

test("the ignore list in force is used for every line", () => {
  const { rows, map } = sample();
  const lines = preview.plan(map, OFF, map);
  const list = ignore.read("Redfern Property Group\nlanternfish.example").values;
  assert.deepEqual(three(preview.count(rows, lines[0].map, lines[0].ticks, { ignore: list })), [6, 5, 12]);
  // With the website ignored, similar names is what finds the two spellings again.
  assert.deepEqual(three(preview.count(rows, lines[1].map, lines[1].ticks, { ignore: list })), [8, 5, 16]);
});

test("the made-up contact list: nicknames on or off, and each person column", () => {
  const { rows, map } = load(CONTACTS);
  const lists = { ignore: [], nicknames: STARTER };
  const off = preview.plan(map, OFF, map);
  assert.deepEqual(off.map((line) => line.id), ["now", "closeNames", "emailDomains", "nicknames", "column-email", "column-phone", "column-firstName", "column-lastName", "column-company"]);
  // Similar names need the name column, which a contact list leaves unused.
  assert.deepEqual([off[1].available, off[1].needs], [false, "name"]);
  assert.deepEqual(three(preview.count(rows, off[0].map, off[0].ticks, lists)), [1, 0, 2]);
  assert.deepEqual([off[3].turns, three(preview.count(rows, off[3].map, off[3].ticks, lists))], ["on", [3, 1, 6]]);
  const on = preview.plan(map, { closeNames: false, emailDomains: false, nicknames: true }, map);
  assert.deepEqual(three(preview.count(rows, on[0].map, on[0].ticks, lists)), [3, 1, 6]);
  assert.deepEqual([on[3].turns, three(preview.count(rows, on[3].map, on[3].ticks, lists))], ["off", [1, 0, 2]]);
  // Without the first name column there is no person to match, and no nickname either.
  const noFirst = on.filter((line) => line.id === "column-firstName")[0];
  assert.equal(noFirst.ticks.nicknames, false);
  assert.deepEqual(three(preview.count(rows, noFirst.map, noFirst.ticks, lists)), [1, 0, 2]);
  // Ticked or not, an empty nickname list swaps nothing.
  assert.deepEqual(three(preview.count(rows, on[0].map, on[0].ticks, { ignore: [], nicknames: [] })), [1, 0, 2]);
});

test("a column that is not used is previewed switched on, with the column its header suggests", () => {
  const { rows, map } = sample();
  const picked = Object.assign({}, map, { name: -1, phone: -1, address: -1 });
  const lines = preview.plan(picked, { closeNames: true, emailDomains: false, nicknames: false }, map);
  const byId = Object.fromEntries(lines.map((line) => [line.id, line]));
  assert.deepEqual([byId["column-name"].turns, byId["column-name"].map.name, byId["column-name"].available], ["on", map.name, true]);
  // The similar names box is ticked, so it counts again once the name column is on.
  assert.equal(byId.now.ticks.closeNames, false);
  assert.equal(byId["column-name"].ticks.closeNames, true);
  assert.deepEqual([byId.closeNames.available, byId.closeNames.needs], [false, "name"]);
  assert.deepEqual([byId["column-phone"].turns, byId["column-phone"].map.phone], ["on", map.phone]);
  // The street address brings the city and postal code that are still picked.
  assert.deepEqual(byId["column-address"].map.postal, map.postal);
  // City and postal code alone do nothing, and the line says what to pick first.
  assert.deepEqual([byId.now.map.city, byId["column-city"].turns, byId["column-city"].available, byId["column-city"].needs], [-1, "on", false, "address"]);
  // A column with no header to suggest is left out: the sample has no first name.
  assert.equal(byId["column-firstName"], undefined);
  // Counted the way a comparison on name, website and email with similar names would be.
  const direct = match.findDuplicates(preview.toRecords(rows, { name: map.name, website: map.website, email: map.email }), { closeNames: true }).stats;
  assert.deepEqual(three(preview.count(rows, byId["column-name"].map, byId["column-name"].ticks, {})), three(direct));
  assert.deepEqual(three(direct), [8, 4, 16]);
});

test("the choices are taken the way the comparison takes them", () => {
  const taken = preview.effective({ name: 1, email: "2", address: -1, city: 3, postal: 4, firstName: 1.5, website: null }, { closeNames: 1, emailDomains: true, nicknames: true });
  assert.deepEqual(taken.map, { name: 1, website: -1, email: -1, phone: -1, firstName: -1, lastName: -1, company: -1, address: -1, city: -1, postal: -1 });
  assert.deepEqual(taken.ticks, { closeNames: true, emailDomains: false, nicknames: false });
  assert.deepEqual(preview.effective(null, null).ticks, { closeNames: false, emailDomains: false, nicknames: false });
  // The page applies the same three rules to the comparison it runs.
  assert.match(app, /closeNames: byId\("close-names"\)\.checked && map\.name >= 0,/);
  assert.match(app, /return byId\("email-domains"\)\.checked && map\.email >= 0;/);
  assert.match(app, /if \(map\.address < 0\) map\.city = map\.postal = -1;/);
});

test("odd input counts nothing and breaks nothing", () => {
  const zero = { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0 };
  const { rows, map } = sample();
  assert.deepEqual(preview.count(rows, {}, OFF, {}), zero);
  assert.deepEqual(preview.count(rows, null, null, null), zero);
  assert.deepEqual(preview.count("rows", map, OFF, {}), zero);
  assert.deepEqual(preview.count([], map, OFF, {}), zero);
  // A column position past the end of a row is an empty cell.
  assert.deepEqual(preview.count(rows, { name: 99 }, OFF, {}), zero);
  assert.deepEqual(three(preview.count(rows, { name: map.name, __proto__: { email: 4 } }, OFF, { ignore: "x", nicknames: 7 })), three(preview.count(rows, { name: map.name }, OFF, {})));
  assert.deepEqual(preview.plan({}, {}, {}).map((line) => line.id), ["now", "closeNames", "emailDomains", "nicknames"]);
  assert.ok(preview.plan(map, OFF, map).length <= preview.MAX_VARIANTS);
  assert.equal(preview.MAX_VARIANTS, 14);
  assert.equal(preview.change({ groups: 1200, strongGroups: 0, recordsInGroups: 2400 }, { groups: 200, strongGroups: 0, recordsInGroups: 2400 }, (value) => value.toLocaleString("en-US")), "1,000 fewer groups, same records");
});

test("the worker counts each line of a preview the way the page does, from rows it holds or rows it is sent", () => {
  const { rows, map } = load(CONTACTS);
  const lists = { ignore: [], nicknames: STARTER };
  const lines = preview.plan(map, OFF, map).filter((line) => line.available);
  const jobs = lines.map((line) => ({ map: line.map, ticks: line.ticks }));
  const here = lines.map((line, index) => ({ ticket: 5, preview: { index, stats: preview.count(rows, line.map, line.ticks, lists) } }));
  const { scope, sent } = startWorker();
  scope.onmessage({ data: { ticket: 5, preview: jobs, lists, held: false, rows } });
  assert.deepEqual(sent, here);
  assert.equal(sent.length, 8);
  // Rows the worker read itself.
  scope.onmessage({ data: { ticket: 1, text: CONTACTS, maxRows: 200000 } });
  sent.length = 0;
  scope.onmessage({ data: { ticket: 5, preview: jobs, lists, held: true, rows: null } });
  assert.deepEqual(sent, here);
  // It answers at most 14 lines, whatever it is sent.
  sent.length = 0;
  scope.onmessage({ data: { ticket: 6, preview: Array.from({ length: 40 }, () => jobs[0]), lists, held: true, rows: null } });
  assert.equal(sent.length, preview.MAX_VARIANTS);
  // Odd lines count nothing. No rows at all is reported, not thrown.
  sent.length = 0;
  scope.onmessage({ data: { ticket: 7, preview: [null, 7, {}, { map: "x", ticks: "y" }].slice(1), lists: null, held: false, rows } });
  assert.deepEqual(sent.map((reply) => reply.preview.stats.groups), [0, 0, 0]);
  const fresh = startWorker();
  fresh.scope.onmessage({ data: { ticket: 8, preview: jobs, lists, held: true, rows: null } });
  assert.deepEqual(fresh.sent, [{ ticket: 8, failed: true }]);
  fresh.scope.onmessage({ data: { ticket: 9, preview: [null], lists, held: false, rows } });
  assert.deepEqual(fresh.sent[1], { ticket: 9, failed: true });
});

test("the page counts a large file in the worker, a small one in steps, and puts a stale preview away", () => {
  assert.match(html, /<button type="button" id="preview-run" class="button" aria-describedby="preview-status">Preview the match options<\/button>/);
  assert.match(html, /<p id="preview-status" class="help" role="status"><\/p>\s*<div id="preview-results" hidden>/);
  assert.match(html, /<th scope="col">Option<\/th>\s*<th scope="col">Would be<\/th>\s*<th scope="col">Groups<\/th>\s*<th scope="col">Strong matches<\/th>\s*<th scope="col">Records in groups<\/th>\s*<th scope="col">Against the choices now<\/th>/);
  assert.match(app, /byId\("preview-run"\)\.addEventListener\("click", runPreview\);/);
  const body = app.match(/function runPreview\(\) \{[\s\S]*?\n  \}\n/)[0];
  // The same threshold as the comparison, the same worker, and the page as the fallback.
  assert.match(body, /if \(state\.rows\.length < BUSY_FROM \|\| typeof Worker === "undefined" \|\| !startWorker\(\)\) \{/);
  assert.match(body, /function broke\(\) \{\s*stopWorker\(\);\s*here\(\);\s*\}/);
  assert.match(body, /if \(reply\.failed \|\| !reply\.preview \|\| reply\.preview\.index !== done\) \{\s*broke\(\);/);
  assert.match(body, /var holds = workerHolds === state\.loads;/);
  assert.equal(body.match(/DedupePreview\.count\(/g).length, 1);
  assert.match(body, /answer\(index, window\.DedupePreview\.count\(state\.rows, lines\[index\]\.map, lines\[index\]\.ticks, lists\)\);\s*setTimeout\(here, 0\);/);
  // Nothing in it touches the comparison on screen.
  assert.doesNotMatch(body, /state\.result =|state\.records =|finish\(|run\(|\.checked =|\.value =/);
  // Every cell is written as text.
  assert.doesNotMatch(body, /innerHTML/);
  // A new comparison puts the preview away.
  assert.match(app, /cancelSide\("trend"\);\s*\/\/ A preview counted with the earlier choices no longer says what is so\.\s*clearPreview\(/);
  assert.match(read("worker.js"), /else if \(Array\.isArray\(job\.preview\)\) preview\(job\);/);
});

test("the preview files have no long dashes", () => {
  for (const name of ["preview.js", "test/preview.test.js"]) assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
});
