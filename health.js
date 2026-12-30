// Measures how complete and how clean each column is. No dependencies.
// Works in the browser and in Node.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // What counts as a value that cannot be used, for each kind of column.
  var CHECKS = {
    email: { problem: "not a valid email", ok: match.normalizeEmail },
    website: { problem: "not a valid website", ok: match.normalizeDomain },
    phone: { problem: "not a usable phone number", ok: match.normalizePhone },
  };

  // headers: column names. rows: arrays of cells.
  // mapping: { name, website, email, phone } column positions, or -1 for unused.
  // Returns one entry per column:
  //   { header, kind, filled, empty, placeholders, problems, problemLabel, fillRate }
  // "filled" counts cells with a real value. Placeholders such as "N/A" count
  // as neither filled nor empty, so the three always add up to the row count.
  function profile(headers, rows, mapping) {
    var kindByColumn = {};
    Object.keys(mapping || {}).forEach(function (kind) {
      if (mapping[kind] >= 0) kindByColumn[mapping[kind]] = kind;
    });

    var columns = headers.map(function (header, index) {
      var kind = kindByColumn[index] || "";
      return {
        header: header,
        kind: kind,
        filled: 0,
        empty: 0,
        placeholders: 0,
        problems: 0,
        problemLabel: CHECKS[kind] ? CHECKS[kind].problem : "",
        fillRate: 0,
      };
    });

    rows.forEach(function (row) {
      columns.forEach(function (column, index) {
        var value = row[index] === null || row[index] === undefined ? "" : String(row[index]).trim();
        if (value === "") {
          column.empty++;
        } else if (match.isPlaceholder(value)) {
          column.placeholders++;
        } else {
          column.filled++;
          var check = CHECKS[column.kind];
          if (check && check.ok(value) === "") column.problems++;
        }
      });
    });

    columns.forEach(function (column) {
      column.fillRate = rows.length === 0 ? 0 : (column.filled / rows.length) * 100;
    });
    return columns;
  }

  // How full each column is: across the file, among the records that sit in
  // a duplicate group, and among the rest. A column that is fuller outside the
  // groups than inside them is one a merge can fill.
  // rows: arrays of cells. columnCount: how many columns the file has.
  // groups: [{ members }] the duplicate groups, members being row positions.
  //   A position that is not a row of the file is ignored.
  // "Filled" means what it means in profile: a real value. A blank cell and a
  // placeholder such as "N/A" are not filled. A row shorter than the header
  // is blank where it stops.
  // Returns { records, inGroups, columns: [{ filled, inFilled }] }.
  //   records: how many rows. inGroups: how many of them are in a group.
  //   filled: rows with a real value in the column. inFilled: those of them
  //   that are in a group. The rest follow: outside is records - inGroups,
  //   and filled outside is filled - inFilled.
  function fillRates(rows, columnCount, groups) {
    var inGroup = new Uint8Array(rows.length);
    var inGroups = 0;
    (Array.isArray(groups) ? groups : []).forEach(function (group) {
      (group && Array.isArray(group.members) ? group.members : []).forEach(function (member) {
        if (!Number.isInteger(member) || member < 0 || member >= rows.length || inGroup[member] === 1) return;
        inGroup[member] = 1;
        inGroups++;
      });
    });
    var width = Number.isInteger(columnCount) && columnCount > 0 ? columnCount : 0;
    var columns = [];
    for (var c = 0; c < width; c++) columns.push({ filled: 0, inFilled: 0 });
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r] || [];
      for (var i = 0; i < width; i++) {
        var cell = row[i];
        if (cell === null || cell === undefined || cell === "") continue;
        var value = String(cell).trim();
        if (value === "" || match.isPlaceholder(value)) continue;
        columns[i].filled++;
        if (inGroup[r] === 1) columns[i].inFilled++;
      }
    }
    return { records: rows.length, inGroups: inGroups, columns: columns };
  }

  // A share as a percentage with one decimal, or null when there is nothing
  // to take a share of.
  function share(count, total) {
    return total > 0 ? Math.round((count / total) * 1000) / 10 : null;
  }

  // The fill rates as a table to download: a header row, then one row for
  // each column of the file. A share is left blank where there are no records
  // to take it of.
  function fillTable(headers, fill) {
    var outside = fill.records - fill.inGroups;
    function percent(count, total) {
      var value = share(count, total);
      return value === null ? "" : value;
    }
    var table = [
      [
        "Column",
        "Records",
        "Filled",
        "Filled (%)",
        "Records in duplicate groups",
        "Filled in duplicate groups",
        "Filled in duplicate groups (%)",
        "Records outside duplicate groups",
        "Filled outside duplicate groups",
        "Filled outside duplicate groups (%)",
      ],
    ];
    fill.columns.forEach(function (column, index) {
      var out = column.filled - column.inFilled;
      table.push([
        headers[index] === null || headers[index] === undefined ? "" : String(headers[index]),
        fill.records,
        column.filled,
        percent(column.filled, fill.records),
        fill.inGroups,
        column.inFilled,
        percent(column.inFilled, fill.inGroups),
        outside,
        out,
        percent(out, outside),
      ]);
    });
    return table;
  }

  var api = { profile: profile, fillRates: fillRates, fillTable: fillTable, share: share };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeHealth = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
