// Counts what each match option would give, before it is switched: how many
// duplicate groups and how many records in them. No dependencies. Works in
// the browser, in the background worker, and in Node.
//
// Nothing here changes the comparison on screen. Each line of the preview is
// a full comparison of the same rows with one choice flipped, run through
// the same steps as the real one: nicknames swapped, ignored values emptied,
// then the matching in match.js.

(function (root) {
  "use strict";

  var node = typeof module !== "undefined" && module.exports;
  var match = node ? require("./match.js") : root.DedupeMatch;
  var ignore = node ? require("./ignore.js") : root.DedupeIgnore;
  var nicknames = node ? require("./nicknames.js") : root.DedupeNicknames;

  var TYPES = ["name", "website", "email", "phone", "firstName", "lastName", "company", "address", "city", "postal"];
  // The three choices that are a tick box, and the column each one needs.
  var TICKS = [
    { id: "closeNames", needs: "name" },
    { id: "emailDomains", needs: "email" },
    { id: "nicknames", needs: "firstName" },
  ];
  // The most lines one preview may hold: the settings now, three tick boxes
  // and ten columns.
  var MAX_VARIANTS = 14;

  // Where a kind of column is, or -1. Only what the map itself holds counts.
  function column(map, type) {
    var value = map && Object.prototype.hasOwnProperty.call(map, type) ? map[type] : -1;
    return Number.isInteger(value) && value >= 0 ? value : -1;
  }

  // The columns and tick boxes as the comparison takes them. City and postal
  // code count only beside a street address, and a tick box counts only when
  // its column is picked: similar names need the name column, the company
  // email domain needs the email column, nicknames need the first name column.
  function effective(map, ticks) {
    var used = {};
    TYPES.forEach(function (type) {
      used[type] = column(map, type);
    });
    if (used.address < 0) used.city = used.postal = -1;
    var on = {};
    TICKS.forEach(function (tick) {
      on[tick.id] = Boolean(ticks && ticks[tick.id]) && used[tick.needs] >= 0;
    });
    return { map: used, ticks: on };
  }

  // The lines of a preview.
  // map: the columns picked now. ticks: { closeNames, emailDomains, nicknames }
  //   as ticked now. guess: the column the headers suggest for each kind, used
  //   to say what switching on a column that is "Not used" would give.
  // Returns [{ id, kind, type, turns, available, needs, map, ticks }].
  //   id: "now", a tick box id, or "column-" and the kind of column.
  //   kind: "now", "tick" or "column". type: the kind of column, for a column.
  //   turns: "on" or "off", what the line switches the option to.
  //   available: false when the line cannot be counted, and needs says which
  //     column would have to be picked first.
  //   map, ticks: the choices to count the line with.
  // A column that is not used and has no column to suggest is left out.
  function plan(map, ticks, guess) {
    var now = effective(map, ticks);
    // The columns as picked, before city and postal code are set aside for
    // want of a street address. Switching the address on brings them back.
    var picked = {};
    TYPES.forEach(function (type) {
      picked[type] = column(map, type);
    });
    var lines = [{ id: "now", kind: "now", type: "", turns: "", available: true, needs: "", map: now.map, ticks: now.ticks }];
    TICKS.forEach(function (tick) {
      var has = now.map[tick.needs] >= 0;
      var flipped = Object.assign({}, now.ticks);
      flipped[tick.id] = !now.ticks[tick.id];
      lines.push({
        id: tick.id,
        kind: "tick",
        type: "",
        turns: now.ticks[tick.id] ? "off" : "on",
        available: has,
        needs: has ? "" : tick.needs,
        map: now.map,
        // The other tick boxes stay as they are ticked.
        ticks: effective(now.map, flipped).ticks,
      });
    });
    TYPES.forEach(function (type) {
      var changed = Object.assign({}, picked);
      var line = { id: "column-" + type, kind: "column", type: type, turns: "off", available: true, needs: "" };
      if (now.map[type] >= 0) changed[type] = -1;
      else {
        var suggested = picked[type] >= 0 ? picked[type] : column(guess, type);
        if (suggested < 0) return;
        line.turns = "on";
        changed[type] = suggested;
        // City and postal code do nothing without a street address.
        if ((type === "city" || type === "postal") && now.map.address < 0) {
          line.available = false;
          line.needs = "address";
        }
      }
      // A tick box that was ticked stays ticked, and counts again if the
      // column it needs is the one switched on.
      var kept = effective(changed, ticks);
      line.map = kept.map;
      line.ticks = kept.ticks;
      lines.push(line);
    });
    return lines.slice(0, MAX_VARIANTS);
  }

  // The values to match on, taken from the rows.
  function toRecords(rows, map) {
    var used = TYPES.filter(function (type) {
      return column(map, type) >= 0;
    });
    return rows.map(function (row) {
      var record = {};
      used.forEach(function (type) {
        record[type] = row[map[type]];
      });
      return record;
    });
  }

  // Compares the rows with one set of choices and counts what comes out.
  // rows: the file's rows. map, ticks: one line of plan().
  // lists: { ignore: the values of the ignore list,
  //          nicknames: the lines of the nickname list }.
  // Returns { groups, strongGroups, recordsInGroups, extraRecords }.
  // With no column picked there is nothing to compare, and every count is 0.
  function count(rows, map, ticks, lists) {
    var choice = effective(map, ticks);
    var none = TYPES.every(function (type) {
      return choice.map[type] < 0;
    });
    if (none || !Array.isArray(rows)) return { groups: 0, strongGroups: 0, recordsInGroups: 0, extraRecords: 0 };
    var values = lists ? lists.ignore : null;
    var records = toRecords(rows, choice.map);
    if (choice.ticks.nicknames) records = nicknames.apply(records, lists ? lists.nicknames : null).records;
    var options = { closeNames: choice.ticks.closeNames, emailDomains: choice.ticks.emailDomains };
    var stats = match.findDuplicates(ignore.apply(records, values).records, ignore.forMatching(options, values)).stats;
    return { groups: stats.groups, strongGroups: stats.strongGroups, recordsInGroups: stats.recordsInGroups, extraRecords: stats.extraRecords };
  }

  // "2 more groups, 4 more records", "1 fewer group, same records", or
  // "No change". now, then: two answers of count(). number: writes a count.
  function change(now, then, number) {
    var write = typeof number === "function" ? number : String;
    function part(difference, one, many) {
      if (difference === 0) return "same " + many;
      var size = Math.abs(difference);
      return write(size) + (difference > 0 ? " more " : " fewer ") + (size === 1 ? one : many);
    }
    var groups = then.groups - now.groups;
    var records = then.recordsInGroups - now.recordsInGroups;
    var strong = then.strongGroups - now.strongGroups;
    if (groups === 0 && records === 0 && strong === 0) return "No change";
    return part(groups, "group", "groups") + ", " + part(records, "record", "records") + (strong !== 0 ? ", " + part(strong, "strong match", "strong matches") : "");
  }

  var api = { plan: plan, count: count, change: change, effective: effective, toRecords: toRecords, TYPES: TYPES, MAX_VARIANTS: MAX_VARIANTS };
  if (node) module.exports = api;
  else root.DedupePreview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
