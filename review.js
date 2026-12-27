// Helps a reviewer work through the groups: narrows the list by search text,
// match reason, group size, confidence and decision, picks the groups a bulk
// decision applies to, remembers decision changes so the last one can be
// undone, and reads the keyboard shortcuts.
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

  // The choices in the "Size" filter: how many records a group holds. A
  // group always has two or more. max 0 means no upper limit.
  var SIZES = [
    { value: "any", label: "Any size", min: 0, max: 0 },
    { value: "2", label: "2 records", min: 2, max: 2 },
    { value: "3to5", label: "3 to 5 records", min: 3, max: 5 },
    { value: "over5", label: "More than 5 records", min: 6, max: 0 },
  ];

  // The keyboard shortcuts for working through the groups. One plain letter
  // each. The page listens for them only while the reviewer has them on.
  var SHORTCUTS = [
    { key: "j", action: "next", label: "Next group" },
    { key: "k", action: "previous", label: "Previous group" },
    { key: "m", action: "merge", label: "Merge" },
    { key: "n", action: "not", label: "Not a duplicate" },
    { key: "u", action: "undecided", label: "Undecided" },
  ];
  // Where a typed letter belongs to the control and is never a shortcut: a
  // text box, and a picker, which jumps to the choice that starts with it.
  var TYPING_TAGS = ["input", "textarea", "select"];
  // An input that takes no typed text, so a letter pressed on it is free.
  var FREE_INPUTS = ["radio", "checkbox"];

  // The longest search text that is used, and the most actions kept for undo.
  var MAX_SEARCH = 200;
  var MAX_HISTORY = 100;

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

  // The size choice with this value, or null for "any" and for anything else.
  function sizeFor(size) {
    for (var i = 1; i < SIZES.length; i++) {
      if (SIZES[i].value === size) return SIZES[i];
    }
    return null;
  }

  // Everything about a group that can be searched: its key, why it matched,
  // and every cell of its records.
  function haystack(group, rows) {
    var parts = [text(group.key)];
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
  // filters.size: one of the SIZES values.
  // filters.search: text typed by the reviewer.
  // A filter that is missing or not known lets every group through.
  // Returns the groups that pass, in the order given.
  function filterGroups(groups, rows, filters) {
    var chosen = filters || {};
    var confidence = chosen.confidence === "strong" || chosen.confidence === "review" ? chosen.confidence : "";
    var decision = { undecided: "", merge: "merge", not: "not" };
    var wanted = Object.prototype.hasOwnProperty.call(decision, chosen.decision) ? decision[chosen.decision] : null;
    var types = typesFor(chosen.reason);
    var size = sizeFor(chosen.size);
    var terms = searchTerms(chosen.search);
    return groups.filter(function (group) {
      if (size !== null && (group.members.length < size.min || (size.max > 0 && group.members.length > size.max))) return false;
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

  // The groups a bulk "merge" applies to: strong matches nobody has decided
  // on yet. A group already marked is never changed by a bulk action.
  function bulkTargets(groups) {
    return groups.filter(function (group) {
      return group.confidence === "strong" && group.decision === "";
    });
  }

  // How many groups fall under each size choice, in the order of SIZES.
  function sizeCounts(groups) {
    return SIZES.map(function (choice) {
      return filterGroups(groups, null, { size: choice.value }).length;
    });
  }

  // Which shortcut a key press stands for, or "" for none.
  // press: { key, ctrlKey, altKey, metaKey, repeat } as the browser reports it.
  // target: { tag, type, editable } for the control that has the focus.
  // A letter typed into a text box or a picker is left to that control. So is
  // any press with Ctrl, Alt or the command key held, which belongs to the
  // browser, and a key that is held down.
  function shortcutFor(press, target) {
    if (!press || typeof press.key !== "string" || press.key.length !== 1) return "";
    if (press.ctrlKey || press.altKey || press.metaKey || press.repeat) return "";
    var at = target || {};
    var tag = typeof at.tag === "string" ? at.tag.toLowerCase() : "";
    var type = typeof at.type === "string" ? at.type.toLowerCase() : "";
    if (at.editable) return "";
    if (TYPING_TAGS.indexOf(tag) !== -1 && !(tag === "input" && FREE_INPUTS.indexOf(type) !== -1)) return "";
    var key = press.key.toLowerCase();
    for (var i = 0; i < SHORTCUTS.length; i++) {
      if (SHORTCUTS[i].key === key) return SHORTCUTS[i].action;
    }
    return "";
  }

  // The position to move to in a list of count groups. current is the
  // position now, or -1 for none, which starts at the first group. direction
  // is 1 for next and -1 for previous. The list does not wrap around: at an
  // end the position stays. Returns -1 when the list is empty.
  function step(current, count, direction) {
    if (!(count > 0)) return -1;
    if (!(current >= 0) || current >= count) return 0;
    var next = current + (direction < 0 ? -1 : 1);
    return next < 0 ? 0 : next >= count ? count - 1 : next;
  }

  // Remembers decision changes, newest last, so they can be taken back one
  // action at a time. An action is one click: a single decision, a bulk mark,
  // or a decisions file loaded. Only the group's rows and the decision before
  // and after are kept.
  function createHistory(limit) {
    var most = limit > 0 ? limit : MAX_HISTORY;
    var actions = [];
    return {
      // changes: [{ key, before, after }]. Changes that change nothing are
      // dropped. Returns how many were kept.
      record: function (kind, changes) {
        var real = changes.filter(function (change) {
          return change.before !== change.after;
        });
        if (real.length === 0) return 0;
        actions.push({ kind: kind, changes: real });
        if (actions.length > most) actions.shift();
        return real.length;
      },
      // Takes the newest action off and returns it, or null when there is none.
      undo: function () {
        return actions.length === 0 ? null : actions.pop();
      },
      size: function () {
        return actions.length;
      },
      clear: function () {
        actions = [];
      },
    };
  }

  var api = {
    REASONS: REASONS,
    SIZES: SIZES,
    SHORTCUTS: SHORTCUTS,
    MAX_SEARCH: MAX_SEARCH,
    MAX_HISTORY: MAX_HISTORY,
    searchTerms: searchTerms,
    filterGroups: filterGroups,
    sizeCounts: sizeCounts,
    shortcutFor: shortcutFor,
    step: step,
    bulkTargets: bulkTargets,
    createHistory: createHistory,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
