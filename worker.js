// Reads and compares a large file away from the page, so the page stays usable
// while it works. It loads the same csv.js, match.js, keys.js and ignore.js the
// page uses.
// It is given CSV text or records, sends back rows or groups, and does nothing
// else: no network, no storage, no files.
"use strict";

importScripts("csv.js", "match.js", "keys.js", "ignore.js");

// How many rows go back to the page in one message, so the page takes them in
// short steps and never stops for long.
var CHUNK = 5000;
// The rows of the file read last, kept so they need not be sent back to be compared.
var held = null;

// The values to match on, taken from the rows this worker read.
function toRecords(rows, map) {
  var used = Object.keys(map).filter(function (type) {
    return Number.isInteger(map[type]) && map[type] >= 0;
  });
  return rows.map(function (row) {
    var record = {};
    used.forEach(function (type) {
      record[type] = row[map[type]];
    });
    return record;
  });
}

// Reads CSV text into a table. The rows go back in pieces, then the rest.
function readText(job) {
  held = null;
  var table = self.DedupeCsv.parse(job.text, { maxRows: job.maxRows });
  if (!table.ok) {
    self.postMessage({ ticket: job.ticket, table: { ok: false, message: table.message } });
    return;
  }
  held = table.rows;
  for (var start = 0; start < held.length; start += CHUNK) {
    self.postMessage({ ticket: job.ticket, rows: held.slice(start, start + CHUNK) });
  }
  self.postMessage({ ticket: job.ticket, table: { ok: true, headers: table.headers, truncated: table.truncated, count: held.length } });
}

// Finds the duplicate groups and gives each its key.
function compare(job) {
  var records = job.records;
  var ids = job.ids;
  if (job.held) {
    records = toRecords(held, job.map);
    ids =
      job.idColumn >= 0
        ? held.map(function (row) {
            return row[job.idColumn];
          })
        : null;
  }
  // Values on the ignore list are left out of the comparison. The keys are
  // still made from the records as they are in the file.
  var compared = self.DedupeIgnore.apply(records, job.options ? job.options.ignore : null).records;
  var result = self.DedupeMatch.findDuplicates(compared, self.DedupeIgnore.forMatching(job.options || {}, job.options ? job.options.ignore : null));
  var keys = result.groups.map(function (group) {
    return self.DedupeKeys.groupKey(
      group.members.map(function (member) {
        return self.DedupeKeys.identity(records[member], ids ? ids[member] : undefined);
      }),
    );
  });
  self.postMessage({ ticket: job.ticket, result: result, keys: keys });
}

self.onmessage = function (event) {
  var job = event.data;
  try {
    if (typeof job.text === "string") readText(job);
    else compare(job);
  } catch (error) {
    self.postMessage({ ticket: job.ticket, failed: true });
  }
};
