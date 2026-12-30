// "Why these matched" and the Markdown summary.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const explain = require("../explain.js");
const match = require("../match.js");
const ignore = require("../ignore.js");
const { parse } = require("../csv.js");
require("../sample.js");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");
const app = read("app.js");

function recordsOf(text) {
  const parsed = parse(text);
  const map = Object.assign(match.guessColumns(parsed.headers), match.guessAddressColumns(parsed.headers));
  const records = parsed.rows.map((row) => {
    const record = {};
    Object.keys(map).forEach((type) => {
      if (map[type] >= 0) record[type] = row[map[type]];
    });
    return record;
  });
  return { parsed, records };
}

// Compares the way the page and the worker do.
function compare(records, options) {
  const result = match.findDuplicates(ignore.apply(records, options.ignore).records, ignore.forMatching(options, options.ignore));
  result.groups.forEach((group, index) => (group.number = index + 1));
  return result;
}

const sample = recordsOf(globalThis.DedupeSample.text);

// ---- Why these matched ----

test("the sample: every group says which cleaned values tied which rows", () => {
  const result = compare(sample.records, { closeNames: false, emailDomains: false });
  assert.equal(result.groups.length, 8);
  const texts = result.groups.map((group) => explain.groupWhy(group, sample.records, {}).ties.map((tie) => tie.text));
  assert.deepEqual(texts[2], ["Same phone 5550100105 on rows 6 and 11", "Same name copperline roofing on rows 6 and 11"]);
  assert.deepEqual(texts[0], [
    "Same website harborpine.example on rows 2 and 4",
    "Same phone 5550100101 on rows 2 and 4",
    "Same name harbor and pine logistics on rows 2 and 4",
    "Same address 410 harbor st, 33602 on rows 2 and 4",
  ]);
  assert.deepEqual(texts[7], ["Same address 220 foundry ln unit 5, 83702 on rows 27 and 28"]);
  // Every reason the group shows is explained, in the same order, and every tie names at least two rows of the group.
  result.groups.forEach((group) => {
    const found = explain.groupWhy(group, sample.records, {});
    assert.deepEqual(found.ties.map((tie) => [tie.type, tie.label, tie.value]), group.reasons.map((reason) => [reason.type, reason.label, reason.value]));
    found.ties.forEach((tie, index) => {
      assert.equal(tie.rows.length, group.reasons[index].count);
      tie.rows.forEach((row) => assert.ok(group.members.includes(row - 2)));
    });
    assert.equal(found.partial, false);
  });
});

test("similar names, the email domain and the ignore list are explained the way they were compared", () => {
  const close = compare(sample.records, { closeNames: true, emailDomains: true });
  const all = close.groups.map((group) => explain.groupWhy(group, sample.records, { emailDomains: true }).ties.map((tie) => tie.text)).flat();
  assert.ok(all.includes("Similar name halcyon freight / halcyon frieght on rows 19 and 26"));
  assert.ok(all.includes("Same company email domain brightwell.example on rows 5 and 8"));
  // Without the email domain choice the domain is not a value the records hold.
  const off = close.groups.map((group) => explain.groupWhy(group, sample.records, {}).ties).flat();
  assert.deepEqual(off.filter((tie) => tie.type === "emailDomain").map((tie) => tie.rows), [[], []]);

  // An ignored phone is not among the ties, and the group it left is explained by what remains.
  const list = ["(555) 010-0105"];
  const ignored = compare(sample.records, { ignore: list });
  const copperline = ignored.groups.find((group) => group.members.includes(4));
  assert.deepEqual(explain.groupWhy(copperline, sample.records, { ignore: list }).ties.map((tie) => tie.text), ["Same name copperline roofing on rows 6 and 11"]);
  // A listed website also covers the email domain.
  const domains = ["brightwell.example"];
  const found = compare(sample.records, { emailDomains: true, ignore: domains });
  found.groups.forEach((group) => {
    explain.groupWhy(group, sample.records, { emailDomains: true, ignore: domains }).ties.forEach((tie) => {
      assert.notEqual(tie.value, "brightwell.example");
      assert.ok(tie.rows.length >= 2, tie.text);
    });
  });
});

test("a value on only part of a group is said to be partial, and rows are listed in words", () => {
  const { records } = recordsOf("Account Name,Phone,Email\nAcme,555-010-0101,a@acme.example\nAcme,555-010-0199,\nGlobex,555-010-0199,\n");
  const result = compare(records, {});
  assert.equal(result.groups.length, 1);
  const found = explain.groupWhy(result.groups[0], records, {});
  assert.deepEqual(found.ties.map((tie) => tie.text), ["Same phone 5550100199 on rows 3 and 4", "Same name acme on rows 2 and 3"]);
  assert.equal(found.partial, true);
  assert.equal(explain.listRows([]), "");
  assert.equal(explain.listRows([7]), "7");
  assert.equal(explain.listRows([2, 4]), "2 and 4");
  assert.equal(explain.listRows([2, 4, 9]), "2, 4 and 9");
});

test("explaining one group looks only at that group's records, however large the file", () => {
  const records = [];
  for (let i = 0; i < 200000; i++) records.push({ name: "Company " + (i % 150000), phone: "" });
  const result = compare(records, {});
  let touched = 0;
  const watched = new Proxy(records, {
    get(target, key) {
      if (typeof key === "string" && /^\d+$/.test(key)) touched++;
      return target[key];
    },
  });
  const started = Date.now();
  const found = explain.groupWhy(result.groups[0], watched, {});
  assert.ok(Date.now() - started < 200);
  assert.equal(touched, result.groups[0].members.length);
  assert.equal(found.ties.length, 1);
  // A group whose records are missing breaks nothing.
  assert.deepEqual(explain.groupWhy({ members: [5, 6], reasons: [{ type: "phone", label: "Same phone", value: "5550100101", count: 2 }] }, [], {}).ties[0].rows, []);
  assert.deepEqual(explain.groupWhy({ members: [0, 1] }, [{}, {}], null), { ties: [], partial: false });
});

test("the page builds the explanation as text, when a group is opened, from the page's own records", () => {
  assert.match(app, /var whyBox = make\("details", "why"\);\s*whyBox\.appendChild\(make\("summary", "", "Why these matched"\)\);/);
  // Nothing is worked out until the section is opened, and then only once.
  assert.match(app, /whyBox\.addEventListener\("toggle", function \(\) \{\s*if \(whyBox\.open && !whyBody\.firstChild\) renderWhy\(whyBody, group\);\s*\}\);/);
  assert.equal(app.match(/renderWhy\(/g).length, 2);
  assert.equal(app.match(/DedupeExplain\.groupWhy\(/g).length, 1);
  // The records and choices are the ones kept in the page for the comparison
  // on screen, so it is the same whether the worker or the page compared.
  assert.match(app, /window\.DedupeExplain\.groupWhy\(group, state\.records, state\.compared\)/);
  assert.match(app, /state\.records = records;/);
  assert.match(app, /state\.compared = options;/);
  const body = app.match(/function renderWhy\(container, group\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(body, /make\("code", "why-value", tie\.value\)/);
  assert.doesNotMatch(body, /postMessage|worker/);
  // The worker is not asked, so the three fixed messages stay three.
  assert.doesNotMatch(read("worker.js"), /explain|DedupeExplain/);
  assert.match(html, /<script src="review\.js"><\/script>\s*<script src="explain\.js"><\/script>/);
});

// ---- The Markdown summary ----

function summaryOf(result, extra) {
  return explain.markdownSummary(Object.assign({ fileName: "sample-accounts.csv", rows: sample.parsed.rows.length, truncated: false, stats: result.stats, groups: result.groups, ignored: 0 }, extra));
}

test("the summary of the sample holds the numbers on the page", () => {
  const result = compare(sample.records, {});
  const text = summaryOf(result);
  assert.ok(
    text.startsWith(
      [
        "# CRM dedupe audit: sample-accounts.csv",
        "",
        "- Rows read: 27",
        "- Duplicate groups: 8 (5 strong, 3 to review)",
        "- Records in groups: 16 (59.3% of the file)",
        "- Records you could remove: 8",
        "- Values on the ignore list: 0",
        "",
        "## Match reasons",
        "",
        "| Reason | Groups |",
        "|---|---:|",
        "| Same name | 6 |",
        "| Same website | 4 |",
        "| Same address | 4 |",
        "| Same phone | 2 |",
        "| Same email | 2 |",
        "",
        "## Top groups",
        "",
        "| Group | Match | Rows | Why |",
        "|---:|---|---|---|",
        "| 1 | Strong match | 2, 4 | Same website: harborpine.example; Same phone: 5550100101; Same name: harbor and pine logistics; Same address: 410 harbor st, 33602 |",
      ].join("\n") + "\n",
    ),
    text,
  );
  assert.match(text, /\n\| 3 \| Strong match \| 6, 11 \| Same phone: 5550100105; Same name: copperline roofing \|\n/);
  assert.match(text, /\n\| 8 \| Needs review \| 27, 28 \| Same address: 220 foundry ln unit 5, 83702 \|\n\nRow numbers count the header as row 1\. Matches are suggestions\. Look before you merge or delete\.\n$/);
  assert.doesNotMatch(text, /\r|Showing the first/);
  // The ignore list count and a file cut at the row limit are said.
  const list = ["(555) 010-0105", "redfern property group"];
  const fewer = compare(sample.records, { ignore: list });
  const said = summaryOf(fewer, { ignored: list.length, truncated: true });
  assert.match(said, /- Rows read: 27 \(the file has more, and only these were checked\)\n- Duplicate groups: 7 \(4 strong, 3 to review\)\n/);
  assert.match(said, /- Values on the ignore list: 2\n/);
  assert.doesNotMatch(said, /5550100105|redfern/);
});

test("the summary stops at 20 groups, 12 rows and 6 reasons, and says what it left out", () => {
  assert.equal(explain.MAX_GROUPS, 20);
  const records = [];
  for (let i = 0; i < 30; i++) records.push({ name: "Twin " + i }, { name: "Twin " + i });
  for (let i = 0; i < 15; i++) records.push({ name: "Crowd", phone: "555-010-01" + String(10 + i) });
  const result = compare(records, {});
  const text = explain.markdownSummary({ fileName: "many.csv", rows: records.length, stats: result.stats, groups: result.groups, ignored: 0 });
  const rows = text.split("\n").filter((line) => /^\| \d/.test(line));
  assert.equal(rows.length, 20);
  assert.match(text, /\nShowing the first 20 of 31 groups\.\n/);
  assert.match(rows[0], /^\| 1 \| Needs review \| 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73 and 3 more \| Same name: crowd \|$/);
  const wide = {
    number: 1,
    confidence: "review",
    members: [0, 1],
    reasons: Array.from({ length: 9 }, (unused, index) => ({ type: "t" + index, label: "Same thing", value: "v" + index, count: 2 })),
  };
  const capped = explain.markdownSummary({ fileName: "w.csv", rows: 2, stats: { groups: 1, strongGroups: 0, recordsInGroups: 2, extraRecords: 1, shareAffected: 100 }, groups: [wide] });
  assert.match(capped, /Same thing: v5; and 3 more \|/);
  assert.match(capped, /- Values on the ignore list: 0\n/);
  // No groups at all.
  const none = explain.markdownSummary({ fileName: "clean.csv", rows: 3, stats: { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0, shareAffected: 0 }, groups: [] });
  assert.match(none, /- Duplicate groups: 0 \(0 strong, 0 to review\)\n/);
  assert.match(none, /\nNo duplicates found on the columns chosen\.\n/);
  assert.doesNotMatch(none, /## /);
});

test("escapeMarkdown matches the Dedupe CLI: marks get a backslash, HTML becomes entities, web addresses are broken", () => {
  const e = explain.escapeMarkdown;
  assert.equal(e("a\\b"), "a\\\\b");
  assert.equal(e("<b>&</b>"), "&lt;b&gt;&amp;&lt;/b&gt;");
  assert.equal(e("| ` * _ [ ] ~ #"), "\\| \\` \\* \\_ \\[ \\] \\~ \\#");
  assert.equal(e("see https://evil.example and HTTP://x.example"), "see https\\://evil.example and HTTP\\://x.example");
  assert.equal(e("ftp://f.example mailto:a@b.example"), "ftp\\://f.example mailto\\:a@b.example");
  assert.equal(e("www.evil.example WWW.evil.example"), "www\\.evil.example www\\.evil.example");
  assert.equal(e("line one\nline two\ttab\u0000nul\u202eflip"), "line one line two tab nul flip");
  assert.equal(e("  padded  "), "padded");
  assert.equal(e(null), "");
  assert.equal(e(undefined), "");
  assert.equal(e(12), "12");
  // The same characters and the same order as escapeMarkdown in the CLI's lib/report.js.
  const source = read("explain.js");
  assert.match(source, /\.replace\(\/\\\\\/g, "\\\\\\\\"\)\s*\.replace\(\/&\/g, "&amp;"\)\s*\.replace\(\/<\/g, "&lt;"\)\s*\.replace\(\/>\/g, "&gt;"\)\s*\.replace\(\/\(\[\|`\*_\[\\\]~#\]\)\/g, "\\\\\$1"\)/);
  assert.match(source, /\.replace\(\/\\b\(https\?\|ftp\|mailto\)\(:\)\/gi, "\$1\\\\\$2"\)\s*\.replace\(\/\\bwww\\\.\/gi, "www\\\\\."\);/);
});

test("a hostile file name and hostile values cannot add Markdown, HTML, a table cell, a line or a live link", () => {
  const nasty = [
    "**bold** _em_ ~~gone~~ `code`",
    "[click](https://evil.example)",
    "![img](http://evil.example/x.png)",
    "<img src=x onerror=alert(1)><script>alert(1)</script>",
    "a | b | c",
    "line\n# heading\n\n| new | table |\n|---|---|",
    "www.evil.example",
    "mailto:someone@evil.example",
    "&lt;already&gt; \\| escaped",
    "\u202eflipped\u2066 text\u0007",
    "=HYPERLINK(\"http://evil.example\")",
  ];
  const groups = nasty.map((value, index) => ({ number: index + 1, confidence: "review", members: [index, index + 50], reasons: [{ type: "name", label: "Same name", value: value, count: 2 }] }));
  const stats = { groups: groups.length, strongGroups: 0, recordsInGroups: 22, extraRecords: 11, shareAffected: 40 };
  const text = explain.markdownSummary({ fileName: "report](http://evil.example) <b>#1</b> | x`.csv\n# Injected", rows: 55, stats, groups, ignored: 0 });
  const lines = text.split("\n");
  // The lines are the tool's own: one title, the fixed sections, one table row per group.
  assert.equal(lines.filter((line) => line.startsWith("# ")).length, 1);
  assert.deepEqual(lines.filter((line) => line.startsWith("## ")), ["## Match reasons", "## Top groups"]);
  assert.equal(lines.filter((line) => /^\| \d/.test(line)).length, nasty.length);
  assert.equal(lines[0], "# CRM dedupe audit: report\\](http\\://evil.example) &lt;b&gt;\\#1&lt;/b&gt; \\| x\\`.csv \\# Injected");
  // Every table row has exactly its four cells: no unescaped pipe came from a value.
  lines.filter((line) => /^\| \d/.test(line)).forEach((line) => assert.equal(line.replace(/\\\\/g, "").replace(/\\\|/g, "").split("|").length, 6, line));
  // No raw HTML, and no mark that is not behind a backslash.
  assert.doesNotMatch(text, /<|>/);
  nasty.forEach((value, index) => {
    const escaped = explain.escapeMarkdown(value);
    assert.ok(lines.includes(`| ${index + 1} | Needs review | ${index + 2}, ${index + 52} | Same name: ${escaped} |`), value);
    assert.doesNotMatch(escaped.replace(/\\\\/g, ""), /(^|[^\\])[|`*_[\]~#]/, value);
  });
  // No web address is left in a form a Markdown reader links.
  assert.doesNotMatch(text, /(^|[^\\])\b(https?|ftp|mailto):/i);
  assert.doesNotMatch(text, /\bwww\./i);
  assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
  // A long value is cut, and the cut cannot split an escape, because escaping comes after.
  const long = explain.markdownSummary({ fileName: "*".repeat(300), rows: 0, stats: { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0, shareAffected: 0 }, groups: [] });
  assert.equal(long.split("\n")[0], "# CRM dedupe audit: " + "\\*".repeat(77) + "...");
  assert.equal(explain.markdownSummary({ fileName: "\u0000", rows: 0, stats: { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0, shareAffected: 0 }, groups: [] }).split("\n")[0], "# CRM dedupe audit: (no file name)");
});

// ---- Field fill rates in the summary ----

const health = require("../health.js");

test("the summary lists the fill rate of each column, inside the groups and outside", () => {
  const result = compare(sample.records, {});
  const audit = { fileName: "sample-accounts.csv", rows: 27, stats: result.stats, groups: result.groups, ignored: 0 };
  const fill = health.fillRates(sample.parsed.rows, sample.parsed.headers.length, result.groups);
  const text = explain.markdownSummary(Object.assign({ headers: sample.parsed.headers, fill }, audit));
  const lines = text.split("\n");
  const at = lines.indexOf("## Field fill rates");
  assert.ok(at > lines.indexOf("## Top groups"));
  assert.deepEqual(lines.slice(at, at + 9), [
    "## Field fill rates",
    "",
    "How many records hold a real value in each column, and the share. The file has 27 records: 16 in a duplicate group and 11 outside. Blank cells and placeholders are not counted as filled.",
    "",
    "| Column | All records | In duplicate groups | Outside groups |",
    "|---|---:|---:|---:|",
    "| Account ID | 27 (100%) | 16 (100%) | 11 (100%) |",
    "| Account Name | 25 (92.6%) | 16 (100%) | 9 (81.8%) |",
    "| Website | 21 (77.8%) | 14 (87.5%) | 7 (63.6%) |",
  ]);
  assert.ok(lines.includes("| Billing Email | 19 (70.4%) | 12 (75%) | 7 (63.6%) |"));
  assert.equal(lines.filter((line) => /\(\d+(\.\d)?%\) \|$/.test(line)).length, 10);
  // The closing note is still the last line.
  assert.equal(lines[lines.length - 2], "Row numbers count the header as row 1. Matches are suggestions. Look before you merge or delete.");
  // Without the fill rates or the headers the summary is what it was before.
  const before = explain.markdownSummary(audit);
  assert.doesNotMatch(before, /Field fill rates/);
  assert.equal(explain.markdownSummary(Object.assign({ fill }, audit)), before);
  assert.equal(explain.markdownSummary(Object.assign({ headers: sample.parsed.headers }, audit)), before);
  assert.equal(explain.markdownSummary(Object.assign({ headers: sample.parsed.headers, fill: { records: 27, inGroups: 16, columns: [] } }, audit)), before);
  assert.equal(explain.markdownSummary(Object.assign({ headers: sample.parsed.headers, fill: { columns: "x" } }, audit)), before);
  assert.equal(text.replace(/## Field fill rates[\s\S]*?(?=Row numbers count)/, ""), before);
});

test("the fill rates in the summary say so when there is nothing to take a share of, and stop at 30 columns", () => {
  const stats = { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0, shareAffected: 0 };
  const none = explain.markdownSummary({ fileName: "a.csv", rows: 2, stats, groups: [], headers: ["Name"], fill: health.fillRates([["a"], [""]], 1, []) });
  assert.ok(none.split("\n").includes("| Name | 1 (50%) | no records | 1 (50%) |"));
  const one = explain.markdownSummary({ fileName: "a.csv", rows: 1, stats, groups: [], headers: ["Name"], fill: health.fillRates([["a"]], 1, [{ members: [0] }]) });
  assert.match(one, /The file has 1 record: 1 in a duplicate group and 0 outside\./);
  assert.ok(one.split("\n").includes("| Name | 1 (100%) | 1 (100%) | no records |"));
  const headers = Array.from({ length: 45 }, (unused, index) => "Column " + (index + 1));
  const wide = explain.markdownSummary({ fileName: "a.csv", rows: 1, stats, groups: [], headers, fill: health.fillRates([headers], 45, []) });
  const rows = wide.split("\n").filter((line) => line.startsWith("| Column "));
  assert.equal(rows.length, 31);
  assert.equal(rows[30], "| Column 30 | 1 (100%) | no records | 1 (100%) |");
  assert.ok(wide.split("\n").includes("Showing the first 30 of 45 columns."));
  // Large counts are written with separators, like the rest of the summary.
  const big = explain.markdownSummary({ fileName: "a.csv", rows: 200000, stats, groups: [], headers: ["Name"], fill: { records: 200000, inGroups: 20000, columns: [{ filled: 150000, inFilled: 12345 }] } });
  assert.ok(big.split("\n").includes("| Name | 150,000 (75%) | 12,345 (61.7%) | 137,655 (76.5%) |"));
});

test("a hostile header cannot add Markdown, HTML, a table cell, a line or a live link to the fill rates", () => {
  const nasty = [
    "**bold** _em_ `code`",
    "[click](https://evil.example)",
    "<img src=x onerror=alert(1)>",
    "a | b | c",
    "line\n# heading\n\n| new | table |\n|---|---|",
    "www.evil.example",
    "\u202eflipped\u2066 text\u0007",
    "x".repeat(500),
    "",
    null,
  ];
  const stats = { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0, shareAffected: 0 };
  const fill = health.fillRates([nasty.map(() => "v")], nasty.length, []);
  const text = explain.markdownSummary({ fileName: "a.csv", rows: 1, stats, groups: [], headers: nasty, fill });
  const lines = text.split("\n");
  assert.equal(lines.filter((line) => line.startsWith("# ")).length, 1);
  assert.deepEqual(lines.filter((line) => line.startsWith("## ")), ["## Field fill rates"]);
  const rows = lines.filter((line) => line.endsWith("| 1 (100%) | no records | 1 (100%) |"));
  assert.equal(rows.length, nasty.length);
  // Every row has exactly its four cells: no unescaped pipe came from a header.
  rows.forEach((line) => assert.equal(line.replace(/\\\\/g, "").replace(/\\\|/g, "").split("|").length, 6, line));
  nasty.slice(0, 7).forEach((value) => assert.ok(rows.includes("| " + explain.escapeMarkdown(value) + " | 1 (100%) | no records | 1 (100%) |"), value));
  assert.ok(rows.includes("| " + "x".repeat(77) + "... | 1 (100%) | no records | 1 (100%) |"));
  assert.equal(rows.filter((line) => line.startsWith("| (no header) |")).length, 2);
  assert.doesNotMatch(text, /<|>/);
  assert.doesNotMatch(text, /(^|[^\\])\b(https?|ftp|mailto):/i);
  assert.doesNotMatch(text, /\bwww\./i);
  assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
  // Odd counts never throw.
  explain.markdownSummary({ fileName: "a.csv", rows: 1, stats, groups: [], headers: ["A"], fill: { records: "x", inGroups: null, columns: [{}, null && {}] .filter(Boolean) } });
});

test("the copy button writes the summary to the clipboard, never reads it, and has a visible fallback", () => {
  assert.match(html, /<button type="button" id="copy-summary" class="button" aria-describedby="copy-status">Copy summary as Markdown<\/button>/);
  assert.match(html, /<p id="copy-status" class="help" role="status"><\/p>/);
  assert.match(html, /<div class="field" id="copy-fallback" hidden>\s*<label for="copy-text">Summary as Markdown<\/label>\s*<textarea id="copy-text" rows="8" readonly spellcheck="false"><\/textarea>/);
  assert.match(app, /byId\("copy-summary"\)\.addEventListener\("click", copySummary\);/);
  // One write, on a click. No read of the clipboard anywhere, and no older copy command.
  assert.equal(app.match(/clipboard\.writeText\(/g).length, 1);
  assert.match(app, /navigator\.clipboard\.writeText\(text\)\.then\(copied, showText\);/);
  assert.match(app, /if \(!navigator\.clipboard \|\| typeof navigator\.clipboard\.writeText !== "function"\) \{\s*showText\(\);\s*return;\s*\}/);
  ["guard.js", "csv.js", "xlsx.js", "match.js", "keys.js", "ignore.js", "health.js", "merge.js", "breakdown.js", "review.js", "explain.js", "sample.js", "app.js", "worker.js"].forEach((name) => {
    const source = read(name);
    assert.doesNotMatch(source, /clipboard\.read|execCommand|ClipboardItem|addEventListener\(\s*["'](copy|cut|paste)["']/, `${name} could read or take over the clipboard`);
    if (name !== "app.js") assert.doesNotMatch(source, /clipboard/, `${name} touches the clipboard`);
  });
  // The text comes from the one function that escapes, and goes nowhere else.
  assert.equal(app.match(/DedupeExplain\.markdownSummary\(/g).length, 1);
  // It is given the headers and the fill rates the page already holds.
  assert.match(app, /ignored: state\.ignore\.values\.length,\s*headers: state\.headers,\s*fill: state\.fill,\s*\}\);/);
  const body = app.match(/function copySummary\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(body, /byId\("copy-text"\)\.value = text;/);
  assert.doesNotMatch(body, /postMessage|Blob|download|location/);
  // The policy is unchanged: a clipboard write needs nothing from it.
  const policy = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  assert.equal(policy, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types dedupe-worker");
});

test("the new files have no long dashes", () => {
  for (const name of ["explain.js", "match.js", "test/explain.test.js", "test/shared-engine.test.js"]) {
    assert.doesNotMatch(read(name), /[\u2013\u2014]/, `${name} has a long dash`);
  }
});
