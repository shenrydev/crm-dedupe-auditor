// The column mapping of the merged records file: the name each of the file's
// columns is saved under, the order they are saved in, and whether the audit
// columns are left out. No dependencies. Works in the browser and in Node.
// Pure logic: it takes values and returns values or text.
//
// A mapping read from a file is treated as hostile. Only its column names,
// its order and one yes or no are taken from it, each checked and cut to size.

(function (root) {
  "use strict";

  // The columns the page adds in front of the file's own columns.
  var AUDIT = ["Group", "Match", "Decision", "Kept row", "Merged rows", "Fields filled from other rows", "Conflicting fields", "Fields chosen by a keep rule"];
  // The longest a column name may be, the most columns a mapping file may
  // list, and the longest a mapping file may be.
  var MAX_NAME = 200;
  var MAX_COLUMNS = 20000;
  var MAX_TEXT = 2 * 1024 * 1024;
  var TOOL = "crm-dedupe-auditor";
  var KIND = "merged-records-columns";
  var VERSION = 1;

  // A name as it may stand in a header row: characters that can hide or
  // reorder text become spaces, and it is trimmed and cut to size.
  function cleanName(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ")
      .trim()
      .slice(0, MAX_NAME);
  }

  // How a header is looked up: capitals and outer spaces are ignored.
  function lookup(header) {
    return String(header === null || header === undefined ? "" : header)
      .trim()
      .toLowerCase();
  }

  // The mapping a file starts with: every column under its own name, in the
  // file's order, with the audit columns kept.
  // Returns { dropAudit, columns: [{ source, name }] }. source is the
  // column's position in the file. name is "" while the column keeps the
  // name it has in the file. The order of columns is the order saved.
  function create(headers) {
    return {
      dropAudit: false,
      columns: headers.map(function (header, index) {
        return { source: index, name: "" };
      }),
    };
  }

  function copy(mapping) {
    return {
      dropAudit: Boolean(mapping.dropAudit),
      columns: mapping.columns.map(function (column) {
        return { source: column.source, name: column.name };
      }),
    };
  }

  // Moves the column at one position up (-1) or down (1). A move off either
  // end changes nothing. Returns a new mapping.
  function move(mapping, position, delta) {
    var next = copy(mapping);
    var to = position + delta;
    if (!Number.isInteger(position) || !Number.isInteger(to)) return next;
    if (position < 0 || to < 0 || position >= next.columns.length || to >= next.columns.length) return next;
    var held = next.columns[position];
    next.columns[position] = next.columns[to];
    next.columns[to] = held;
    return next;
  }

  // Gives the column at one position a new name. A blank name, or the name
  // the column has in the file, puts it back to its own name.
  // headers: the file's column names. Returns a new mapping.
  function rename(mapping, position, name, headers) {
    var next = copy(mapping);
    var column = next.columns[position];
    if (!column) return next;
    var cleaned = cleanName(name);
    column.name = cleaned === String(headers[column.source]) ? "" : cleaned;
    return next;
  }

  function dropAudit(mapping, drop) {
    var next = copy(mapping);
    next.dropAudit = Boolean(drop);
    return next;
  }

  // The name a column is saved under.
  function nameOf(column, headers) {
    return column.name !== "" ? column.name : headers[column.source];
  }

  // What the mapping changes, for a line of text on the page.
  // Returns { renamed, moved, dropAudit, repeated }.
  //   renamed: how many columns are saved under another name
  //   moved: how many columns are not where they are in the file
  //   repeated: the names more than one saved column would have, each once.
  //     The audit columns count when they are kept. Capitals are ignored.
  function describe(mapping, headers) {
    var renamed = 0;
    var moved = 0;
    var seen = new Map();
    var repeated = [];
    function note(name) {
      var key = lookup(name);
      var times = (seen.get(key) || 0) + 1;
      seen.set(key, times);
      if (times === 2) repeated.push(String(name));
    }
    if (!mapping.dropAudit) AUDIT.forEach(note);
    mapping.columns.forEach(function (column, position) {
      if (column.name !== "") renamed++;
      if (column.source !== position) moved++;
      note(nameOf(column, headers));
    });
    return { renamed: renamed, moved: moved, dropAudit: Boolean(mapping.dropAudit), repeated: repeated };
  }

  // The merged records table as the mapping saves it.
  // table: the header row, then one row for each group. Every row holds the
  //   audit cells first and then one cell for each column of the file.
  // headers: the file's column names.
  // Returns a new table. With the mapping a file starts with, it holds the
  // same cells in the same order as the table given.
  function apply(mapping, table, headers) {
    var lead = mapping.dropAudit ? 0 : AUDIT.length;
    return table.map(function (row, index) {
      var out = row.slice(0, lead);
      mapping.columns.forEach(function (column) {
        out.push(index === 0 ? nameOf(column, headers) : row[AUDIT.length + column.source]);
      });
      return out;
    });
  }

  // The mapping as the text of a small JSON file. A column is written by the
  // name it has in the file, not by its position, so the mapping can be
  // loaded for another export with the same columns in another order.
  function serialize(mapping, headers) {
    return (
      JSON.stringify(
        {
          tool: TOOL,
          kind: KIND,
          version: VERSION,
          dropAuditColumns: Boolean(mapping.dropAudit),
          columns: mapping.columns.map(function (column) {
            return { from: String(headers[column.source]), to: String(nameOf(column, headers)) };
          }),
        },
        null,
        2,
      ) + "\n"
    );
  }

  // Reads a mapping file for the file on screen.
  // text: the text of the JSON file. headers: the file's column names.
  // Returns { ok: false, message } or
  //   { ok, mapping, matched, unknown, added, skipped }.
  //   matched: how many entries were put on a column of this file
  //   unknown: how many entries name a column this file does not have
  //   added: how many columns of this file the mapping does not list. They
  //     follow the listed ones, in the file's order, under their own names.
  //   skipped: how many entries could not be read at all
  // An entry is matched to a column by its "from" name, capitals and outer
  // spaces ignored. When a name is used more than once, the first entry goes
  // to the first column of that name, the second to the second.
  function parse(text, headers) {
    var bad = { ok: false, message: "That is not a column mapping saved from this page. Load a JSON file saved with \"Save column mapping\"." };
    if (typeof text !== "string" || text.length > MAX_TEXT) return { ok: false, message: "That file is too large to be a column mapping." };
    var data;
    try {
      data = JSON.parse(text.replace(/^\ufeff/, ""));
    } catch (error) {
      return bad;
    }
    if (data === null || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.columns)) return bad;
    if (data.kind !== undefined && data.kind !== KIND) return bad;
    if (data.version !== undefined && data.version !== VERSION) {
      return { ok: false, message: "That column mapping was saved in a format this page does not read." };
    }
    if (data.columns.length > MAX_COLUMNS) return { ok: false, message: "That column mapping lists too many columns." };

    var free = new Map();
    headers.forEach(function (header, index) {
      var key = lookup(header);
      if (!free.has(key)) free.set(key, []);
      free.get(key).push(index);
    });
    var columns = [];
    var unknown = 0;
    var skipped = 0;
    data.columns.forEach(function (entry) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry) || typeof entry.from !== "string") {
        skipped++;
        return;
      }
      var left = free.get(lookup(entry.from));
      if (!left || left.length === 0) {
        unknown++;
        return;
      }
      var source = left.shift();
      var name = typeof entry.to === "string" ? cleanName(entry.to) : "";
      columns.push({ source: source, name: name === String(headers[source]) ? "" : name });
    });
    var matched = columns.length;
    var listed = new Set(
      columns.map(function (column) {
        return column.source;
      }),
    );
    headers.forEach(function (header, index) {
      if (!listed.has(index)) columns.push({ source: index, name: "" });
    });
    return {
      ok: true,
      mapping: { dropAudit: data.dropAuditColumns === true, columns: columns },
      matched: matched,
      unknown: unknown,
      added: columns.length - matched,
      skipped: skipped,
    };
  }

  var api = {
    create: create,
    move: move,
    rename: rename,
    dropAudit: dropAudit,
    nameOf: nameOf,
    describe: describe,
    apply: apply,
    serialize: serialize,
    parse: parse,
    cleanName: cleanName,
    AUDIT: AUDIT,
    MAX_NAME: MAX_NAME,
    MAX_COLUMNS: MAX_COLUMNS,
    MAX_TEXT: MAX_TEXT,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeOutmap = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
