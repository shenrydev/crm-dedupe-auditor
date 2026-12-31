// Compares two files. No dependencies. Works in a browser page, in a web
// worker and in Node. It builds on the matching in match.js and changes
// nothing there.
//
// check: which records of a second file match records of the first, and
// every record of the first file each one matches.
// trend: two exports of the same records taken at different times. Says how
// many duplicate groups there were then, how many there are now, which are
// new and which are gone.

(function (root) {
  "use strict";

  var node = typeof module !== "undefined" && module.exports;
  var match = node ? require("./match.js") : root.DedupeMatch;
  var keys = node ? require("./keys.js") : root.DedupeKeys;
  var ignore = node ? require("./ignore.js") : root.DedupeIgnore;
  var nicknames = node ? require("./nicknames.js") : root.DedupeNicknames;

  // The most records of the first file listed for one record of the second.
  var MAX_MATCHES = 25;

  function clean(header) {
    return String(header === null || header === undefined ? "" : header)
      .trim()
      .toLowerCase();
  }

  // Where a column of one file sits in another file, found by its header.
  // Capitals and outer spaces are ignored. When the header is used more than
  // once, the second "Phone" here is the second "Phone" there, or the first
  // when there is only one. Returns -1 when the other file has no such column.
  function sameColumn(headers, column, other) {
    if (!Array.isArray(headers) || !Array.isArray(other)) return -1;
    if (!Number.isInteger(column) || column < 0 || column >= headers.length) return -1;
    var wanted = clean(headers[column]);
    var nth = 0;
    for (var i = 0; i < column; i++) {
      if (clean(headers[i]) === wanted) nth++;
    }
    var first = -1;
    for (var j = 0; j < other.length; j++) {
      if (clean(other[j]) !== wanted) continue;
      if (first === -1) first = j;
      if (nth === 0) return j;
      nth--;
    }
    return first;
  }

  // Checks a second file against the first with the exact signals of the
  // matching, the way crossCheck in match.js does, and then lists every
  // record of the first file each matched record is tied to.
  // base, incoming: records as given to the matching.
  // options.emailDomains: also match on a company email domain.
  // options.ignore: the values of the ignore list, as typed.
  // options.nicknames: the lines of the nickname list, when it is switched on.
  // Returns what crossCheck returns, with these added to every row:
  //   matches: [{ index, why }] the records of the first file it matches, in
  //            file order, at most 25. why lists the labels of what they share.
  //   more: how many more records of the first file it matches past those.
  // and stats.pairs: how many matches are listed in all.
  function check(base, incoming, options) {
    var list = options ? options.ignore : null;
    var names = options ? options.nicknames : null;
    var first = ignore.apply(nicknames.apply(base, names).records, list).records;
    var second = ignore.apply(nicknames.apply(incoming, names).records, list).records;
    var choices = ignore.forMatching({ emailDomains: Boolean(options && options.emailDomains) }, list);
    var result = match.crossCheck(first, second, choices);

    // One pass over the first file, looking only for the values that matched.
    var wanted = new Map();
    result.rows.forEach(function (entry) {
      entry.reasons.forEach(function (reason) {
        wanted.set(reason.type + "\n" + reason.value, []);
      });
    });
    if (wanted.size > 0) {
      first.forEach(function (record, index) {
        match.signalValues(record, choices).forEach(function (signal) {
          var holders = wanted.get(signal.type + "\n" + signal.value);
          if (holders) holders.push(index);
        });
      });
    }

    var pairs = 0;
    result.rows.forEach(function (entry) {
      entry.matches = [];
      entry.more = 0;
      if (!entry.matched) return;
      var shared = new Map();
      entry.reasons.forEach(function (reason) {
        wanted.get(reason.type + "\n" + reason.value).forEach(function (index) {
          if (!shared.has(index)) shared.set(index, []);
          shared.get(index).push(reason.label);
        });
      });
      var all = Array.from(shared.keys()).sort(function (a, b) {
        return a - b;
      });
      entry.more = Math.max(0, all.length - MAX_MATCHES);
      all.slice(0, MAX_MATCHES).forEach(function (index) {
        entry.matches.push({ index: index, why: shared.get(index) });
      });
      pairs += entry.matches.length;
    });
    result.stats.pairs = pairs;
    return result;
  }

  // Which record each one is, for every record of a file: its record ID when
  // it has one, otherwise the cleaned values it is matched on. The same rule
  // the group keys follow.
  function identities(file) {
    var ids = Array.isArray(file.ids) ? file.ids : null;
    return file.records.map(function (record, index) {
      return keys.identity(record, ids ? ids[index] : undefined);
    });
  }

  function sizes(records, groups) {
    var inGroups = 0;
    var strong = 0;
    groups.forEach(function (group) {
      inGroups += group.members.length;
      if (group.confidence === "strong") strong++;
    });
    return { records: records, groups: groups.length, strongGroups: strong, recordsInGroups: inGroups, extraRecords: inGroups - groups.length };
  }

  var ORDER = { new: 0, changed: 1, resolved: 2, same: 3 };

  // Compares the duplicate groups of two exports of the same records.
  // then: { records, ids } the earlier export. Its groups are found here,
  //       with the same choices the groups of the newer export were found with.
  // now: { records, ids, groups } the newer export and the groups found in it.
  // ids is the record ID of every record, or null when no ID column is chosen.
  // options: closeNames, emailDomains, the ignore list and the nickname list,
  //   as given to a comparison.
  // Returns {
  //   then, now: { records, groups, strongGroups, recordsInGroups, extraRecords },
  //   counts: { fresh, resolved, changed, same },
  //   direction: "growing", "shrinking" or "flat", by the number of groups
  //              and, when that is level, by the records in them. "mixed"
  //              when the groups and the records in them moved opposite ways,
  //   groups: one entry for every group, new ones first:
  //     status: "new"      none of its records were in a group before
  //             "changed"  it shares records with an earlier group but is not the same set
  //             "same"     the same records as an earlier group
  //             "resolved" an earlier group none of whose records are in a group now
  //     now: its position in now.groups, or -1
  //     then: the positions of the earlier groups it shares records with
  //     key, thenKeys: the group keys
  //     recordsNow, recordsThen: how many records it holds
  //     added: records in it that were not in the earlier export
  //     gone: records of its earlier groups that are not in the newer export
  //   thenGroups: the groups of the earlier export: [{ members, confidence, why }]
  // }
  function trend(then, now, options) {
    var list = options ? options.ignore : null;
    var earlier = nicknames.apply(then.records, options ? options.nicknames : null).records;
    var found = match.findDuplicates(ignore.apply(earlier, list).records, ignore.forMatching(options || {}, list));
    var before = identities(then);
    var after = identities(now);
    // How many records carry each identity. With no record ID, exact copies
    // share one identity, so a count is needed to see a copy added or removed.
    function tally(list) {
      var held = new Map();
      list.forEach(function (who) {
        held.set(who, (held.get(who) || 0) + 1);
      });
      return held;
    }
    var wasThere = tally(before);
    var isThere = tally(after);
    // Of these records, how many more there are than the other export holds.
    function surplus(members, own, other) {
      var extra = 0;
      tally(
        members.map(function (member) {
          return own[member];
        }),
      ).forEach(function (held, who) {
        extra += Math.max(0, held - (other.get(who) || 0));
      });
      return extra;
    }

    var groupThen = new Map();
    var thenKeys = found.groups.map(function (group, position) {
      return keys.groupKey(
        group.members.map(function (member) {
          if (!groupThen.has(before[member])) groupThen.set(before[member], position);
          return before[member];
        }),
      );
    });

    // How many records of an earlier group are not in the newer export.
    function missing(group) {
      return surplus(group.members, before, isThere);
    }

    var counts = { fresh: 0, resolved: 0, changed: 0, same: 0 };
    var touched = new Set();
    var groups = now.groups.map(function (group, position) {
      var earlier = [];
      var added = surplus(group.members, after, wasThere);
      var key = keys.groupKey(
        group.members.map(function (member) {
          var who = after[member];
          var held = groupThen.get(who);
          if (held !== undefined && earlier.indexOf(held) === -1) earlier.push(held);
          return who;
        }),
      );
      earlier.sort(function (a, b) {
        return a - b;
      });
      var recordsThen = 0;
      var gone = 0;
      earlier.forEach(function (held) {
        touched.add(held);
        recordsThen += found.groups[held].members.length;
        gone += missing(found.groups[held]);
      });
      var status = earlier.length === 0 ? "new" : earlier.length === 1 && thenKeys[earlier[0]] === key ? "same" : "changed";
      counts[status === "new" ? "fresh" : status]++;
      return {
        status: status,
        now: position,
        then: earlier,
        key: key,
        thenKeys: earlier.map(function (held) {
          return thenKeys[held];
        }),
        recordsNow: group.members.length,
        recordsThen: recordsThen,
        added: added,
        gone: gone,
      };
    });
    found.groups.forEach(function (group, position) {
      if (touched.has(position)) return;
      counts.resolved++;
      groups.push({
        status: "resolved",
        now: -1,
        then: [position],
        key: "",
        thenKeys: [thenKeys[position]],
        recordsNow: 0,
        recordsThen: group.members.length,
        added: 0,
        gone: missing(group),
      });
    });
    // New groups first, then the changed, the resolved and the unchanged.
    // Within one kind the order found is kept.
    groups = groups
      .map(function (entry, position) {
        return { entry: entry, position: position };
      })
      .sort(function (a, b) {
        return ORDER[a.entry.status] - ORDER[b.entry.status] || a.position - b.position;
      })
      .map(function (item) {
        return item.entry;
      });

    var was = sizes(then.records.length, found.groups);
    var is = sizes(now.records.length, now.groups);
    var byGroups = is.groups - was.groups;
    var byRecords = is.recordsInGroups - was.recordsInGroups;
    var change = byGroups || byRecords;
    // Fewer groups holding more records, or more groups holding fewer, is
    // neither growing nor shrinking, so it is called mixed and both are said.
    var mixed = (byGroups < 0 && byRecords > 0) || (byGroups > 0 && byRecords < 0);
    return {
      then: was,
      now: is,
      counts: counts,
      direction: mixed ? "mixed" : change > 0 ? "growing" : change < 0 ? "shrinking" : "flat",
      groups: groups,
      thenGroups: found.groups.map(function (group) {
        return {
          members: group.members,
          confidence: group.confidence,
          why: group.reasons.map(function (reason) {
            return reason.label + ": " + reason.value;
          }),
        };
      }),
    };
  }

  // The one sentence that says which way things went. When the number of
  // groups and the records in them moved opposite ways, it says both and uses
  // neither "growing" nor "shrinking". number: writes a count, such as 1,200.
  function verdict(result, number) {
    var write = typeof number === "function" ? number : String;
    function groups(size) {
      return write(size.groups) + (size.groups === 1 ? " group" : " groups");
    }
    function holding(size) {
      return groups(size) + " holding " + write(size.recordsInGroups) + (size.recordsInGroups === 1 ? " record" : " records");
    }
    if (result.direction === "mixed")
      return (
        (result.now.groups < result.then.groups
          ? "Fewer duplicate groups, but more records in them: "
          : "More duplicate groups, but fewer records in them: ") +
        holding(result.then) +
        " in the earlier export, " +
        holding(result.now) +
        " now."
      );
    var words = { growing: "Duplicates are growing", shrinking: "Duplicates are shrinking", flat: "Duplicates are holding steady" };
    return words[result.direction] + ": " + groups(result.then) + " in the earlier export, " + write(result.now.groups) + " now.";
  }

  var api = { check: check, trend: trend, verdict: verdict, sameColumn: sameColumn, MAX_MATCHES: MAX_MATCHES };
  if (node) module.exports = api;
  else root.DedupeCompare = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
