// Group keys and saved decisions. No dependencies. Works in the browser and in Node.
//
// A group key is a short label for "this exact set of records". It is built
// from who the members are, not from where they sit in the file, so the same
// group gets the same key next week even if the rows have moved.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // A small, fast text hash (FNV-1a, run twice with different starting values).
  // It only has to tell groups apart. It is not used for anything secret.
  function hash(text) {
    var a = 0x811c9dc5;
    var b = 0x01000193;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193);
      b = Math.imul(b ^ code, 0x5bd1e995) + (b >>> 13);
    }
    a ^= b >>> 15;
    function hex(number) {
      return (number >>> 0).toString(16).padStart(8, "0");
    }
    return hex(a) + hex(b);
  }

  // identities: one text per member of the group, saying which record it is.
  // The order of the members does not matter. Adding or removing a member
  // changes the key, so a group that has changed is looked at again.
  function groupKey(identities) {
    var sorted = identities.slice().sort();
    return "g-" + hash(sorted.length + "\n" + sorted.join("\n"));
  }

  // Which record this is: its record ID when there is one, otherwise the
  // cleaned values it was matched on.
  // record: { name, website, email, ... } as given to the matching.
  // id: the cell from the record ID column, or undefined when none is chosen.
  function identity(record, id) {
    var cleaned = id === null || id === undefined ? "" : String(id).trim();
    return cleaned !== "" ? "id:" + cleaned : "values:" + match.identityOf(record);
  }

  // The key of every group. rows and idColumn say where the record IDs are.
  // idColumn is -1 when no ID column is chosen.
  // Returns one key per group, in the same order as the groups.
  function groupKeys(groups, records, rows, idColumn) {
    return groups.map(function (group) {
      return groupKey(
        group.members.map(function (member) {
          return identity(records[member], idColumn >= 0 ? rows[member][idColumn] : undefined);
        }),
      );
    });
  }

  // What may stand in a Decision column, and what it means here. "" clears a
  // decision. The words are the ones this page saves, plus what a person may
  // type by hand to say a group is fine.
  var DECISION_WORDS = {
    merge: "merge",
    undecided: "",
    "not a duplicate": "not",
    "not duplicate": "not",
    "not a dupe": "not",
    "not dupe": "not",
    "not a dup": "not",
    "not dup": "not",
  };

  function cleanDecision(value) {
    return String(value === null || value === undefined ? "" : value)
      .toLowerCase()
      .replace(/^'/, "")
      .replace(/[^a-z]+/g, " ")
      .trim();
  }

  // Reads the decisions out of a saved file: one this page saved, or a groups
  // file with a person's notes in its Decision column.
  // headers, rows: the file as parsed. It needs a "Group key" column and a
  // "Decision" column. A groups file has one row per record, so a key may
  // appear many times. "Not a duplicate" on any row of a group covers the group.
  // Returns { ok, decisions, notUnderstood } or { ok: false, message }.
  //   decisions: a Map from group key to "merge" or "not"
  //   notUnderstood: how many filled-in decisions said something else
  function readDecisions(headers, rows) {
    function find(wanted) {
      for (var i = 0; i < headers.length; i++) {
        if (String(headers[i]).trim().toLowerCase() === wanted) return i;
      }
      return -1;
    }
    var keyColumn = find("group key");
    var decisionColumn = find("decision");
    if (keyColumn === -1 || decisionColumn === -1) {
      return {
        ok: false,
        message: 'That file has no "Group key" column and "Decision" column. Load a decisions file or a groups file saved from this page.',
      };
    }
    var decisions = new Map();
    var notUnderstood = 0;
    rows.forEach(function (row) {
      var typed = cleanDecision(row[decisionColumn]);
      if (typed === "") return;
      var key = String(row[keyColumn] === null || row[keyColumn] === undefined ? "" : row[keyColumn]).trim();
      var decision = Object.prototype.hasOwnProperty.call(DECISION_WORDS, typed) ? DECISION_WORDS[typed] : undefined;
      if (key === "" || decision === undefined) {
        notUnderstood++;
        return;
      }
      if (decision !== "" && decisions.get(key) !== "not") decisions.set(key, decision);
    });
    return { ok: true, decisions: decisions, notUnderstood: notUnderstood };
  }

  // Puts saved decisions back on the groups that still have the same key.
  // groups: each with a key. decisions: the Map from readDecisions.
  // Returns { restored, unmatched }.
  //   restored: [{ group, decision }] one entry per group found, in group order
  //   unmatched: how many keys in the file matched no group
  function matchDecisions(groups, decisions) {
    var restored = [];
    var used = new Set();
    groups.forEach(function (group) {
      if (!decisions.has(group.key)) return;
      used.add(group.key);
      restored.push({ group: group, decision: decisions.get(group.key) });
    });
    return { restored: restored, unmatched: decisions.size - used.size };
  }

  // What to say when keys in a decisions file matched no group. The usual
  // cause is the Record ID column: a key is made from the record IDs when one
  // is picked and from the cleaned values when none is, and the picker starts
  // at "Not used" each time a file is loaded.
  // unmatched: how many keys matched no group. hasId: whether a Record ID
  //   column is picked now.
  // Returns one sentence with a space in front, or "" when every key matched.
  function unmatchedHint(unmatched, hasId) {
    if (!(unmatched > 0)) return "";
    return hasId
      ? " Keys are made from the Record ID column. If the file was saved with another Record ID column, or with none, choose the same in step 2 and load the file again."
      : " If the file was saved with a Record ID column picked, pick the same Record ID column in step 2 and load the file again.";
  }

  var api = { hash: hash, groupKey: groupKey, identity: identity, groupKeys: groupKeys, readDecisions: readDecisions, matchDecisions: matchDecisions, unmatchedHint: unmatchedHint };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeKeys = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
