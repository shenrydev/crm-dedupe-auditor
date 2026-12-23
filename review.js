// Helps a reviewer work through the groups: narrows the list by search text,
// match reason, confidence and decision.
// No dependencies. Works in the browser and in Node.

(function (root) {
  "use strict";

  // The choices in the "Reason" filter, and the kinds of match each one
  // covers. A company email domain counts as email. A similar name and the
  // same person at the same company count as name.
  var REASONS = [
    { value: "any", label: "Any reason", types: null },
    { value: "email", label: "Email", types: ["email", "emailDomain"] },
    { value: "phone", label: "Phone", types: ["phone"] },
    { value: "name", label: "Name", types: ["name", "closeName", "person"] },
    { value: "website", label: "Website", types: ["website"] },
    { value: "address", label: "Address", types: ["address"] },
  ];

  // The longest search text that is used.
  var MAX_SEARCH = 200;

  function text(value) {
    return value === null || value === undefined ? "" : String(value);
  }

  // The words typed in the search box, in small letters. Every word has to be
  // found for a group to stay in the list.
  function searchTerms(search) {
    return text(search).slice(0, MAX_SEARCH).toLowerCase().split(/\s+/).filter(Boolean);
  }

  function typesFor(reason) {
    for (var i = 0; i < REASONS.length; i++) {
      if (REASONS[i].value === reason) return REASONS[i].types;
    }
    return null;
  }

  // Everything about a group that can be searched: its number and key, why
  // it matched, and every cell of its records.
  function haystack(group, rows) {
    var parts = ["group " + group.number, text(group.key)];
    (group.reasons || []).forEach(function (reason) {
      parts.push(text(reason.label), text(reason.value));
    });
    group.members.forEach(function (member) {
      var row = rows && rows[member];
      if (row) parts.push(row.join("\n"));
    });
    return parts.join("\n").toLowerCase();
  }

  // groups: the groups from the matching, each with number, key, confidence,
  //   decision ("" for undecided), reasons and members.
  // rows: the file's rows, each an array of cells.
  // filters.confidence: "all", "strong" or "review".
  // filters.decision: "any", "undecided", "merge" or "not".
  // filters.reason: one of the REASONS values.
  // filters.search: text typed by the reviewer.
  // A filter that is missing or not known lets every group through.
  // Returns the groups that pass, in the order given.
  function filterGroups(groups, rows, filters) {
    var chosen = filters || {};
    var confidence = chosen.confidence === "strong" || chosen.confidence === "review" ? chosen.confidence : "";
    var decision = { undecided: "", merge: "merge", not: "not" };
    var wanted = Object.prototype.hasOwnProperty.call(decision, chosen.decision) ? decision[chosen.decision] : null;
    var types = typesFor(chosen.reason);
    var terms = searchTerms(chosen.search);
    return groups.filter(function (group) {
      if (confidence !== "" && group.confidence !== confidence) return false;
      if (wanted !== null && group.decision !== wanted) return false;
      if (
        types !== null &&
        !(group.reasons || []).some(function (reason) {
          return types.indexOf(reason.type) !== -1;
        })
      ) {
        return false;
      }
      if (terms.length === 0) return true;
      var hay = haystack(group, rows);
      return terms.every(function (term) {
        return hay.indexOf(term) !== -1;
      });
    });
  }

  var api = {
    REASONS: REASONS,
    MAX_SEARCH: MAX_SEARCH,
    searchTerms: searchTerms,
    filterGroups: filterGroups,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
