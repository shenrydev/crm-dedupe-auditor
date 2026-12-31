// Words for a reviewer: which cleaned values tied the records of one group,
// and the whole audit as a short Markdown summary to paste into a ticket.
// No dependencies. Works in the browser and in Node. Pure logic: it takes
// values and returns values or text.
//
// Everything that came from the file is treated as hostile when it goes into
// the Markdown. Each piece is cleaned and escaped here, at the last step.

(function (root) {
  "use strict";

  var inNode = typeof module !== "undefined" && module.exports;
  var match = inNode ? require("./match.js") : root.DedupeMatch;
  var ignore = inNode ? require("./ignore.js") : root.DedupeIgnore;
  var nicknames = inNode ? require("./nicknames.js") : root.DedupeNicknames;

  // The most groups, rows of one group and reasons of one group in a summary,
  // and the longest one value may be.
  var MAX_GROUPS = 20;
  var MAX_ROWS = 12;
  var MAX_REASONS = 6;
  var MAX_VALUE = 80;
  // The most columns listed under "Field fill rates" in a summary.
  var MAX_COLUMNS = 30;

  // "2", "2 and 4", "2, 4 and 9".
  function listRows(rows) {
    if (rows.length <= 1) return rows.join("");
    return rows.slice(0, -1).join(", ") + " and " + rows[rows.length - 1];
  }

  // Says why the records of one group matched.
  // group: one group from the matching, with members and reasons.
  // records: the records the file was compared as, one for each row.
  // options: the choices of the comparison on screen:
  //   { emailDomains, ignore: the values on the ignore list,
  //     nicknames: the lines of the nickname list, when it is switched on }.
  // Only the group's own records are looked at, so this costs the same in a
  // file of 200 rows and one of 200,000.
  // Returns { ties: [{ type, label, value, rows, text }], partial, swapped }.
  // rows are numbered as a spreadsheet shows them: the header is row 1.
  // partial is true when some value ties only part of the group.
  // swapped: [{ row, from, to }] the records whose first name was compared
  // as another name on the nickname list. Left out when there are none.
  function groupWhy(group, records, options) {
    var values = options ? options.ignore : null;
    var mine = group.members.map(function (member) {
      return records[member] || {};
    });
    var lines = options ? options.nicknames : null;
    var swapped = nicknames.swaps(mine, lines).map(function (swap) {
      return { row: group.members[swap.index] + 2, from: swap.from, to: swap.to };
    });
    // The group's records, with nicknames swapped and ignored cells emptied
    // the way the comparison did.
    var own = ignore.apply(nicknames.apply(mine, lines).records, values).records;
    var local = {
      members: group.members.map(function (member, position) {
        return position;
      }),
      reasons: group.reasons || [],
    };
    var choices = ignore.forMatching({ emailDomains: Boolean(options && options.emailDomains) }, values);
    var partial = false;
    var ties = match.groupTies(local, own, choices).map(function (tie) {
      var rows = tie.members.map(function (position) {
        return group.members[position] + 2;
      });
      if (rows.length < group.members.length) partial = true;
      return {
        type: tie.type,
        label: tie.label,
        value: tie.value,
        rows: rows,
        text: tie.label + " " + tie.value + " on rows " + listRows(rows),
      };
    });
    var found = { ties: ties, partial: partial };
    // Left out when no first name was swapped, so the answer is what it was
    // before there was a nickname list.
    if (swapped.length > 0) found.swapped = swapped;
    return found;
  }

  // Characters that can hide or reorder text. They become spaces.
  function plain(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ")
      .trim();
  }

  // In Markdown a value must not be able to end a table, start a code span,
  // add emphasis or a link, start a heading, or carry HTML through to the page.
  function escapeMarkdown(value) {
    return plain(value)
      .replace(/\\/g, "\\\\")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/([|`*_[\]~#])/g, "\\$1")
      // A bare web address would be turned into a live link by most Markdown
      // readers. A backslash in the right place keeps it as plain text.
      .replace(/\b(https?|ftp|mailto)(:)/gi, "$1\\$2")
      .replace(/\bwww\./gi, "www\\.");
  }

  function short(value) {
    var text = plain(value);
    return text.length > MAX_VALUE ? text.slice(0, MAX_VALUE - 3) + "..." : text;
  }

  function number(value) {
    return Number(value).toLocaleString("en-US");
  }

  // The audit as Markdown.
  // audit: { fileName, rows, truncated, stats, groups, ignored, headers, fill }
  //   rows: how many rows were read. stats and groups: from the matching.
  //   ignored: how many values on the ignore list were used.
  // The file name and every matched value come from the file and are escaped.
  // Row numbers and counts are numbers. The rest is this tool's own wording.
  function markdownSummary(audit) {
    var e = function (value) {
      return escapeMarkdown(short(value));
    };
    var stats = audit.stats;
    var groups = audit.groups || [];
    var review = stats.groups - stats.strongGroups;
    var share = Math.round(stats.shareAffected * 10) / 10;
    var out = [
      "# CRM dedupe audit: " + (e(audit.fileName) || "(no file name)"),
      "",
      "- Rows read: " + number(audit.rows) + (audit.truncated ? " (the file has more, and only these were checked)" : ""),
      "- Duplicate groups: " + number(stats.groups) + " (" + number(stats.strongGroups) + " strong, " + number(review) + " to review)",
      "- Records in groups: " + number(stats.recordsInGroups) + " (" + share + "% of the file)",
      "- Records you could remove: " + number(stats.extraRecords),
      "- Values on the ignore list: " + number(audit.ignored || 0),
      "",
    ];

    // How many groups each kind of reason appears in, most common first.
    var counts = [];
    var seen = {};
    groups.forEach(function (group) {
      var inGroup = {};
      (group.reasons || []).forEach(function (reason) {
        if (inGroup[reason.type]) return;
        inGroup[reason.type] = true;
        if (!Object.prototype.hasOwnProperty.call(seen, reason.type)) {
          seen[reason.type] = counts.length;
          counts.push({ label: reason.label, groups: 0 });
        }
        counts[seen[reason.type]].groups++;
      });
    });
    counts.sort(function (a, b) {
      return b.groups - a.groups;
    });
    if (counts.length > 0) {
      out.push("## Match reasons", "", "| Reason | Groups |", "|---|---:|");
      counts.forEach(function (entry) {
        out.push("| " + e(entry.label) + " | " + number(entry.groups) + " |");
      });
      out.push("");
    }

    var top = groups.slice(0, MAX_GROUPS);
    if (top.length > 0) {
      out.push("## Top groups", "", "| Group | Match | Rows | Why |", "|---:|---|---|---|");
      top.forEach(function (group, index) {
        var rows = group.members.slice(0, MAX_ROWS).map(function (member) {
          return member + 2;
        });
        var reasons = (group.reasons || []).slice(0, MAX_REASONS).map(function (reason) {
          return e(reason.label) + ": " + e(reason.value);
        });
        var moreReasons = (group.reasons || []).length - reasons.length;
        out.push(
          "| " + number(group.number || index + 1) +
            " | " + (group.confidence === "strong" ? "Strong match" : "Needs review") +
            " | " + rows.join(", ") + (group.members.length > rows.length ? " and " + number(group.members.length - rows.length) + " more" : "") +
            " | " + reasons.join("; ") + (moreReasons > 0 ? "; and " + number(moreReasons) + " more" : "") +
            " |",
        );
      });
      out.push("");
      if (groups.length > top.length) {
        out.push("Showing the first " + number(top.length) + " of " + number(groups.length) + " groups.", "");
      }
    } else {
      out.push("No duplicates found on the columns chosen.", "");
    }
    // How full each column is, inside the duplicate groups and outside them.
    // audit.fill: { records, inGroups, columns: [{ filled, inFilled }] } from
    // health.js, and audit.headers: the column names. Left out when either is
    // missing. A header comes from the file and is escaped like any value.
    var fill = audit.fill;
    if (fill && Array.isArray(fill.columns) && fill.columns.length > 0 && Array.isArray(audit.headers)) {
      var outside = fill.records - fill.inGroups;
      var cell = function (filled, total) {
        return total > 0 ? number(filled) + " (" + Math.round((filled / total) * 1000) / 10 + "%)" : "no records";
      };
      out.push(
        "## Field fill rates",
        "",
        "How many records hold a real value in each column, and the share. The file has " + number(fill.records) + (fill.records === 1 ? " record: " : " records: ") + number(fill.inGroups) + " in a duplicate group and " + number(outside) + " outside. Blank cells and placeholders are not counted as filled.",
        "",
        "| Column | All records | In duplicate groups | Outside groups |",
        "|---|---:|---:|---:|",
      );
      fill.columns.slice(0, MAX_COLUMNS).forEach(function (column, index) {
        out.push(
          "| " + (e(audit.headers[index]) || "(no header)") +
            " | " + cell(column.filled, fill.records) +
            " | " + cell(column.inFilled, fill.inGroups) +
            " | " + cell(column.filled - column.inFilled, outside) +
            " |",
        );
      });
      out.push("");
      if (fill.columns.length > MAX_COLUMNS) {
        out.push("Showing the first " + number(MAX_COLUMNS) + " of " + number(fill.columns.length) + " columns.", "");
      }
    }
    out.push("Row numbers count the header as row 1. Matches are suggestions. Look before you merge or delete.", "");
    return out.join("\n");
  }

  var api = { groupWhy: groupWhy, listRows: listRows, markdownSummary: markdownSummary, escapeMarkdown: escapeMarkdown, MAX_GROUPS: MAX_GROUPS };
  if (inNode) module.exports = api;
  else root.DedupeExplain = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
