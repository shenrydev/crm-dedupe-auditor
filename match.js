// Finds likely duplicate records. No dependencies. Works in the browser and in Node.
//
// Each record is reduced to up to four signals: a cleaned name, a website
// domain, an email, and a phone number. Records that share a signal are linked,
// and linked records form a group.

(function (root) {
  "use strict";

  // Values people type when they have nothing to enter. These are never a signal.
  var PLACEHOLDERS = ["n/a", "na", "none", "null", "unknown", "test", "tbd", "-", ".", "x", "xx", "xxx", "?"];

  // Legal endings that do not change which company it is.
  var LEGAL_SUFFIXES = [
    "inc", "incorporated", "llc", "ltd", "limited", "corp", "corporation", "co", "company",
    "gmbh", "plc", "sa", "ag", "bv", "nv", "pty", "lp", "llp", "srl", "sas", "oy", "ab", "kk",
  ];

  function text(value) {
    return value === null || value === undefined ? "" : String(value).trim();
  }

  function isPlaceholder(value) {
    return value === "" || PLACEHOLDERS.indexOf(value.toLowerCase()) !== -1;
  }

  // "The ACME Company, Inc." and "acme co" both become "acme".
  function normalizeName(value) {
    var name = text(value);
    if (isPlaceholder(name)) return "";
    name = name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['\u2019.]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    var words = name.split(" ").filter(Boolean);
    if (words.length > 1 && words[0] === "the") words.shift();
    while (words.length > 1 && LEGAL_SUFFIXES.indexOf(words[words.length - 1]) !== -1) words.pop();
    return words.join(" ");
  }

  // "https://www.Acme.com/about?x=1" becomes "acme.com".
  function normalizeDomain(value) {
    var domain = text(value).toLowerCase();
    if (isPlaceholder(domain)) return "";
    domain = domain
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
      .replace(/^[^/@]*@/, "")
      .replace(/[/?#].*$/, "")
      .replace(/:\d+$/, "")
      .replace(/^www\./, "")
      .replace(/\.$/, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : "";
  }

  function normalizeEmail(value) {
    var email = text(value).toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
  }

  // "+1 (555) 010-0199" and "555.010.0199" both become "5550100199".
  function normalizePhone(value) {
    var digits = text(value).replace(/(ext|x)\.?\s*\d+\s*$/i, "").replace(/\D/g, "");
    if (digits.length === 11 && digits[0] === "1") digits = digits.slice(1);
    if (digits.length < 7 || digits.length > 15) return "";
    if (/^(\d)\1+$/.test(digits)) return "";
    return digits;
  }

  var SIGNALS = [
    { type: "email", label: "Same email", normalize: normalizeEmail },
    { type: "website", label: "Same website", normalize: normalizeDomain },
    { type: "phone", label: "Same phone", normalize: normalizePhone },
    { type: "name", label: "Same name", normalize: normalizeName },
  ];

  // Union-find: tracks which records have been linked into the same group.
  function makeSets(size) {
    var parent = [];
    for (var i = 0; i < size; i++) parent.push(i);
    function find(item) {
      while (parent[item] !== item) {
        parent[item] = parent[parent[item]];
        item = parent[item];
      }
      return item;
    }
    return {
      find: find,
      union: function (a, b) {
        var rootA = find(a);
        var rootB = find(b);
        if (rootA !== rootB) parent[rootB] = rootA;
      },
    };
  }

  // records: [{ name, website, email, phone }], any field may be missing.
  // options.maxShared: a value shared by more records than this is treated as
  // too common to mean anything (a switchboard number, a parent company site).
  function findDuplicates(records, options) {
    var maxShared = (options && options.maxShared) || 25;
    var sets = makeSets(records.length);
    var links = [];
    var tooCommon = [];

    SIGNALS.forEach(function (signal) {
      var byValue = new Map();
      records.forEach(function (record, index) {
        var value = signal.normalize(record[signal.type]);
        if (value === "") return;
        if (!byValue.has(value)) byValue.set(value, []);
        byValue.get(value).push(index);
      });
      byValue.forEach(function (members, value) {
        if (members.length < 2) return;
        if (members.length > maxShared) {
          tooCommon.push({ type: signal.type, label: signal.label, value: value, count: members.length });
          return;
        }
        for (var i = 1; i < members.length; i++) sets.union(members[0], members[i]);
        links.push({ type: signal.type, label: signal.label, value: value, members: members });
      });
    });

    var groupsByRoot = new Map();
    records.forEach(function (record, index) {
      var rootIndex = sets.find(index);
      if (!groupsByRoot.has(rootIndex)) groupsByRoot.set(rootIndex, { members: [], reasons: [] });
      groupsByRoot.get(rootIndex).members.push(index);
    });
    links.forEach(function (link) {
      groupsByRoot.get(sets.find(link.members[0])).reasons.push({
        type: link.type,
        label: link.label,
        value: link.value,
        count: link.members.length,
      });
    });

    var groups = [];
    groupsByRoot.forEach(function (group) {
      if (group.members.length < 2) return;
      var types = {};
      group.reasons.forEach(function (reason) {
        types[reason.type] = true;
      });
      // An exact email match, or agreement on two different kinds of signal, is strong.
      // A single shared name, website, or phone is worth a look but may be legitimate.
      group.confidence = types.email || Object.keys(types).length >= 2 ? "strong" : "review";
      groups.push(group);
    });
    groups.sort(function (a, b) {
      if (a.confidence !== b.confidence) return a.confidence === "strong" ? -1 : 1;
      if (a.members.length !== b.members.length) return b.members.length - a.members.length;
      return a.members[0] - b.members[0];
    });

    var inGroups = groups.reduce(function (sum, group) {
      return sum + group.members.length;
    }, 0);
    return {
      groups: groups,
      tooCommon: tooCommon,
      stats: {
        records: records.length,
        groups: groups.length,
        strongGroups: groups.filter(function (group) {
          return group.confidence === "strong";
        }).length,
        recordsInGroups: inGroups,
        // If every group were merged down to one record, this many would go away.
        extraRecords: inGroups - groups.length,
        shareAffected: records.length === 0 ? 0 : (inGroups / records.length) * 100,
      },
    };
  }

  // Guesses which column holds each signal from its header text.
  function guessColumns(headers) {
    var patterns = {
      name: [/^(account|company|organi[sz]ation)\s*name$/i, /^(company|account|organi[sz]ation)$/i, /^(full\s*)?name$/i, /name/i],
      website: [/^(website|web\s*site|domain|url)$/i, /website|domain|url|web/i],
      email: [/^e-?mail(\s*address)?$/i, /e-?mail/i],
      phone: [/^(phone|telephone|mobile)(\s*number)?$/i, /phone|mobile|tel/i],
    };
    var guess = {};
    Object.keys(patterns).forEach(function (type) {
      guess[type] = -1;
      for (var p = 0; p < patterns[type].length && guess[type] === -1; p++) {
        for (var i = 0; i < headers.length; i++) {
          if (patterns[type][p].test(headers[i].trim())) {
            guess[type] = i;
            break;
          }
        }
      }
    });
    return guess;
  }

  var api = {
    findDuplicates: findDuplicates,
    guessColumns: guessColumns,
    normalizeName: normalizeName,
    normalizeDomain: normalizeDomain,
    normalizeEmail: normalizeEmail,
    normalizePhone: normalizePhone,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeMatch = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
