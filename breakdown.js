// Counts duplicates for each value of one column, such as record owner or
// lead source. No dependencies. Works in the browser and in Node.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // rows: the file's rows, each an array of cells.
  // column: the position of the column to count by.
  // inGroup: one true or false per row, saying if the row is in a duplicate group.
  // options.limit: the most values to return. The rest are added up in "omitted".
  //
  // Capitals and outer spaces are ignored, so "Web Form" and "web form" are one
  // value, shown the way it was first typed. Blank cells and placeholders such
  // as "N/A" are counted together as one blank value.
  //
  // Returns { rows, values, omitted }.
  //   rows: [{ value, blank, records, duplicates, share }], most duplicates
  //     first, then most records, then by name.
  //   values: how many different values the column holds.
  //   omitted: { values, records, duplicates } for what the limit left out.
  function countByColumn(rows, column, inGroup, options) {
    var limit = (options && options.limit) || 50;
    var byKey = new Map();
    rows.forEach(function (row, index) {
      var value = row[column] === null || row[column] === undefined ? "" : String(row[column]).trim();
      var blank = match.isPlaceholder(value);
      var key = blank ? "" : value.toLowerCase();
      var entry = byKey.get(key);
      if (!entry) {
        entry = { value: blank ? "" : value, blank: blank, records: 0, duplicates: 0, share: 0 };
        byKey.set(key, entry);
      }
      entry.records++;
      if (inGroup[index]) entry.duplicates++;
    });

    var all = Array.from(byKey.values());
    all.forEach(function (entry) {
      entry.share = (entry.duplicates / entry.records) * 100;
    });
    all.sort(function (a, b) {
      if (a.duplicates !== b.duplicates) return b.duplicates - a.duplicates;
      if (a.records !== b.records) return b.records - a.records;
      return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
    });

    var omitted = { values: 0, records: 0, duplicates: 0 };
    all.slice(limit).forEach(function (entry) {
      omitted.values++;
      omitted.records += entry.records;
      omitted.duplicates += entry.duplicates;
    });
    return { rows: all.slice(0, limit), values: all.length, omitted: omitted };
  }

  var api = { countByColumn: countByColumn };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeBreakdown = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
