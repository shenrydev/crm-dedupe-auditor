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

  // rows: the file's rows, each an array of cells.
  // members: the row positions in one duplicate group.
  // keeper: the row position of the record to keep.
  // mapping: { name, website, email, phone, ... } column positions, or -1 for
  //   unused. Values in these columns are compared after cleaning.
  //
  // The merged record starts as the keeper. Each cell that is empty or a
  // placeholder is filled from the first other record, in file order, that has
  // a real value. Where another record holds a different real value, the field
  // is a conflict and the merged record keeps the value it already has.
  //
  // Returns { keeper, values, fields, filled, conflicts }.
  //   values: the merged cells, one per column.
  //   fields: one entry per column:
  //     { value, source, from, conflict, others }
  //     source: "keeper", "filled" (taken from another row), or "empty".
  //     from: the row position the value came from, or -1 when empty.
  //     others: [{ row, value }] the different values, one entry per value.
  //   filled and conflicts: how many fields were filled or are in conflict.
  function mergeGroup(rows, members, keeper, mapping) {
    var kindByColumn = {};
    Object.keys(mapping || {}).forEach(function (kind) {
      if (mapping[kind] >= 0) kindByColumn[mapping[kind]] = kind;
    });

    var filled = 0;
    var conflicts = 0;
    var fields = rows[keeper].map(function (cell, column) {
      var kind = kindByColumn[column] || "";
      var field = { value: cell, source: "keeper", from: keeper, conflict: false, others: [] };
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

      field.conflict = field.others.length > 0;
      if (field.source === "filled") filled++;
      if (field.conflict) conflicts++;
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
    };
  }

  var api = { mergeGroup: mergeGroup };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
