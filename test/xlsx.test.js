const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const csv = require("../csv.js");
const match = require("../match.js");
const xlsx = require("../xlsx.js");

// ---- A tiny zip writer, so the tests can build .xlsx files in memory. ----

function crc32(bytes) {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

// entries: [{ name, data, store, flags, method, unpacked, raw }]. The last
// five are for building broken or hostile files. raw is bytes that are
// already compressed, used as they are. options.comment, options.totalEntries.
function zip(entries, options) {
  const parts = [];
  const directory = [];
  let offset = 0;
  entries.forEach((entry) => {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || "", "utf8");
    const packed = entry.raw ? entry.raw : entry.store ? data : zlib.deflateRawSync(data);
    const method = entry.method !== undefined ? entry.method : entry.store ? 0 : 8;
    const unpacked = entry.unpacked !== undefined ? entry.unpacked : data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.flags || 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(unpacked, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.flags || 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(unpacked, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    offset += 30 + name.length + packed.length;
  });
  const directoryBytes = Buffer.concat(directory);
  const comment = Buffer.from((options && options.comment) || "", "utf8");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  const total = options && options.totalEntries !== undefined ? options.totalEntries : entries.length;
  end.writeUInt16LE(total, 8);
  end.writeUInt16LE(total, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat(parts.concat([directoryBytes, end, comment]));
}

const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const columnName = (index) => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));

// rows: arrays of cells. A string is stored as a shared string, a number as a
// number, a boolean as a boolean, { inline: "x" } as an inline string, and
// null or "" is left out, the way a spreadsheet program leaves out empty cells.
function sheetXml(rows) {
  const strings = [];
  const positions = new Map();
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          const ref = `${columnName(c)}${r + 1}`;
          if (value === null || value === undefined || value === "") return "";
          if (typeof value === "number") return `<c r="${ref}"><v>${value}</v></c>`;
          if (typeof value === "boolean") return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
          if (typeof value === "object") return `<c r="${ref}" t="inlineStr"><is><t>${esc(value.inline)}</t></is></c>`;
          if (!positions.has(value)) positions.set(value, strings.push(value) - 1);
          const index = positions.get(value);
          return `<c r="${ref}" t="s"><v>${index}</v></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return { xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`, strings };
}

// sheets: [{ name, rows }] or one array of rows. overrides: entry name to
// replacement content, for building hostile files.
function makeXlsx(sheets, overrides) {
  if (Array.isArray(sheets[0])) sheets = [{ name: "Sheet1", rows: sheets }];
  const strings = [];
  const entries = [];
  sheets.forEach((sheet, index) => {
    const built = sheetXml(sheet.rows);
    // Each sheet's string positions are shifted to their place in the shared list.
    const shifted = built.xml.replace(/t="s"><v>(\d+)<\/v>/g, (whole, position) => `t="s"><v>${Number(position) + strings.length}</v>`);
    built.strings.forEach((text) => strings.push(text));
    entries.push({ name: `xl/worksheets/sheet${index + 1}.xml`, data: shifted });
  });
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const all = [
    {
      name: "[Content_Types].xml",
      data:
        head +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
        sheets
          .map((sheet, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
          .join("") +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      data:
        head +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/workbook.xml",
      data:
        head +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map((sheet, index) => `<sheet name="${esc(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("") +
        "</sheets></workbook>",
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data:
        head +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets
          .map(
            (sheet, index) =>
              `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
          )
          .join("") +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
        "</Relationships>",
    },
    {
      name: "xl/sharedStrings.xml",
      data: head + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((text) => `<si><t xml:space="preserve">${esc(text)}</t></si>`).join("")}</sst>`,
    },
  ].concat(entries);
  Object.keys(overrides || {}).forEach((name) => {
    const existing = all.find((entry) => entry.name === name);
    if (existing) Object.assign(existing, overrides[name]);
    else all.push(Object.assign({ name }, overrides[name]));
  });
  return zip(all);
}

const PEOPLE = [
  ["Name", "Email", "Phone", "Active", "Seats"],
  ["Acme Inc", "a@acme.example", 5550100101, true, 12],
  ["ACME", "A@acme.example", { inline: "(555) 010-0101" }, false, 1.5],
  ["Bolt & Sons <Ltd>", "b@bolt.example", "", true, null],
];

// ---- Reading ----

test("reads shared strings, inline strings, numbers and booleans from the first sheet", async () => {
  const book = await xlsx.read(makeXlsx(PEOPLE));
  assert.equal(book.ok, true);
  assert.equal(book.sheet, "Sheet1");
  assert.equal(book.sheetIndex, 0);
  assert.deepEqual(book.sheets, ["Sheet1"]);
  assert.deepEqual(book.rows, [
    ["Name", "Email", "Phone", "Active", "Seats"],
    ["Acme Inc", "a@acme.example", "5550100101", "TRUE", "12"],
    ["ACME", "A@acme.example", "(555) 010-0101", "FALSE", "1.5"],
    ["Bolt & Sons <Ltd>", "b@bolt.example", "", "TRUE"],
  ]);
});

test("the bytes can be an ArrayBuffer, as a browser's file reader gives them", async () => {
  const file = makeXlsx(PEOPLE);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  assert.equal(buffer instanceof ArrayBuffer, true);
  assert.deepEqual((await xlsx.read(buffer)).rows, (await xlsx.read(file)).rows);
  assert.deepEqual((await xlsx.read(new Uint8Array(buffer))).rows[1][0], "Acme Inc");
  for (const junk of [null, undefined, "PK\u0003\u0004", 7, {}, []]) assert.equal((await xlsx.read(junk)).ok, false);
});

test("a workbook goes down the same path as a CSV file and finds the same duplicates", async () => {
  const table = csv.fromRows((await xlsx.read(makeXlsx(PEOPLE))).rows, false);
  assert.deepEqual(table.headers, ["Name", "Email", "Phone", "Active", "Seats"]);
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[2].length, 5);
  const mapping = match.guessColumns(table.headers);
  const records = table.rows.map((row) => ({ name: row[mapping.name], email: row[mapping.email], phone: row[mapping.phone] }));
  const result = match.findDuplicates(records);
  assert.equal(result.stats.groups, 1);
  assert.equal(result.stats.strongGroups, 1);
});

test("a sheet is picked by its position, and every sheet is named for the picker", async () => {
  const file = makeXlsx([
    { name: "Notes", rows: [["About"], ["This workbook is made up."]] },
    { name: "Leads & Co", rows: PEOPLE },
    { name: "2", rows: [["Name", "Email"], ["Cog", "c@cog.example"]] },
  ]);
  const first = await xlsx.read(file);
  assert.deepEqual(first.sheets, ["Notes", "Leads & Co", "2"]);
  assert.equal(first.sheet, "Notes");
  assert.deepEqual(first.rows, [["About"], ["This workbook is made up."]]);
  const second = await xlsx.read(file, { sheetIndex: 1 });
  assert.equal(second.sheet, "Leads & Co");
  assert.equal(second.rows.length, 4);
  assert.equal((await xlsx.read(file, { sheetIndex: 2 })).rows[1][0], "Cog");
  for (const sheetIndex of [3, -1, 1.5, "x", NaN]) {
    const missing = await xlsx.read(file, { sheetIndex });
    assert.equal(missing.ok, false, String(sheetIndex));
    assert.match(missing.message, /There is no sheet .* It has 3\./);
  }
  // Two sheets may share a name. Position still tells them apart.
  const twins = makeXlsx([{ name: "Data", rows: [["Name"], ["one"]] }, { name: "Data", rows: [["Name"], ["two"]] }]);
  assert.equal((await xlsx.read(twins, { sheetIndex: 1 })).rows[1][0], "two");
});

test("blank rows are skipped, gaps are kept, and the row limit applies", async () => {
  const rows = [[], ["Name", "", "Email"], [], ["Acme", null, "a@acme.example"], ["", "", ""], ["Bolt", "x", "b@bolt.example", "past the header"]];
  const book = await xlsx.read(makeXlsx(rows));
  assert.deepEqual(book.rows, [["Name", "", "Email"], ["Acme", "", "a@acme.example"], ["Bolt", "x", "b@bolt.example"]]);
  const table = csv.fromRows(book.rows, book.truncated);
  assert.deepEqual(table.headers, ["Name", "Column 2", "Email"]);
  const limited = await xlsx.read(makeXlsx(PEOPLE), { maxRows: 2 });
  assert.equal(limited.rows.length, 3);
  assert.equal(limited.truncated, true);
  assert.equal((await xlsx.read(makeXlsx(PEOPLE), { maxRows: 3 })).truncated, false);
  assert.equal(csv.fromRows((await xlsx.read(makeXlsx([["Name"]]))).rows).message, "That file has a header row but no records.");
  assert.equal(csv.fromRows((await xlsx.read(makeXlsx([[]]))).rows).message, "That file is empty.");
});

test("other ways a spreadsheet program writes cells are read too", async () => {
  const head = '<?xml version="1.0"?>';
  const sheet =
    head +
    '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>' +
    '<x:row><x:c t="inlineStr"><x:is><x:r><x:t>Na</x:t></x:r><x:r><x:t xml:space="preserve">me </x:t></x:r></x:is></x:c><x:c t="str"><x:f>A1</x:f><x:v>Email</x:v></x:c><x:c><x:v>Big</x:v></x:c></x:row>' +
    "<x:row><x:c t='s'><x:v>0</x:v></x:c><x:c t=\"s\"><x:v>1</x:v></x:c><x:c><x:v>1.5E3</x:v></x:c></x:row>" +
    '<x:row><x:c r="A3" t="e"><x:v>#N/A</x:v></x:c><x:c r="C3" t="s"><x:v>99</x:v></x:c><x:c r="B3" t="d"><x:v>2024-01-02</x:v></x:c></x:row>' +
    "</x:sheetData></x:worksheet>";
  const strings = head + "<sst><si><t>Tom &amp; Jerry&apos;s &#233;clair &#x1F600; &lt;b&gt; &quot;q&quot;</t></si><si><r><t>a@</t></r><r><t>acme.example</t></r><rPh><t>IGNORED</t></rPh></si></sst>";
  const book = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: sheet }, "xl/sharedStrings.xml": { data: strings } }));
  assert.deepEqual(book.rows, [
    ["Name ", "Email", "Big"],
    ['Tom & Jerry\'s éclair 😀 <b> "q"', "a@acme.example", "1500"],
    ["#N/A", "2024-01-02", ""],
  ]);
  // A workbook with no shared strings part and a stored (not compressed) sheet.
  const stored = zip(
    [
      { name: "xl/workbook.xml", data: '<workbook><sheets><sheet name="Only" sheetId="1"/></sheets></workbook>', store: true },
      { name: "xl/worksheets/sheet1.xml", data: '<worksheet><sheetData><row><c t="inlineStr"><is><t>Name</t></is></c></row><row><c><v>7</v></c></row></sheetData></worksheet>', store: true },
    ],
    { comment: "made by a test" },
  );
  assert.deepEqual((await xlsx.read(stored)).rows, [["Name"], ["7"]]);
});

test("dates stored as day counts are left as numbers", async () => {
  const book = await xlsx.read(makeXlsx([["Name", "Created"], ["Acme", 45292]]));
  assert.deepEqual(book.rows[1], ["Acme", "45292"]);
});

test("text in more than one alphabet survives the trip, even split across pieces", async () => {
  // Long enough that the unpacked bytes arrive in several pieces.
  const names = [];
  for (let i = 0; i < 20000; i++) names.push(["Société Générale № " + i + " 東京 😀"]);
  const book = await xlsx.read(makeXlsx([["Name"]].concat(names)));
  assert.equal(book.rows.length, 20001);
  assert.equal(book.rows[1][0], "Société Générale № 0 東京 😀");
  assert.equal(book.rows[20000][0], "Société Générale № 19999 東京 😀");
  assert.ok(book.rows.every((row) => row[0].indexOf("\ufffd") === -1));
});

// ---- Hostile and broken files ----

test("only the five standard entities are decoded, and a DOCTYPE is refused outright", async () => {
  assert.equal(xlsx.decode("&amp;&lt;&gt;&quot;&apos;&#65;&#x42;"), "&<>\"'AB");
  assert.equal(xlsx.decode("&lol; &nbsp; &#0; &#xD800; &#99999999; &amp;lt;"), "&lol; &nbsp; &#0; &#xD800; &#99999999; &lt;");
  const head = '<?xml version="1.0"?>';
  const bomb =
    head +
    '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">]>' +
    "<sst><si><t>&lol3;</t></si></sst>";
  for (const part of ["xl/sharedStrings.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/_rels/workbook.xml.rels"]) {
    const book = await xlsx.read(makeXlsx(PEOPLE, { [part]: { data: bomb } }));
    assert.equal(book.ok, false, part);
    assert.match(book.message, /DOCTYPE or ENTITY declaration/);
  }
  const external = head + '<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><sst><si><t>&xxe;</t></si></sst>';
  assert.equal((await xlsx.read(makeXlsx(PEOPLE, { "xl/sharedStrings.xml": { data: external } }))).ok, false);
  // An entity declaration on its own, in any letter case, stored or compressed.
  const bare = head + '<!entity lol "lol"><sst><si><t>&lol;</t></si></sst>';
  assert.equal((await xlsx.read(makeXlsx(PEOPLE, { "xl/sharedStrings.xml": { data: bare } }))).ok, false);
  assert.equal((await xlsx.read(makeXlsx(PEOPLE, { "xl/sharedStrings.xml": { data: bare, store: true } }))).ok, false);
  // An entity that was never declared stays as plain text and expands to nothing.
  const undeclared = head + "<sst><si><t>&xxe; &lol3;</t></si><si><t>e</t></si></sst>";
  const rows = (await xlsx.read(makeXlsx([["Name"], ["x"]], { "xl/sharedStrings.xml": { data: undeclared } }))).rows;
  assert.deepEqual(rows, [["&xxe; &lol3;"], ["e"]]);
});

test("a file that unpacks to more than the limit is refused", async () => {
  assert.equal(xlsx.LIMITS.maxUnpackedBytes, 400 * 1024 * 1024);
  // 8 MB of the same letter packs down to a few KB.
  const big = '<worksheet><sheetData><row><c t="inlineStr"><is><t>' + "A".repeat(8 * 1024 * 1024) + "</t></is></c></row></sheetData></worksheet>";
  const file = makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: big } });
  assert.ok(file.length < 100 * 1024);
  const book = await xlsx.read(file, { limits: { maxUnpackedBytes: 1024 * 1024 } });
  assert.equal(book.ok, false);
  assert.match(book.message, /unpacks to more than 1 MB/);
  // The same file that lies about its unpacked size is still stopped.
  const lying = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: big, unpacked: 100 } }), { limits: { maxUnpackedBytes: 1024 * 1024 } });
  assert.equal(lying.ok, false);
  const lyingUnderLimit = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: big, unpacked: 100 } }));
  assert.equal(lyingUnderLimit.ok, false);
  assert.match(lyingUnderLimit.message, /damaged/);
  // A part that says it is larger than it is: also refused.
  assert.match((await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: "<worksheet/>", unpacked: 5000 } }))).message, /damaged/);
  // The limit covers all the parts together, not each on its own.
  const small = await xlsx.read(makeXlsx(PEOPLE), { limits: { maxUnpackedBytes: 600 } });
  assert.equal(small.ok, false);
  assert.match(small.message, /unpacks to more than/);
  // A stored part counts against the limit too.
  const stored = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: big, store: true } }), { limits: { maxUnpackedBytes: 1024 * 1024 } });
  assert.match(stored.message, /unpacks to more than 1 MB/);
});

test("a small file that would unpack to a huge one is stopped while it unpacks", async () => {
  // 300 MB of zeros packs to about 300 KB. The entry claims to be 100 bytes,
  // so only the count kept while unpacking can catch it.
  const packed = zlib.deflateRawSync(Buffer.alloc(300 * 1024 * 1024), { level: 9 });
  assert.ok(packed.length < 400 * 1024);
  const file = makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { raw: packed, unpacked: 100 } });
  if (global.gc) global.gc();
  const before = process.memoryUsage().arrayBuffers;
  const started = Date.now();
  const book = await xlsx.read(file);
  assert.equal(book.ok, false);
  assert.match(book.message, /damaged/);
  // Stopped after the first pieces, not after 300 MB had been unpacked.
  assert.ok(Date.now() - started < 2000, "took too long");
  assert.ok(process.memoryUsage().arrayBuffers - before < 64 * 1024 * 1024, "too much was unpacked");
  // The same part with an honest size is refused before any of it is unpacked.
  const honest = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { raw: packed, unpacked: 300 * 1024 * 1024 } }), { limits: { maxUnpackedBytes: 50 * 1024 * 1024 } });
  assert.match(honest.message, /unpacks to more than 50 MB/);
});

test("too many zip entries, too many cells, zip64, split and encrypted files are refused", async () => {
  const many = [];
  for (let i = 0; i < xlsx.LIMITS.maxEntries + 1; i++) many.push({ name: `junk/${i}.xml`, data: "", store: true });
  const crowded = await xlsx.read(zip(many));
  assert.equal(crowded.ok, false);
  assert.match(crowded.message, /has 2001 parts inside it\. The limit is 2000/);

  assert.equal(xlsx.LIMITS.maxCells, 50 * 1000 * 1000);
  const cells = await xlsx.read(makeXlsx(PEOPLE), { limits: { maxCells: 10 } });
  assert.equal(cells.ok, false);
  assert.match(cells.message, /too many cells/);

  const good = makeXlsx(PEOPLE);
  const end = good.length - 22;
  const zip64Counts = Buffer.from(good);
  zip64Counts.writeUInt16LE(0xffff, end + 8);
  zip64Counts.writeUInt16LE(0xffff, end + 10);
  const zip64Offset = Buffer.from(good);
  zip64Offset.writeUInt32LE(0xffffffff, end + 16);
  const locator = Buffer.concat([good.subarray(0, end), Buffer.from([0x50, 0x4b, 0x06, 0x07]), Buffer.alloc(16), good.subarray(end)]);
  for (const [index, bytes] of [zip64Counts, zip64Offset, locator].entries()) {
    const book = await xlsx.read(bytes);
    assert.equal(book.ok, false, String(index));
    assert.match(book.message, /zip64/, String(index));
  }
  const zip64Entry = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: "x", unpacked: 0xffffffff } }));
  assert.match(zip64Entry.message, /zip64/);

  const split = Buffer.from(good);
  split.writeUInt16LE(1, end + 4);
  assert.match((await xlsx.read(split)).message, /split across several parts/);

  for (const flags of [0x0001, 0x0040]) {
    const locked = await xlsx.read(makeXlsx(PEOPLE, { "xl/sharedStrings.xml": { data: "secret", flags } }));
    assert.equal(locked.ok, false);
    assert.match(locked.message, /password protected/);
  }
  const odd = await xlsx.read(makeXlsx(PEOPLE, { "xl/workbook.xml": { data: "x", method: 14 } }));
  assert.match(odd.message, /compressed in a way that is not supported/);
});

test("entry names and targets are only ever looked up inside the file", async () => {
  const evil = "<worksheet><sheetData><row><c t=\"inlineStr\"><is><t>Name</t></is></c></row><row><c t=\"inlineStr\"><is><t>from outside</t></is></c></row></sheetData></worksheet>";
  const escapeTargets = ["../../../outside.xml", "/etc/passwd", "..\\..\\outside.xml", "file:///etc/passwd", "https://evil.example/sheet.xml", "//evil.example/sheet.xml", "__proto__", "constructor"];
  for (const target of escapeTargets) {
    const rels = `<Relationships><Relationship Id="rId1" Target="${esc(target)}"/></Relationships>`;
    const file = makeXlsx(PEOPLE, {
      "xl/_rels/workbook.xml.rels": { data: rels },
      "../outside-entry.txt": { data: "dropped" },
      "xl/../../dropped.txt": { data: "dropped" },
    });
    const book = await xlsx.read(file);
    // The target names no entry in the zip, so the sheet is simply not found.
    assert.equal(book.ok, false, target);
    assert.match(book.message, /could not be found inside the file/);
  }
  // A relationship id that is the name of a built-in property is only a label.
  const proto = makeXlsx(PEOPLE, {
    "xl/workbook.xml": { data: '<workbook><sheets><sheet name="toString" r:id="__proto__"/></sheets></workbook>' },
    "xl/_rels/workbook.xml.rels": { data: '<Relationships><Relationship Id="__proto__" Target="worksheets/sheet1.xml"/></Relationships>' },
  });
  const read = await xlsx.read(proto);
  assert.equal(read.ok, true);
  assert.equal(read.sheet, "toString");
  assert.equal({}.Target, undefined);
  // A target that is the name of a real entry works, wherever it points inside the zip.
  const moved = makeXlsx(PEOPLE, {
    "xl/_rels/workbook.xml.rels": { data: '<Relationships><Relationship Id="rId1" Target="/odd/place.xml"/></Relationships>' },
    "odd/place.xml": { data: evil },
  });
  assert.deepEqual((await xlsx.read(moved)).rows, [["Name"], ["from outside"]]);
});

test("broken, cut short and look-alike files are refused with a clear message", async () => {
  const good = makeXlsx(PEOPLE);
  for (let length = 0; length < good.length; length += 97) {
    const book = await xlsx.read(good.subarray(0, length));
    assert.equal(book.ok, false, `cut at ${length}`);
  }
  // Every single-byte change either reads or is refused. It never throws.
  for (let at = 0; at < good.length; at += 13) {
    const bent = Buffer.from(good);
    bent[at] ^= 0xff;
    const book = await xlsx.read(bent);
    assert.equal(typeof book.ok, "boolean");
  }
  assert.match((await xlsx.read(Buffer.from("Name,Email\nA,a@a.example\n"))).message, /does not look like an \.xlsx file/);
  assert.match((await xlsx.read(zip([{ name: "hello.txt", data: "hi" }]))).message, /does not look like an \.xlsx file/);
  assert.match((await xlsx.read(zip([{ name: "xl/workbook.xml", data: "<workbook/>" }]))).message, /has no sheets/);
  const twice = zip([{ name: "xl/workbook.xml", data: "<workbook/>" }, { name: "xl/workbook.xml", data: "<workbook/>" }]);
  assert.match((await xlsx.read(twice)).message, /damaged/);
  assert.match((await xlsx.read(good.subarray(0, good.length - 40))).message, /damaged or cut short/);
  // Compressed data that is cut short, or has more after its end.
  const sheet = zlib.deflateRawSync(Buffer.from("<worksheet><sheetData/></worksheet>"));
  assert.match((await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { raw: sheet.subarray(0, sheet.length - 4), unpacked: 35 } }))).message, /damaged/);
  assert.match((await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { raw: Buffer.from("not deflate at all, just text"), unpacked: 35 } }))).message, /damaged/);

  assert.equal(xlsx.looksLikeXlsx(good), true);
  assert.equal(xlsx.looksLikeXlsx(Buffer.from("Name,Email")), false);
  const old = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]);
  assert.equal(xlsx.looksLikeOldWorkbook(old), true);
  assert.equal(xlsx.looksLikeOldWorkbook(good), false);
  assert.equal((await xlsx.read(old)).ok, false);
});

test("text built to make the reader slow does not", async () => {
  const open = "<row><c><v>".repeat(200000);
  const started = Date.now();
  const book = await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: "<worksheet><sheetData>" + open } }));
  const tags = "<row ".repeat(200000) + "<c ".repeat(200000) + "<si".repeat(200000);
  await xlsx.read(makeXlsx(PEOPLE, { "xl/worksheets/sheet1.xml": { data: tags }, "xl/sharedStrings.xml": { data: "<sst>" + "<si><t>".repeat(200000) } }));
  assert.equal(book.ok, true);
  assert.deepEqual(book.rows, []);
  assert.ok(Date.now() - started < 5000, "took too long");
});

test("cells from a workbook are made safe in a download like any other input", async () => {
  const book = await xlsx.read(makeXlsx([["Name", "Email"], ['=HYPERLINK("http://evil.example")', "a@acme.example"], ["@SUM(A1)", "+cmd|' /C calc'!A0"]]));
  const table = csv.fromRows(book.rows, false);
  const saved = csv.parse(csv.serialize([table.headers].concat(table.rows)));
  saved.rows.forEach((row) => row.forEach((cell) => assert.doesNotMatch(cell, /^[=+\-@\t\r]/)));
  assert.equal(saved.rows[0][0], "'=HYPERLINK(\"http://evil.example\")");
});

test("a 200,000 row workbook is read in good time, and gives way to the page as it goes", async (t) => {
  const rows = [["Account ID", "Account Name", "Website", "Phone", "Email", "Street", "City", "Postal Code"]];
  for (let i = 0; i < 200000; i++) {
    rows.push(["A-" + i, "Company " + i, "site" + i + ".example", "555-010-" + String(i % 10000).padStart(4, "0"), "team@site" + i + ".example", i + " Main Street", "Tampa", "33602"]);
  }
  const file = makeXlsx(rows);
  let pauses = 0;
  let longest = 0;
  let last = Date.now();
  // A timer that keeps firing shows the reader is not holding the thread.
  const timer = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 10);
  const started = Date.now();
  const book = await xlsx.read(file, { maxRows: 200000, progress: () => pauses++ });
  clearInterval(timer);
  t.diagnostic(`${file.length} bytes read in ${Date.now() - started} ms, longest hold ${longest} ms, ${pauses} pauses`);
  assert.equal(book.ok, true);
  assert.equal(book.rows.length, 200001);
  assert.equal(book.truncated, false);
  assert.deepEqual(book.rows[200000], ["A-199999", "Company 199999", "site199999.example", "555-010-9999", "team@site199999.example", "199999 Main Street", "Tampa", "33602"]);
  assert.ok(Date.now() - started < 30000, "took too long");
  assert.ok(pauses > 5, "never gave way");
  assert.ok(longest < 3000, "held the thread for " + longest + " ms");
});
