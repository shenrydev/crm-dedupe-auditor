// Works out the single record a merge would produce. No dependencies.
// Works in the browser and in Node.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // How values are cleaned before they are compared, for each kind of column.
  var CLEANERS = {
    name: match.normalizeName,
    company: match.normalizeName,
    website: match.normalizeDomain,
    email: match.normalizeEmail,
    phone: match.normalizePhone,
    firstName: match.normalizePersonName,
    lastName: match.normalizePersonName,
    address: match.normalizeAddress,
    city: match.normalizePersonName,
    postal: match.normalizePostal,
  };

  function text(value) {
    return value === null || value === undefined ? "" : String(value).trim();
  }

  // Two values with the same key are the same value written two ways.
  // "(555) 010-0101" and "555.010.0101" share a key in a phone column.
  // Other columns ignore capitals and extra spaces and nothing else.
  function compareKey(kind, value) {
    var cleaned = CLEANERS[kind] ? CLEANERS[kind](value) : "";
    return cleaned !== "" ? "clean:" + cleaned : "plain:" + value.toLowerCase().replace(/\s+/g, " ");
  }

  // Finds the columns that are expected to differ between duplicates: a record
  // ID, a created date, anything where nearly every value in the file is its
  // own. Listing those as conflicts in every group would bury the real ones.
  //
  // rows: the file's rows, each an array of cells. columnCount: how many columns.
  // options.minRecords: a column needs this many real values before it is
  //   judged. Default 20. A small file says too little.
  // options.share: the share of real values that must be distinct. Default 0.95.
  // options.skip: column positions that are never picked, such as the columns
  //   matched on. A conflict in a name or an email is the kind worth seeing.
  // Blank cells and placeholders are not counted. Capitals and extra spaces
  // are ignored. Returns the column positions, lowest first.
  function expectedToDiffer(rows, columnCount, options) {
    var minRecords = (options && options.minRecords) || 20;
    var share = (options && options.share) || 0.95;
    var skip = new Set((options && options.skip) || []);
    var found = [];
    if (rows.length < minRecords) return found;
    // Once this many repeats are seen, the column cannot reach the share.
    var maxRepeats = Math.floor(rows.length * (1 - share));
    for (var column = 0; column < columnCount; column++) {
      if (skip.has(column)) continue;
      var seen = new Set();
      var real = 0;
      for (var i = 0; i < rows.length && real - seen.size <= maxRepeats; i++) {
        var value = text(rows[i][column]);
        if (match.isPlaceholder(value)) continue;
        real++;
        seen.add(value.toLowerCase().replace(/\s+/g, " "));
      }
      if (real >= minRecords && seen.size >= real * share) found.push(column);
    }
    return found;
  }

  // The full list of columns left out of conflicts.
  // found: the columns expectedToDiffer picked.
  // always: columns left out whatever their values are, such as the date
  //   column used to pick the record to keep. Positions below 0 are ignored.
  // choices: a Map from column position to true (leave it out) or false (put
  //   it back). What a person ticked wins over everything else.
  // Returns the column positions, lowest first.
  function leftOut(found, always, choices) {
    var columns = new Set(found);
    (always || []).forEach(function (column) {
      if (column >= 0) columns.add(column);
    });
    if (choices) {
      choices.forEach(function (out, column) {
        if (out) columns.add(column);
        else columns.delete(column);
      });
    }
    return Array.from(columns).sort(function (a, b) {
      return a - b;
    });
  }

  // rows: the file's rows, each an array of cells.
  // members: the row positions in one duplicate group.
  // keeper: the row position of the record to keep.
  // mapping: { name, website, email, phone, ... } column positions, or -1 for
  //   unused. Values in these columns are compared after cleaning.
  // options.ignore: column positions that are expected to differ, such as a
  //   record ID. A difference there is never a conflict. It is still listed.
  //
  // The merged record starts as the keeper. Each cell that is empty or a
  // placeholder is filled from the first other record, in file order, that has
  // a real value. Where another record holds a different real value, the field
  // is a conflict and the merged record keeps the value it already has.
  //
  // Returns { keeper, values, fields, filled, conflicts, expected }.
  //   values: the merged cells, one per column.
  //   fields: one entry per column:
  //     { value, source, from, conflict, expected, others }
  //     source: "keeper", "filled" (taken from another row), or "empty".
  //     from: the row position the value came from, or -1 when empty.
  //     others: [{ row, value }] the different values, one entry per value.
  //     expected: true when the values differ in a column that is expected to.
  //   filled, conflicts and expected: how many fields were filled, are in
  //   conflict, or differ as expected.
  function mergeGroup(rows, members, keeper, mapping, options) {
    var ignore = new Set((options && options.ignore) || []);
    var kindByColumn = {};
    Object.keys(mapping || {}).forEach(function (kind) {
      if (mapping[kind] >= 0) kindByColumn[mapping[kind]] = kind;
    });

    var filled = 0;
    var conflicts = 0;
    var expected = 0;
    var fields = rows[keeper].map(function (cell, column) {
      var kind = kindByColumn[column] || "";
      var field = { value: cell, source: "keeper", from: keeper, conflict: false, expected: false, others: [] };
      var seen = new Set();
      var kept = text(cell);
      if (match.isPlaceholder(kept)) {
        field.source = "empty";
        field.from = -1;
      } else seen.add(compareKey(kind, kept));

      members.forEach(function (member) {
        if (member === keeper) return;
        var value = text(rows[member][column]);
        if (match.isPlaceholder(value)) return;
        var key = compareKey(kind, value);
        if (field.source === "empty") {
          field.value = rows[member][column];
          field.source = "filled";
          field.from = member;
          seen.add(key);
          return;
        }
        if (seen.has(key)) return;
        seen.add(key);
        field.others.push({ row: member, value: value });
      });

      field.expected = field.others.length > 0 && ignore.has(column);
      field.conflict = field.others.length > 0 && !field.expected;
      if (field.source === "filled") filled++;
      if (field.conflict) conflicts++;
      if (field.expected) expected++;
      return field;
    });

    return {
      keeper: keeper,
      values: fields.map(function (field) {
        return field.value;
      }),
      fields: fields,
      filled: filled,
      conflicts: conflicts,
      expected: expected,
    };
  }

  var api = { mergeGroup: mergeGroup, expectedToDiffer: expectedToDiffer, leftOut: leftOut };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
