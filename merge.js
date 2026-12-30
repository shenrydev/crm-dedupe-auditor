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

  // The keep rules a column can be given. The names are the ones the command
  // line tool takes with --prefer, so a rule means the same in both.
  var KEEP_RULES = [
    { value: "kept", label: "Kept record's value" },
    { value: "longest", label: "Longest value" },
    { value: "newest", label: "Newest record's value" },
    { value: "oldest", label: "Oldest record's value" },
    { value: "most-common", label: "Most common value" },
    { value: "filled-first", label: "First filled value" },
  ];

  function isRule(value) {
    return KEEP_RULES.some(function (rule) {
      return rule.value === value;
    });
  }

  // The rules that change anything: a Map from column position to rule name.
  // choices: a Map from column position to what was picked for it.
  // idColumn: the record ID column, or -1. It never takes a rule, because a
  //   record ID is never copied from one record to another.
  // "kept" and anything that is not a rule are dropped.
  function activeRules(choices, idColumn) {
    var rules = new Map();
    if (choices) {
      choices.forEach(function (rule, column) {
        if (column !== idColumn && rule !== "kept" && isRule(rule)) rules.set(column, rule);
      });
    }
    return rules;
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
  // options.prefer: a Map from column position to keep rule (see KEEP_RULES),
  //   for columns whose value is chosen across the whole group and not taken
  //   from the kept record. A rule wins over options.ignore.
  // options.dateColumn: the column that dates a record, for newest and oldest.
  //
  // A rule settles a column when it points at one value. It does not when the
  // column is empty on every row, when no row with a value has a date that
  // can be read (newest, oldest), when some of those rows have a date that can
  // be read and some do not (newest, oldest: the row that cannot be dated may
  // be the one the rule is after), or when two different values tie (longest,
  // most-common, or the same date). The kept record's own value wins a tie
  // between values that mean the same. A column a rule does not settle is
  // merged the usual way: the kept value stays and the conflict is reported.
  //
  // Returns { keeper, values, fields, filled, conflicts, expected, settled }.
  //   values: the merged cells, one per column.
  //   fields: one entry per column:
  //     { value, source, from, conflict, expected, others, rule, settled, replaced }
  //     source: "keeper", "filled" (taken from another row because the kept
  //       cell was empty), "rule" (a keep rule chose another row's value over
  //       the kept one), or "empty".
  //     from: the row position the value came from, or -1 when empty.
  //     others: [{ row, value }] the different values, one entry per value.
  //     expected: true when the values differ in a column that is expected to.
  //     rule: the keep rule on this column, or "". settled: true when it chose.
  //     replaced: the different value the kept record held before, or "".
  //     unread: the rows whose date could not be read, when that is why
  //       newest or oldest settled nothing. Empty otherwise.
  //   filled, conflicts, expected and settled: how many fields were filled,
  //   are in conflict, differ as expected, or were chosen by a keep rule.
  function mergeGroup(rows, members, keeper, mapping, options) {
    var ignore = new Set((options && options.ignore) || []);
    var prefer = (options && options.prefer) || new Map();
    var dateColumn = options && options.dateColumn >= 0 ? options.dateColumn : -1;
    // The rows of the group in file order, for "the first".
    var order = members.slice().sort(function (a, b) {
      return a - b;
    });
    var kindByColumn = {};
    Object.keys(mapping || {}).forEach(function (kind) {
      if (mapping[kind] >= 0) kindByColumn[mapping[kind]] = kind;
    });

    // The value a rule chooses for a column, as { row, value, key }, or null.
    // unread: filled with the rows whose date could not be read, when that is
    // why newest or oldest chose nothing.
    function choose(rule, column, kind, unread) {
      var candidates = [];
      order.forEach(function (member) {
        var value = text(rows[member][column]);
        if (!match.isPlaceholder(value)) candidates.push({ row: member, value: value, key: compareKey(kind, value) });
      });
      if (candidates.length === 0) return null;
      // One value out of a tie, or null when the tied values differ.
      function oneOf(tied) {
        var alike = tied.every(function (candidate) {
          return candidate.key === tied[0].key;
        });
        if (!alike) return null;
        var own = tied.filter(function (candidate) {
          return candidate.row === keeper;
        });
        return own[0] || tied[0];
      }
      function best(score, highest) {
        var top = score(candidates[0]);
        candidates.forEach(function (candidate) {
          var own = score(candidate);
          if (highest ? own > top : own < top) top = own;
        });
        return oneOf(
          candidates.filter(function (candidate) {
            return score(candidate) === top;
          }),
        );
      }
      if (rule === "filled-first") return candidates[0];
      if (rule === "longest") {
        return best(function (candidate) {
          return candidate.value.length;
        }, true);
      }
      if (rule === "newest" || rule === "oldest") {
        if (dateColumn === -1) return null;
        var dark = [];
        candidates = candidates.filter(function (candidate) {
          candidate.when = Date.parse(text(rows[candidate.row][dateColumn]));
          if (isNaN(candidate.when)) dark.push(candidate.row);
          return !isNaN(candidate.when);
        });
        if (candidates.length === 0) return null;
        // A record whose date cannot be read may be the newest or the oldest.
        // Picking among the rest could take the wrong record's value, so the
        // rule settles nothing and the rows are named.
        if (dark.length > 0) {
          dark.forEach(function (row) {
            unread.push(row);
          });
          return null;
        }
        return best(function (candidate) {
          return candidate.when;
        }, rule === "newest");
      }
      if (rule === "most-common") {
        var counts = new Map();
        candidates.forEach(function (candidate) {
          counts.set(candidate.key, (counts.get(candidate.key) || 0) + 1);
        });
        return best(function (candidate) {
          return counts.get(candidate.key);
        }, true);
      }
      return null;
    }

    var filled = 0;
    var conflicts = 0;
    var expected = 0;
    var settled = 0;
    var fields = rows[keeper].map(function (cell, column) {
      var kind = kindByColumn[column] || "";
      var field = { value: cell, source: "keeper", from: keeper, conflict: false, expected: false, others: [], rule: "", settled: false, replaced: "", unread: [] };
      var seen = new Set();
      var kept = text(cell);
      var rule = prefer.get(column);
      if (rule !== undefined && rule !== "kept") {
        field.rule = rule;
        var chosen = choose(rule, column, kind, field.unread);
        if (chosen) {
          field.settled = true;
          settled++;
          if (chosen.row !== keeper) {
            field.value = rows[chosen.row][column];
            field.from = chosen.row;
            if (match.isPlaceholder(kept)) {
              field.source = "filled";
              filled++;
            } else {
              field.source = "rule";
              if (kept !== chosen.value) field.replaced = kept;
            }
          }
          // The values the rule passed over, one entry per value.
          seen.add(chosen.key);
          order.forEach(function (member) {
            var value = text(rows[member][column]);
            if (member === chosen.row || match.isPlaceholder(value)) return;
            var key = compareKey(kind, value);
            if (seen.has(key)) return;
            seen.add(key);
            field.others.push({ row: member, value: value });
          });
          return field;
        }
      }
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
      settled: settled,
    };
  }

  // Lists every merge a bulk merge in a CRM would need: the record that stays
  // (the winner) and one record that is merged into it (the loser), by record
  // ID. The columns are the ones the command line tool saves with --merge-map.
  // groups: [{ members, keeper, key, confidence }], members and keeper being
  //   row positions. Pass only the groups to include.
  // rows: the file's rows. idColumn: where the record ID is.
  //
  // A merge by ID is only safe when the ID points at one record. So a group is
  // left out when one of its IDs is on more than one row of the file, and a
  // single merge is left out when the winner or the loser has no ID. A filler
  // such as N/A is not an ID.
  //
  // Returns { table, pairs, reviewPairs, emptyId, sharedId }.
  //   table: the header row, then one row per record to merge away
  //   pairs: how many of those rows there are
  //   reviewPairs: how many of them are in a group that needs review
  //   emptyId: how many merges were left out for a missing ID
  //   sharedId: how many groups were left out for an ID that is not unique
  function mergeMap(groups, rows, idColumn) {
    var ids = rows.map(function (row) {
      var id = text(row[idColumn]);
      return match.isPlaceholder(id) ? "" : id;
    });
    var uses = new Map();
    ids.forEach(function (id) {
      if (id !== "") uses.set(id, (uses.get(id) || 0) + 1);
    });
    var table = [["Winner ID", "Loser ID", "Group key", "Match", "Winner row", "Loser row"]];
    var reviewPairs = 0;
    var emptyId = 0;
    var sharedId = 0;
    groups.forEach(function (group) {
      var shared = group.members.some(function (member) {
        return uses.get(ids[member]) > 1;
      });
      if (shared) {
        sharedId++;
        return;
      }
      var winnerId = ids[group.keeper];
      group.members.forEach(function (member) {
        if (member === group.keeper) return;
        if (winnerId === "" || ids[member] === "") {
          emptyId++;
          return;
        }
        if (group.confidence !== "strong") reviewPairs++;
        // Row numbers match the file as a spreadsheet shows it: the header is row 1.
        table.push([winnerId, ids[member], group.key, group.confidence === "strong" ? "Strong match" : "Needs review", group.keeper + 2, member + 2]);
      });
    });
    return { table: table, pairs: table.length - 1, reviewPairs: reviewPairs, emptyId: emptyId, sharedId: sharedId };
  }

  var api = {
    mergeGroup: mergeGroup,
    expectedToDiffer: expectedToDiffer,
    leftOut: leftOut,
    mergeMap: mergeMap,
    activeRules: activeRules,
    KEEP_RULES: KEEP_RULES,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
