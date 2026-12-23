// The ignore list: values that should never link two records, such as a shared
// switchboard number or a generic mailbox. No dependencies. Works in the
// browser, in the background worker, and in Node.
//
// The matching in match.js is not changed. A record that holds an ignored
// value is compared as if that one cell were empty.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // The most values a list may hold, and the longest one value may be.
  var MAX_VALUES = 200;
  var MAX_LENGTH = 200;

  // The columns a value can be ignored in, and how each one is cleaned. These
  // are the cleaners the matching uses, so "(555) 010-0100" on the list also
  // covers "555.010.0100" in the file.
  var CLEANERS = {
    email: match.normalizeEmail,
    website: match.normalizeDomain,
    phone: match.normalizePhone,
    name: match.normalizeName,
    address: match.normalizeAddress,
  };
  var TYPES = Object.keys(CLEANERS);

  // Which columns one typed value is about. A full email address is only an
  // email, so ignoring "info@site.example" leaves the website "site.example"
  // alone. A domain is a website or a name. Anything else is a phone number,
  // a name or a street address.
  function kindsOf(value) {
    var kinds = [];
    if (CLEANERS.email(value) !== "") kinds.push("email");
    // Only digits and phone punctuation: a phone number, however it is written.
    // This comes before the website test, which would take "555.010.0100" for a site.
    else if (!/[^\d\s()+.\/-]/.test(value.replace(/(ext|x)\.?\s*\d+\s*$/i, "")) && CLEANERS.phone(value) !== "") kinds.push("phone");
    else if (CLEANERS.website(value) !== "") kinds.push("website", "name");
    else kinds.push("phone", "name", "address");
    return kinds.filter(function (type) {
      return CLEANERS[type](value) !== "";
    });
  }

  // Turns a list of typed values into the cleaned values to look for in each
  // column. Anything that is not a list of text is taken as an empty list.
  // Returns { sets: { email: Set, ... }, used: how many values can be used }.
  function compile(values) {
    var sets = {};
    TYPES.forEach(function (type) {
      sets[type] = new Set();
    });
    var used = 0;
    if (!Array.isArray(values)) return { sets: sets, used: used };
    values.slice(0, MAX_VALUES).forEach(function (value) {
      if (typeof value !== "string" || value.length > MAX_LENGTH) return;
      var kinds = kindsOf(value);
      if (kinds.length === 0) return;
      used++;
      kinds.forEach(function (type) {
        sets[type].add(CLEANERS[type](value));
      });
    });
    return { sets: sets, used: used };
  }

  // Reads the text of the ignore box: one value on each line.
  // Returns { values: the lines that can be used, each once,
  //           unusable: lines that clean down to nothing, such as "N/A",
  //           over: lines past the limit of 200 }.
  function read(text) {
    var values = [];
    var seen = new Set();
    var unusable = 0;
    var over = 0;
    String(text === null || text === undefined ? "" : text)
      .split(/\r\n|\r|\n/)
      .forEach(function (line) {
        var value = line.trim();
        if (value === "") return;
        if (value.length > MAX_LENGTH || kindsOf(value).length === 0) {
          unusable++;
          return;
        }
        var same = value.toLowerCase();
        if (seen.has(same)) return;
        if (values.length >= MAX_VALUES) {
          over++;
          return;
        }
        seen.add(same);
        values.push(value);
      });
    return { values: values, unusable: unusable, over: over };
  }

  // records: [{ name, website, email, phone, address, ... }] as given to the matching.
  // values: the list from read(), or anything else for no list.
  // Returns { records, cells }. A record holding an ignored value is copied
  // with that cell emptied. Every other record is passed on as it is, and the
  // records given are never changed. cells counts the cells emptied.
  function apply(records, values) {
    var compiled = compile(values);
    var active = TYPES.filter(function (type) {
      return compiled.sets[type].size > 0;
    });
    if (active.length === 0) return { records: records, cells: 0 };
    var cells = 0;
    var out = records.map(function (record) {
      var copy = null;
      active.forEach(function (type) {
        var value = record[type];
        if (value === undefined || value === null || value === "") return;
        var cleaned = CLEANERS[type](value);
        if (cleaned === "" || !compiled.sets[type].has(cleaned)) return;
        if (copy === null) copy = Object.assign({}, record);
        copy[type] = "";
        cells++;
      });
      return copy === null ? record : copy;
    });
    return { records: out, cells: cells };
  }

  // The options to hand the matching, for a comparison with an ignore list.
  // A listed website also covers the optional "same company email domain"
  // signal, which is read from the email cell and so cannot be emptied.
  // The options given are never changed.
  function forMatching(options, values) {
    var websites = compile(values).sets.website;
    var copy = Object.assign({}, options);
    delete copy.ignore;
    if (websites.size > 0) {
      copy.ignore = function (type, value) {
        return type === "emailDomain" && websites.has(value);
      };
    }
    return copy;
  }

  var api = { read: read, compile: compile, apply: apply, forMatching: forMatching, MAX_VALUES: MAX_VALUES, MAX_LENGTH: MAX_LENGTH };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeIgnore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
