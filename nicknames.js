// The nickname list: first names that stand for the same name, such as "Bob"
// and "Robert". No dependencies. Works in the browser, in the background
// worker, and in Node.
//
// The matching in match.js is not changed. Before records are compared, a
// first name on the list is swapped, in a copy, for the one name its line
// stands for. The engine then sees the same first name on both records. Only
// the first name column is touched. Company names and full names are not.

(function (root) {
  "use strict";

  var match = typeof module !== "undefined" && module.exports ? require("./match.js") : root.DedupeMatch;

  // The most lines a list may hold, the most names on one line, and the
  // longest one name may be.
  var MAX_LINES = 500;
  var MAX_NAMES = 8;
  var MAX_LENGTH = 40;

  // A short list to start from. Every line holds names that are treated as
  // one first name. No name is on two lines, so no two lines are joined.
  // Short forms that stand for more than one longer name are left off.
  var STARTER = [
    "Abby, Abigail",
    "Andy, Drew, Andrew",
    "Angie, Angela",
    "Barb, Barbara",
    "Becky, Rebecca",
    "Ben, Benjamin",
    "Bill, Billy, Will, William",
    "Bob, Bobby, Rob, Robert",
    "Chuck, Charlie, Charles",
    "Cindy, Cynthia",
    "Dan, Danny, Daniel",
    "Dave, David",
    "Deb, Debbie, Deborah",
    "Don, Donald",
    "Doug, Douglas",
    "Fred, Frederick",
    "Greg, Gregory",
    "Jeff, Jeffrey",
    "Jen, Jenny, Jennifer",
    "Jess, Jessica",
    "Jim, Jimmy, James",
    "Joe, Joey, Joseph",
    "Jon, Jonathan",
    "Josh, Joshua",
    "Kate, Katie, Katherine, Catherine, Kathryn",
    "Ken, Kenny, Kenneth",
    "Kim, Kimberly",
    "Larry, Lawrence",
    "Liz, Beth, Elizabeth",
    "Mandy, Amanda",
    "Matt, Matthew",
    "Meg, Maggie, Margaret",
    "Mike, Michael",
    "Nate, Nathan",
    "Nick, Nicholas",
    "Pam, Pamela",
    "Pete, Peter",
    "Phil, Philip, Phillip",
    "Ray, Raymond",
    "Rich, Rick, Richard",
    "Ron, Ronald",
    "Sandy, Sandra",
    "Steph, Stephanie",
    "Steve, Stephen, Steven",
    "Sue, Susan",
    "Tim, Timothy",
    "Tom, Tommy, Thomas",
    "Tony, Anthony",
    "Trish, Patricia",
    "Val, Valerie",
    "Vicky, Victoria",
    "Walt, Walter",
    "Zach, Zachary",
  ];

  function clean(value) {
    return match.normalizePersonName(value);
  }

  // The names on one line, as typed, each once. Names are split at a comma,
  // a semicolon, an equals sign or a tab. Returns null when the line cannot
  // be used: fewer than two different names, too many, or one too long.
  function namesOf(line) {
    var names = [];
    var seen = new Set();
    var parts = String(line).split(/[,;=\t]+/);
    for (var i = 0; i < parts.length; i++) {
      var name = parts[i].trim();
      if (name === "") continue;
      if (name.length > MAX_LENGTH) return null;
      var cleaned = clean(name);
      if (cleaned === "") return null;
      if (seen.has(cleaned)) continue;
      seen.add(cleaned);
      names.push(name);
      if (names.length > MAX_NAMES) return null;
    }
    return names.length >= 2 ? names : null;
  }

  // Reads the text of the nickname box: one line for each set of names.
  // Returns { lines: the lines that can be used, each a list of names,
  //           unusable: lines that cannot be used,
  //           over: lines past the limit of 500 }.
  function read(text) {
    var lines = [];
    var unusable = 0;
    var over = 0;
    String(text === null || text === undefined ? "" : text)
      .split(/\r\n|\r|\n/)
      .forEach(function (line) {
        if (line.trim() === "") return;
        var names = namesOf(line);
        if (names === null) {
          unusable++;
          return;
        }
        if (lines.length >= MAX_LINES) {
          over++;
          return;
        }
        lines.push(names);
      });
    return { lines: lines, unusable: unusable, over: over };
  }

  // Turns the lines into a lookup from a cleaned first name to the one name
  // its line stands for. Anything that is not a list of lists of text is taken
  // as an empty list. Two lines that share a name are joined, so every name
  // on either line stands for the same name.
  // Returns { stand: Map, names: how many names are on the list,
  //           joined: how many lines were joined to an earlier line }.
  function compile(lines) {
    var parent = new Map();
    function find(name) {
      var top = name;
      while (parent.get(top) !== top) top = parent.get(top);
      var at = name;
      while (parent.get(at) !== top) {
        var next = parent.get(at);
        parent.set(at, top);
        at = next;
      }
      return top;
    }
    var joined = 0;
    if (Array.isArray(lines)) {
      lines.slice(0, MAX_LINES).forEach(function (line) {
        if (!Array.isArray(line)) return;
        var cleaned = [];
        line.slice(0, MAX_NAMES).forEach(function (name) {
          if (typeof name !== "string" || name.length > MAX_LENGTH) return;
          var value = clean(name);
          if (value !== "" && cleaned.indexOf(value) === -1) cleaned.push(value);
        });
        if (cleaned.length < 2) return;
        var known = cleaned.some(function (name) {
          return parent.has(name);
        });
        if (known) joined++;
        cleaned.forEach(function (name) {
          if (!parent.has(name)) parent.set(name, name);
        });
        for (var i = 1; i < cleaned.length; i++) {
          var a = find(cleaned[0]);
          var b = find(cleaned[i]);
          if (a !== b) parent.set(b, a);
        }
      });
    }
    // The name a set stands for is its longest one, which is most often the
    // full name. On a tie, the first in the alphabet. So the order of the
    // lines and of the names on a line changes nothing.
    var best = new Map();
    parent.forEach(function (unused, name) {
      var top = find(name);
      var held = best.get(top);
      if (held === undefined || name.length > held.length || (name.length === held.length && name < held)) best.set(top, name);
    });
    var stand = new Map();
    parent.forEach(function (unused, name) {
      stand.set(name, best.get(find(name)));
    });
    return { stand: stand, names: stand.size, joined: joined };
  }

  // records: [{ firstName, lastName, ... }] as given to the matching.
  // lines: the list from read(), or anything else for no list.
  // Returns { records, cells }. A record whose first name is on the list
  // under another name is copied with the name its line stands for. Every
  // other record is passed on as it is, and the records given are never
  // changed. cells counts the first names swapped.
  function apply(records, lines) {
    var stand = compile(lines).stand;
    if (stand.size === 0) return { records: records, cells: 0 };
    var cells = 0;
    var out = records.map(function (record) {
      var value = record ? record.firstName : undefined;
      if (value === undefined || value === null || value === "") return record;
      var cleaned = clean(value);
      var other = stand.get(cleaned);
      if (other === undefined || other === cleaned) return record;
      cells++;
      var copy = Object.assign({}, record);
      copy.firstName = other;
      return copy;
    });
    return { records: out, cells: cells };
  }

  // Which of these records had their first name swapped, for an explanation:
  // [{ index, from, to }] with the cleaned name in the file and the name it
  // was compared as.
  function swaps(records, lines) {
    var stand = compile(lines).stand;
    var found = [];
    if (stand.size === 0) return found;
    records.forEach(function (record, index) {
      var value = record ? record.firstName : undefined;
      if (value === undefined || value === null || value === "") return;
      var cleaned = clean(value);
      var other = stand.get(cleaned);
      if (other !== undefined && other !== cleaned) found.push({ index: index, from: cleaned, to: other });
    });
    return found;
  }

  var api = {
    read: read,
    compile: compile,
    apply: apply,
    swaps: swaps,
    STARTER: STARTER,
    MAX_LINES: MAX_LINES,
    MAX_NAMES: MAX_NAMES,
    MAX_LENGTH: MAX_LENGTH,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DedupeNicknames = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
