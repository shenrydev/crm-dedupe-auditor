// Compares a large file away from the page, so the page stays usable while it works.
// It loads the same match.js and keys.js the page uses. It receives records, sends
// back the groups, and does nothing else: no network, no storage, no files.
"use strict";

importScripts("match.js", "keys.js");

self.onmessage = function (event) {
  var job = event.data;
  try {
    var result = self.DedupeMatch.findDuplicates(job.records, job.options);
    var keys = result.groups.map(function (group) {
      return self.DedupeKeys.groupKey(
        group.members.map(function (member) {
          return self.DedupeKeys.identity(job.records[member], job.ids ? job.ids[member] : undefined);
        }),
      );
    });
    self.postMessage({ ticket: job.ticket, result: result, keys: keys });
  } catch (error) {
    self.postMessage({ ticket: job.ticket, failed: true });
  }
};
