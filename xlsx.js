// Reads the rows of one sheet from an .xlsx file. No dependencies. Works in the
// browser and in Node 20 or newer. The compressed parts of the file are
// unpacked in memory with the built-in DecompressionStream, which is why
// reading is asynchronous: read() returns a promise.
//
// An .xlsx file is a zip of XML files. A spreadsheet someone sends you is
// untrusted, so this reader is deliberately small and strict:
//   - it takes bytes and returns rows. It has no way to open, create, send or
//     save anything.
//   - names inside the zip are only ever compared as text. They are never
//     used as paths or addresses.
//   - it unpacks only the few parts it needs, each into memory, and counts
//     the bytes as they come out. A file that would unpack to more than a
//     fixed size is stopped part way and refused.
//   - zip64 files, split archives and encrypted files are refused.
//   - any XML part with a DOCTYPE or an entity declaration is refused, and
//     only the five standard XML entities and numbered characters are decoded.
//     Nothing can expand into more text than was written.
//   - formulas are not calculated and macros are never touched.

(function (root) {
  "use strict";

  var LIMITS = Object.freeze({
    // The most zip entries a workbook may have.
    maxEntries: 2000,
    // The most this reader will unpack from one workbook, across all the parts it reads.
    maxUnpackedBytes: 400 * 1024 * 1024,
    // The most cells (rows times columns) it will hold.
    maxCells: 50 * 1000 * 1000,
    // The widest sheet the format allows.
    maxColumns: 16384,
  });

  // Compressed bytes are fed in pieces this small, and the unpacked size is
  // checked after each one. The format packs at most about a thousand to one,
  // so no single piece can unpack to more than a few megabytes.
  var SLICE = 4096;

  // An error whose message is safe to show. Anything else is a bug.
  function XlsxError(message) {
    this.message = message;
  }

  var NOT_XLSX = "That does not look like an .xlsx file. Save it again as .xlsx or CSV and try again.";
  var DAMAGED = "That .xlsx file is damaged or cut short. Save it again from your spreadsheet program and try again.";
  var ZIP64 = "That .xlsx file uses the zip64 format for very large files, which is not supported. Save the sheet as CSV instead.";
  var ENCRYPTED = "That .xlsx file is password protected. Remove the password, or save the sheet as CSV.";
  var NO_UNPACKER = "This browser cannot unpack .xlsx files. Use a current browser, or save the sheet as CSV.";

  // Reading past the end of a short or broken file is refused, never guessed at.
  function u16(bytes, at) {
    if (at < 0 || at + 2 > bytes.length) throw new XlsxError(DAMAGED);
    return bytes[at] | (bytes[at + 1] << 8);
  }

  function u32(bytes, at) {
    if (at < 0 || at + 4 > bytes.length) throw new XlsxError(DAMAGED);
    return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
  }

  // True when the bytes start like a zip file, which is what an .xlsx is.
  function looksLikeXlsx(bytes) {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  }

  // Old .xls files and password protected workbooks share this other container format.
  function looksLikeOldWorkbook(bytes) {
    var start = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    return (
      bytes.length >= 8 &&
      start.every(function (byte, index) {
        return bytes[index] === byte;
      })
    );
  }

  // Reads the zip's list of entries. Returns a Map from entry name to where its
  // data is. Nothing is unpacked here.
  function readDirectory(bytes, limits) {
    // The directory sits at the end of the file, after an optional comment.
    var end = -1;
    var lowest = Math.max(0, bytes.length - 22 - 0xffff);
    for (var seek = bytes.length - 22; seek >= lowest; seek--) {
      if (u32(bytes, seek) === 0x06054b50 && seek + 22 + u16(bytes, seek + 20) === bytes.length) {
        end = seek;
        break;
      }
    }
    if (end === -1) throw new XlsxError(DAMAGED);
    if (end >= 20 && u32(bytes, end - 20) === 0x07064b50) throw new XlsxError(ZIP64);
    var disk = u16(bytes, end + 4);
    var startDisk = u16(bytes, end + 6);
    var onDisk = u16(bytes, end + 8);
    var total = u16(bytes, end + 10);
    var size = u32(bytes, end + 12);
    var offset = u32(bytes, end + 16);
    if (total === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new XlsxError(ZIP64);
    if (disk !== 0 || startDisk !== 0 || onDisk !== total) throw new XlsxError("That .xlsx file is split across several parts, which is not supported.");
    if (total > limits.maxEntries) {
      throw new XlsxError("That .xlsx file has " + total + " parts inside it. The limit is " + limits.maxEntries + ". Save the sheet as CSV instead.");
    }
    if (offset + size > end) throw new XlsxError(DAMAGED);

    var decoder = new TextDecoder("utf-8");
    var entries = new Map();
    var at = offset;
    for (var i = 0; i < total; i++) {
      if (at + 46 > end || u32(bytes, at) !== 0x02014b50) throw new XlsxError(DAMAGED);
      var flags = u16(bytes, at + 8);
      var method = u16(bytes, at + 10);
      var packed = u32(bytes, at + 20);
      var unpacked = u32(bytes, at + 24);
      var nameLength = u16(bytes, at + 28);
      var extraLength = u16(bytes, at + 30);
      var commentLength = u16(bytes, at + 32);
      var local = u32(bytes, at + 42);
      if (at + 46 + nameLength + extraLength + commentLength > end) throw new XlsxError(DAMAGED);
      if (flags & 0x0041) throw new XlsxError(ENCRYPTED);
      if (packed === 0xffffffff || unpacked === 0xffffffff || local === 0xffffffff) throw new XlsxError(ZIP64);
      // The name is kept as text to look parts up by. It is never used as a path.
      var name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      // If a name appears twice, which copy a reader takes is ambiguous. Refuse.
      if (entries.has(name)) throw new XlsxError(DAMAGED);
      entries.set(name, { method: method, packed: packed, unpacked: unpacked, local: local });
      at += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  }

  function ignore() {}

  // Unpacks one compressed entry to text. allowed is the most bytes that may
  // come out. The count is kept while the bytes arrive, so a small part built
  // to unpack to a huge one is stopped early instead of filling the memory.
  // Returns { text, size }, or { over: true } when it was stopped.
  async function inflate(packed, allowed) {
    if (typeof DecompressionStream === "undefined") throw new XlsxError(NO_UNPACKER);
    var stream = new DecompressionStream("deflate-raw");
    var writer = stream.writable.getWriter();
    var reader = stream.readable.getReader();
    var stopped = false;
    // Each piece is only handed over once the one before it has been taken
    // out the other side, so the unpacked bytes never pile up unseen.
    var feeding = (async function () {
      for (var at = 0; at < packed.length && !stopped; at += SLICE) {
        await writer.write(packed.subarray(at, Math.min(packed.length, at + SLICE)));
      }
      if (!stopped) await writer.close();
    })();
    feeding.catch(ignore);

    var decoder = new TextDecoder("utf-8");
    var text = "";
    var size = 0;
    try {
      for (;;) {
        var step = await reader.read();
        if (step.done) break;
        size += step.value.length;
        if (size > allowed) {
          stopped = true;
          break;
        }
        text += decoder.decode(step.value, { stream: true });
      }
      if (!stopped) await feeding;
    } catch (error) {
      if (error instanceof XlsxError) throw error;
      // The stream refuses data that is not a whole, valid compressed part.
      throw new XlsxError(DAMAGED);
    }
    if (stopped) {
      reader.cancel().catch(ignore);
      writer.abort().catch(ignore);
      return { over: true };
    }
    return { text: text + decoder.decode(), size: size };
  }

  // Unpacks one entry into memory and returns it as text, or null when the
  // workbook has no such entry. budget.left is how many more bytes may be
  // unpacked from this workbook.
  async function readPart(bytes, entries, name, budget) {
    var entry = entries.get(name);
    if (!entry) return null;
    var local = entry.local;
    if (u32(bytes, local) !== 0x04034b50) throw new XlsxError(DAMAGED);
    if (u16(bytes, local + 6) & 0x0041) throw new XlsxError(ENCRYPTED);
    var start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    if (start + entry.packed > bytes.length) throw new XlsxError(DAMAGED);
    var tooBig = new XlsxError(
      "That .xlsx file unpacks to more than " + Math.round(budget.max / (1024 * 1024)) + " MB. Save the sheet as CSV and split it if it is still too large.",
    );
    if (entry.unpacked > budget.left) throw tooBig;
    var packed = bytes.subarray(start, start + entry.packed);
    var text;
    var size;
    if (entry.method === 0) {
      size = packed.length;
      if (size > budget.left) throw tooBig;
      text = new TextDecoder("utf-8").decode(packed);
    } else if (entry.method === 8) {
      // The size the part claims was checked against the budget above. It is
      // stopped as it happens if it unpacks to more than it claims.
      var result = await inflate(packed, entry.unpacked);
      if (result.over) throw new XlsxError(DAMAGED);
      text = result.text;
      size = result.size;
    } else {
      throw new XlsxError("That .xlsx file is compressed in a way that is not supported. Save it again from your spreadsheet program.");
    }
    if (size !== entry.unpacked) throw new XlsxError(DAMAGED);
    budget.left -= size;
    // No DOCTYPE and no entity declarations, ever. This is what makes entity
    // expansion attacks impossible: there is nothing to expand.
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
      throw new XlsxError("That .xlsx file contains a DOCTYPE or ENTITY declaration, which a real spreadsheet never does. It was not read.");
    }
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  }

  // Decodes the five standard XML entities and numbered characters. Any other
  // "&name;" is left exactly as written.
  function decode(text) {
    if (text.indexOf("&") === -1) return text;
    return text.replace(/&(amp|lt|gt|quot|apos|#[0-9]{1,7}|#x[0-9a-fA-F]{1,6});/g, function (whole, name) {
      if (name === "amp") return "&";
      if (name === "lt") return "<";
      if (name === "gt") return ">";
      if (name === "quot") return '"';
      if (name === "apos") return "'";
      var code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!(code > 0 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) return whole;
      return String.fromCodePoint(code);
    });
  }

  // The attributes of one tag as a plain lookup. No prototype, so an attribute
  // name can never reach a built-in property.
  function attributes(text) {
    var found = Object.create(null);
    var pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var match;
    while ((match = pattern.exec(text)) !== null) found[match[1]] = decode(match[2] !== undefined ? match[2] : match[3]);
    return found;
  }

  // Steps through every <name ...>body</name> and <name .../> in a piece of
  // XML, in order. Each call returns { attrs, body } for the next one, or null
  // at the end. body is undefined for an empty tag.
  //
  // This is written to take time in proportion to the size of the text, even
  // for text built to be slow: an opening tag never runs past the next "<", and
  // a tag with no closing tag ends the walk instead of being retried.
  function elements(xml, name) {
    var open = new RegExp("<((?:\\w+:)?)" + name + "\\b([^<>]*)>", "g");
    var finished = false;
    return function () {
      if (finished) return null;
      var match = open.exec(xml);
      if (match === null) {
        finished = true;
        return null;
      }
      var attrs = match[2];
      if (attrs.endsWith("/")) return { attrs: attrs.slice(0, -1), body: undefined };
      var close = "</" + match[1] + name + ">";
      var end = xml.indexOf(close, open.lastIndex);
      if (end === -1) {
        finished = true;
        return null;
      }
      var body = xml.slice(open.lastIndex, end);
      open.lastIndex = end + close.length;
      return { attrs: attrs, body: body };
    };
  }

  // Calls visit(attrs, body) for each element. Returning false stops the walk.
  function eachElement(xml, name, visit) {
    var next = elements(xml, name);
    var element;
    while ((element = next()) !== null) {
      if (visit(element.attrs, element.body) === false) return;
    }
  }

  // All the text inside one string item: every <t> joined, leaving out the
  // phonetic guide some languages add.
  function textOf(xml) {
    var body = xml;
    if (xml.indexOf("rPh") !== -1) {
      body = "";
      var from = 0;
      var open = /<(?:\w+:)?rPh\b/g;
      var match;
      while ((match = open.exec(xml)) !== null) {
        var end = xml.indexOf("rPh>", open.lastIndex);
        body += xml.slice(from, match.index);
        from = end === -1 ? xml.length : end + 4;
        if (end === -1) break;
        open.lastIndex = from;
      }
      body += xml.slice(from);
    }
    var text = "";
    eachElement(body, "t", function (attrs, inner) {
      if (inner !== undefined) text += inner;
    });
    return decode(text);
  }

  // A long job stops for a moment every so often, so the page it runs in can
  // still draw and take clicks. Returns a function to call after each step:
  // it gives back a promise when it is time to stop, and null otherwise.
  function breather(progress) {
    var steps = 0;
    var last = Date.now();
    return function (done) {
      if (++steps % 256 !== 0 || Date.now() - last < 40) return null;
      if (progress) progress(done);
      return new Promise(function (resolve) {
        setTimeout(function () {
          last = Date.now();
          resolve();
        }, 0);
      });
    };
  }

  async function sharedStrings(xml, breathe) {
    var strings = [];
    if (xml === null) return strings;
    var next = elements(xml, "si");
    var element;
    while ((element = next()) !== null) {
      strings.push(element.body === undefined ? "" : textOf(element.body));
      var wait = breathe(0);
      if (wait) await wait;
    }
    return strings;
  }

  // "A" is 0, "Z" is 25, "AA" is 26. Returns -1 when the reference has no letters.
  function columnOf(reference) {
    var column = 0;
    var letters = 0;
    for (var i = 0; i < reference.length; i++) {
      var code = reference.charCodeAt(i) & ~0x20;
      if (code < 65 || code > 90) break;
      column = column * 26 + (code - 64);
      letters++;
    }
    return letters === 0 ? -1 : column - 1;
  }

  // The sheets of a workbook, in tab order: [{ name, part }].
  // part is the name of the zip entry that holds the sheet.
  async function listSheets(bytes, entries, budget) {
    var workbook = await readPart(bytes, entries, "xl/workbook.xml", budget);
    if (workbook === null) throw new XlsxError(NOT_XLSX);
    var targets = Object.create(null);
    var rels = await readPart(bytes, entries, "xl/_rels/workbook.xml.rels", budget);
    if (rels !== null) {
      eachElement(rels, "Relationship", function (text) {
        var attrs = attributes(text);
        if (attrs.Id !== undefined && attrs.Target !== undefined) targets[attrs.Id] = attrs.Target;
      });
    }
    var sheets = [];
    eachElement(workbook, "sheet", function (text) {
      var attrs = attributes(text);
      var target = targets[attrs["r:id"]];
      // A target is turned into an entry name by plain text rules. It is only
      // ever looked up in the list of entries, so "../" leads nowhere.
      var part = "xl/worksheets/sheet" + (sheets.length + 1) + ".xml";
      if (typeof target === "string" && target !== "") part = target[0] === "/" ? target.slice(1) : "xl/" + target;
      sheets.push({ name: attrs.name === undefined ? "Sheet " + (sheets.length + 1) : attrs.name, part: part });
    });
    if (sheets.length === 0) throw new XlsxError("That .xlsx file has no sheets.");
    return sheets;
  }

  // What one cell holds, as text.
  function cellValue(type, body, strings) {
    if (type === "inlineStr") return textOf(body);
    var inner;
    eachElement(body, "v", function (attrs, text) {
      inner = text === undefined ? "" : text;
      return false;
    });
    if (inner === undefined) return type === undefined || type === "n" ? "" : textOf(body);
    var raw = decode(inner);
    if (type === "s") {
      var index = Number(raw);
      return Number.isInteger(index) && index >= 0 && index < strings.length ? strings[index] : "";
    }
    if (type === "b") return raw.trim() === "1" ? "TRUE" : "FALSE";
    if (type === undefined || type === "n") {
      // "1.5E3" is written as 1500. Dates are stored as day counts and stay numbers.
      var number = Number(raw);
      return raw.trim() !== "" && Number.isFinite(number) ? String(number) : raw;
    }
    return raw;
  }

  // The cells of one <row>, or null for a blank row. width is the header
  // row's width, or -1 while the header row has not been seen.
  function readRow(rowBody, width, strings, limits) {
    var row = [];
    var blank = true;
    var next = 0;
    eachElement(rowBody, "c", function (cellAttrs, cellBody) {
      var attrs = attributes(cellAttrs);
      var column = attrs.r === undefined ? -1 : columnOf(attrs.r);
      if (column === -1) column = next;
      next = column + 1;
      // Cells past the header row's last column are not part of the table.
      if (column >= limits.maxColumns || (width !== -1 && column >= width)) return;
      var value = cellBody === undefined ? "" : cellValue(attrs.t, cellBody, strings);
      while (row.length < column) row.push("");
      row[column] = value;
      if (blank && value.trim() !== "") blank = false;
    });
    return blank ? null : row;
  }

  // bytes: the whole .xlsx file, as a Uint8Array or an ArrayBuffer.
  // options.sheetIndex: which sheet, counting from 0. The first when left out.
  // options.maxRows: how many data rows to read, not counting the header row.
  // options.progress(rows): called now and then with the rows read so far.
  // Returns a promise of { ok, rows, truncated, sheet, sheetIndex, sheets } or
  // { ok: false, message }. The promise never rejects for a bad file.
  // rows[0] is the header row. Blank rows are left out, as they are for CSV.
  // sheets is the name of every sheet, in tab order.
  async function read(bytes, options) {
    var limits = Object.assign({}, LIMITS, (options && options.limits) || {});
    var maxRows = (options && options.maxRows) || 1000000;
    try {
      if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
      if (!(bytes instanceof Uint8Array) || !looksLikeXlsx(bytes)) throw new XlsxError(NOT_XLSX);
      var entries = readDirectory(bytes, limits);
      var budget = { left: limits.maxUnpackedBytes, max: limits.maxUnpackedBytes };
      var sheets = await listSheets(bytes, entries, budget);
      var sheetIndex = options && options.sheetIndex !== undefined ? Number(options.sheetIndex) : 0;
      if (!Number.isInteger(sheetIndex) || sheetIndex < 0 || sheetIndex >= sheets.length) {
        throw new XlsxError("There is no sheet " + (sheetIndex + 1) + " in that file. It has " + sheets.length + ".");
      }
      var chosen = sheets[sheetIndex];
      var breathe = breather(options && options.progress);
      var strings = await sharedStrings(await readPart(bytes, entries, "xl/sharedStrings.xml", budget), breathe);
      var xml = await readPart(bytes, entries, chosen.part, budget);
      if (xml === null) throw new XlsxError('The sheet "' + chosen.name + '" could not be found inside the file.');

      var rows = [];
      var width = -1;
      var truncated = false;
      var next = elements(xml, "row");
      var element;
      while ((element = next()) !== null) {
        if (element.body === undefined) continue;
        var row = readRow(element.body, width, strings, limits);
        if (row !== null) {
          if (width === -1) width = row.length;
          if (rows.length > maxRows) {
            truncated = true;
            break;
          }
          rows.push(row);
          if (rows.length * width > limits.maxCells) {
            throw new XlsxError("That sheet has too many cells to read. Save it as CSV and split it.");
          }
        }
        var wait = breathe(rows.length);
        if (wait) await wait;
      }
      return {
        ok: true,
        rows: rows,
        truncated: truncated,
        sheet: chosen.name,
        sheetIndex: sheetIndex,
        sheets: sheets.map(function (sheet) {
          return sheet.name;
        }),
      };
    } catch (error) {
      if (error instanceof XlsxError) return { ok: false, message: error.message };
      // A part too large for this device to hold as one piece of text.
      if (error instanceof RangeError) return { ok: false, message: "That .xlsx file is too large to read here. Save the sheet as CSV and split it." };
      throw error;
    }
  }

  var api = { read: read, looksLikeXlsx: looksLikeXlsx, looksLikeOldWorkbook: looksLikeOldWorkbook, decode: decode, LIMITS: LIMITS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeXlsx = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
