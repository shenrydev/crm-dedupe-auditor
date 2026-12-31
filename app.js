// Reads the chosen file, runs the matching in match.js, and shows the groups.
// The file is read with the browser's own file reader. It is never sent anywhere.
// A large file is handed to worker.js, the page's own background worker, to be
// read and compared. That is the only place a file's contents ever go.
// A second file to match against the first, and an earlier export to compare
// it with, are read and compared the same way, by compare.js.
// An .xlsx workbook is unpacked by xlsx.js, in this page, the same way.
(function () {
  "use strict";

  var MAX_BYTES = 50 * 1024 * 1024;
  var MAX_ROWS = 200000;
  var PAGE = 50;
  // The most values listed in the "Group duplicates by" table.
  var MAX_BREAKDOWN = 50;
  // The most different values listed for one field in a merge preview.
  var MAX_OTHERS = 5;
  // What a reviewer can say about a group. "" means no decision yet.
  var DECISIONS = [
    { value: "", label: "Undecided" },
    { value: "merge", label: "Merge" },
    { value: "not", label: "Not a duplicate" },
  ];
  var TYPES = ["name", "website", "email", "phone", "firstName", "lastName", "company", "address", "city", "postal"];
  var TYPE_LABELS = {
    name: "name",
    website: "website",
    email: "email",
    phone: "phone",
    firstName: "first name",
    lastName: "last name",
    company: "company",
    address: "street address",
    city: "city",
    postal: "postal code",
  };

  // Decisions are held here, in the page's memory, and nowhere else. They are
  // keyed by the rows in a group, so a group that comes out the same after a
  // setting changes keeps its decision.
  var state = {
    // Counts the files and sheets asked for, so a slow read that is no longer
    // wanted is dropped when it finishes.
    loads: 0,
    // The bytes of the workbook on screen, kept so another sheet can be read.
    workbook: null,
    fileName: "",
    headers: [],
    rows: [],
    truncated: false,
    result: null,
    // How full each column is, inside the duplicate groups and outside them.
    fill: null,
    shown: PAGE,
    cross: null,
    crossShown: PAGE,
    // The earlier export of step 5, and what the comparison with it found.
    trend: null,
    trendShown: PAGE,
    decisions: new Map(),
    // Columns left out of conflicts: the ones found, what the person ticked,
    // and the list that results.
    detected: [],
    detectedFor: "",
    expectedChoices: new Map(),
    expectedBoxes: [],
    expected: [],
    // Keep rules: what was picked for each column, and the pickers.
    rules: new Map(),
    ruleSelects: [],
    // The ignore list as it was read for the comparison on screen, and the
    // text it was read from.
    ignore: { values: [], unusable: 0, over: 0 },
    ignoreText: "",
    // The nickname list as it was read for the comparison on screen, the text
    // it was read from, and how many first names were compared as another.
    nicknames: { lines: [], unusable: 0, over: 0 },
    nicknameText: "",
    swapped: 0,
    // The lines of the last preview of the match options, or null.
    preview: null,
    // How the columns of the merged records file are named and ordered.
    outmap: null,
    // The decision changes made so far, so the last action can be undone.
    // Held in the page's memory, like the decisions themselves.
    history: window.DedupeReview.createHistory(),
    // The number of the group the keyboard shortcuts are on, or 0 for none.
    current: 0,
  };
  var count = new Intl.NumberFormat("en-US");

  function byId(id) {
    return document.getElementById(id);
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showError(id, message) {
    var node = byId(id);
    node.textContent = message || "";
    node.hidden = !message;
  }

  function fileFailed(message) {
    showError("file-error", message);
    byId("mapping").hidden = true;
    byId("results").hidden = true;
    byId("file-status").textContent = "";
  }

  // Step 1: a file arrives, from the picker, a drop, or the sample button.
  function loadText(text, fileName, isSample) {
    state.loads++;
    state.workbook = null;
    byId("sheet-field").hidden = true;
    loadTable(window.DedupeCsv.parse(text, { maxRows: MAX_ROWS }), fileName, isSample);
  }

  // CSV text in whatever encoding its first bytes announce. UTF-8 otherwise.
  function decodeText(bytes) {
    var encoding = "utf-8";
    if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
    return new TextDecoder(encoding).decode(bytes);
  }

  // Reads one sheet of the workbook that was chosen. The workbook is unpacked
  // here, in the page. Reading takes a moment and gives way to the page as it
  // goes, so the answer arrives later.
  function readSheet(sheetIndex) {
    var book = state.workbook;
    var load = ++state.loads;
    var status = byId("file-status");
    var said = Date.now();
    status.textContent = "Reading " + book.name + "...";
    window.DedupeXlsx.read(book.bytes, {
      sheetIndex: sheetIndex,
      maxRows: MAX_ROWS,
      progress: function (rows) {
        // Said about once a second, so a screen reader is not flooded.
        if (load !== state.loads || rows === 0 || Date.now() - said < 1000) return;
        said = Date.now();
        status.textContent = "Reading " + book.name + ": " + count.format(rows) + " rows so far...";
      },
    })
      .then(function (result) {
        if (load !== state.loads) return;
        if (!result.ok) {
          fileFailed(result.message);
          return;
        }
        var several = result.sheets.length > 1;
        var picker = byId("sheet");
        picker.textContent = "";
        result.sheets.forEach(function (name, index) {
          var option = make("option", "", name);
          option.value = String(index);
          picker.appendChild(option);
        });
        picker.value = String(result.sheetIndex);
        byId("sheet-field").hidden = !several;
        var table = window.DedupeCsv.fromRows(result.rows, result.truncated);
        if (!table.ok && several) table.message = 'The sheet "' + result.sheet + '" is empty or has no records under its header row. Pick another sheet.';
        loadTable(table, book.name + (several ? ', sheet "' + result.sheet + '"' : ""), false);
      })
      .catch(function () {
        if (load === state.loads) fileFailed("That file could not be read.");
      });
  }

  function loadTable(parsed, fileName, isSample) {
    if (!parsed.ok) {
      fileFailed(parsed.message);
      return;
    }
    showError("file-error", "");
    // Rows the worker holds for an earlier file are let go.
    if (workerHolds !== 0 && workerHolds !== state.loads) stopWorker();
    state.fileName = fileName;
    state.headers = parsed.headers;
    state.rows = parsed.rows;
    state.truncated = parsed.truncated;
    state.decisions = new Map();
    state.history.clear();
    byId("bulk-status").textContent = "";
    byId("file-status").textContent =
      fileName + ": " + count.format(parsed.rows.length) + " records, " + parsed.headers.length + " columns.";

    var guess = guessColumns(parsed.headers);
    TYPES.forEach(function (type) {
      var select = byId("col-" + type);
      select.textContent = "";
      var none = make("option", "", "Not used");
      none.value = "-1";
      select.appendChild(none);
      parsed.headers.forEach(function (header, index) {
        var option = make("option", "", header);
        option.value = String(index);
        select.appendChild(option);
      });
      select.value = String(guess[type]);
    });
    var dates = byId("keep-date");
    dates.textContent = "";
    parsed.headers.forEach(function (header, index) {
      var option = make("option", "", header);
      option.value = String(index);
      dates.appendChild(option);
    });
    var by = byId("breakdown-column");
    by.textContent = "";
    var notUsed = make("option", "", "Not used");
    notUsed.value = "-1";
    by.appendChild(notUsed);
    parsed.headers.forEach(function (header, index) {
      var option = make("option", "", header);
      option.value = String(index);
      by.appendChild(option);
    });
    by.value = "-1";
    var ids = byId("col-id");
    ids.textContent = "";
    var noId = make("option", "", "Not used");
    noId.value = "-1";
    ids.appendChild(noId);
    parsed.headers.forEach(function (header, index) {
      var option = make("option", "", header);
      option.value = String(index);
      ids.appendChild(option);
    });
    ids.value = "-1";
    byId("decisions-status").textContent = "";
    showError("decisions-error", "");
    buildExpected();
    buildRules();
    buildOutmap();
    var dateGuess = window.DedupeMatch.guessDateColumn(parsed.headers);
    dates.value = String(dateGuess === -1 ? 0 : dateGuess);
    byId("size-filter").value = "any";
    state.current = 0;
    byId("shortcut-status").textContent = "";
    byId("filter").value = "all";
    byId("decision-filter").value = "any";
    byId("reason-filter").value = "any";
    byId("search").value = "";
    byId("mapping").hidden = false;
    byId("cross").hidden = false;
    byId("cross-sample").hidden = !isSample;
    // A second file and an earlier export belong to the file they were loaded for.
    clearCross();
    clearTrend();
    byId("trend").hidden = false;
    byId("trend-sample").hidden = !isSample;
    run(true);
  }

  function loadFile(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      showError("file-error", "That file is over 50 MB. Export fewer columns or split it, then try again.");
      return;
    }
    var load = ++state.loads;
    byId("file-status").textContent = "Reading " + file.name + "...";
    var reader = new FileReader();
    reader.onload = function () {
      if (load !== state.loads) return;
      var bytes = new Uint8Array(reader.result);
      var xlsx = window.DedupeXlsx;
      byId("sheet-field").hidden = true;
      state.workbook = null;
      if (xlsx && xlsx.looksLikeXlsx(bytes)) {
        state.workbook = { bytes: bytes, name: file.name };
        readSheet(0);
      } else if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        fileFailed("This browser cannot unpack .xlsx files. Use a current browser, or save the sheet as CSV.");
      } else if (xlsx && xlsx.looksLikeOldWorkbook(bytes)) {
        fileFailed("That looks like an old .xls file or a password protected workbook. Save it as .xlsx or CSV and try again.");
      } else if (file.size >= READ_AWAY_FROM && typeof Worker !== "undefined") {
        readAway(decodeText(bytes), file.name, load);
      } else loadText(decodeText(bytes), file.name, false);
    };
    reader.onerror = function () {
      if (load !== state.loads) return;
      showError("file-error", "That file could not be read.");
      byId("file-status").textContent = "";
    };
    // The bytes stay in this page. Nothing here can send them anywhere.
    reader.readAsArrayBuffer(file);
  }

  // Which column holds what, guessed from the header row.
  function guessColumns(headers) {
    var guess = window.DedupeMatch.guessColumns(headers);
    var address = window.DedupeMatch.guessAddressColumns(headers);
    Object.keys(address).forEach(function (type) {
      guess[type] = address[type];
    });
    return guess;
  }

  function mapping() {
    var map = {};
    TYPES.forEach(function (type) {
      map[type] = Number(byId("col-" + type).value);
    });
    // City and postal code only mean something next to a street address.
    byId("address-note").hidden = map.address >= 0 || (map.city < 0 && map.postal < 0);
    if (map.address < 0) map.city = map.postal = -1;
    return map;
  }

  // A big file is read and compared in a background worker, so the page stays
  // usable. A small one is read and compared at once. If the worker cannot
  // start or fails, the page falls back to doing the work itself.
  var BUSY_FROM = 20000;
  // CSV text this size or larger is turned into rows in the worker.
  var READ_AWAY_FROM = 2 * 1024 * 1024;
  var pending = 0;
  var worker = null;
  var workerBusy = false;
  var workerUrl = null;
  // Which load the worker read itself and still holds the rows of. 0 for none.
  var workerHolds = 0;

  // The page's policy lets a script be loaded as a worker only through this one
  // rule, and the rule can only ever name worker.js.
  function workerAddress() {
    if (workerUrl !== null) return workerUrl;
    workerUrl = "worker.js";
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
      workerUrl = window.trustedTypes
        .createPolicy("dedupe-worker", {
          createScriptURL: function () {
            return "worker.js";
          },
        })
        .createScriptURL("worker.js");
    }
    return workerUrl;
  }

  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
    workerBusy = false;
    workerHolds = 0;
  }

  // The one place a worker is made, and it is always worker.js.
  function newWorker() {
    return new Worker(workerAddress());
  }

  // True when the worker is running. False when it could not be started.
  function startWorker() {
    try {
      if (!worker) worker = newWorker();
    } catch (error) {
      stopWorker();
      return false;
    }
    return true;
  }

  // Turns the text of a large CSV file into rows in the worker. The rows come
  // back in pieces, so the page never stops for long. What was on screen for
  // the file before is put away first, because it no longer matches.
  function readAway(text, fileName, load) {
    var ticket = ++pending;
    var rows = [];
    // The fallback: the page reads the text itself. It says so first and lets
    // the message reach the screen, because it cannot respond while it reads.
    function readHere() {
      stopWorker();
      if (load !== state.loads) return;
      byId("file-status").textContent = "Reading " + fileName + ". The page will not respond for a moment.";
      requestAnimationFrame(function () {
        setTimeout(function () {
          if (load === state.loads) loadTable(window.DedupeCsv.parse(text, { maxRows: MAX_ROWS }), fileName, false);
        }, 0);
      });
    }
    state.workbook = null;
    state.result = null;
    showError("file-error", "");
    ["mapping", "results", "cross", "trend"].forEach(function (id) {
      byId(id).hidden = true;
    });
    byId("file-status").textContent = "Reading " + fileName + " in the background. You can keep using the page.";
    if (workerBusy) stopWorker();
    if (!startWorker()) {
      readHere();
      return;
    }
    workerBusy = true;
    worker.onmessage = function (event) {
      var reply = event.data;
      if (reply.ticket !== ticket || load !== state.loads) return;
      if (reply.rows) {
        reply.rows.forEach(function (row) {
          rows.push(row);
        });
        return;
      }
      workerBusy = false;
      if (reply.failed || !reply.table || (reply.table.ok && reply.table.count !== rows.length)) {
        readHere();
        return;
      }
      if (reply.table.ok) {
        reply.table.rows = rows;
        workerHolds = load;
      }
      loadTable(reply.table, fileName, false);
    };
    worker.onerror = function (event) {
      event.preventDefault();
      if (ticket !== pending) return;
      readHere();
    };
    worker.postMessage({ ticket: ticket, text: text, maxRows: MAX_ROWS });
  }

  function run(moveFocus) {
    var ticket = ++pending;
    // Work for an earlier choice is dropped, not left to finish.
    if (workerBusy) stopWorker();
    cancelSide("cross");
    cancelSide("trend");
    // A preview counted with the earlier choices no longer says what is so.
    clearPreview(state.preview ? "The choices changed, so the preview was put away. Press the button to count again." : "");
    var map = mapping();
    var used = TYPES.filter(function (type) {
      return map[type] >= 0;
    });
    if (used.length === 0) {
      byId("busy").textContent = "";
      showError("mapping-error", "Choose at least one column to match on.");
      byId("results").hidden = true;
      state.result = null;
      return;
    }
    showError("mapping-error", "");

    var records = toRecords(state.rows, map);
    state.records = records;
    state.ignoreText = byId("ignore-list").value;
    state.ignore = window.DedupeIgnore.read(state.ignoreText);
    state.nicknameText = byId("nickname-list").value;
    state.nicknames = window.DedupeNicknames.read(state.nicknameText);
    refreshNicknames();
    var options = {
      closeNames: byId("close-names").checked && map.name >= 0,
      emailDomains: emailDomains(map),
      ignore: state.ignore.values,
      nicknames: nicknameLines(map),
    };
    // Kept so a group can be explained later with the choices it was found with.
    state.compared = options;
    if (state.rows.length < BUSY_FROM || typeof Worker === "undefined") {
      compareHere(ticket, records, options, map, moveFocus);
      return;
    }

    state.result = null;
    byId("results").hidden = true;
    byId("busy").textContent =
      "Comparing " + count.format(state.rows.length) + " records in the background. You can keep using the page.";
    if (!startWorker()) {
      compareHere(ticket, records, options, map, moveFocus);
      return;
    }
    var idColumn = Number(byId("col-id").value);
    workerBusy = true;
    worker.onmessage = function (event) {
      if (event.data.ticket !== pending) return;
      workerBusy = false;
      if (event.data.failed) {
        stopWorker();
        compareHere(ticket, records, options, map, moveFocus);
        return;
      }
      event.data.result.groups.forEach(function (group, index) {
        group.key = event.data.keys[index];
      });
      // How many first names were compared as another name. The worker does
      // not say, so they are counted here, and only when the list is in use.
      state.swapped = options.nicknames.length > 0 ? window.DedupeNicknames.apply(records, options.nicknames).cells : 0;
      finish(event.data.result, map, moveFocus, event.data.fill);
    };
    worker.onerror = function (event) {
      event.preventDefault();
      if (ticket !== pending) return;
      stopWorker();
      compareHere(ticket, records, options, map, moveFocus);
    };
    // The worker already has the rows of a file it read, so only the choices go.
    if (workerHolds === state.loads) {
      worker.postMessage({ ticket: ticket, held: true, map: map, options: options, idColumn: idColumn });
      return;
    }
    worker.postMessage({
      ticket: ticket,
      records: records,
      options: options,
      // Every cell, for the fill rates inside and outside the groups.
      rows: state.rows,
      columns: state.headers.length,
      ids:
        idColumn >= 0
          ? state.rows.map(function (row) {
              return row[idColumn];
            })
          : null,
    });
  }

  // Compares in the page itself. For a big file it says so first and lets the
  // message reach the screen, because the page cannot respond while it works.
  function compareHere(ticket, records, options, map, moveFocus) {
    function work() {
      if (ticket !== pending) return;
      // First names on the nickname list are compared as one name, and values
      // on the ignore list are left out of the comparison. The group keys are
      // still made from the records as they are in the file.
      var named = window.DedupeNicknames.apply(records, options.nicknames);
      state.swapped = named.cells;
      state.result = window.DedupeMatch.findDuplicates(window.DedupeIgnore.apply(named.records, options.ignore).records, window.DedupeIgnore.forMatching(options, options.ignore));
      assignKeys();
      finish(state.result, map, moveFocus);
    }
    if (state.rows.length < BUSY_FROM) {
      work();
      return;
    }
    state.result = null;
    byId("results").hidden = true;
    byId("busy").textContent =
      "Comparing " + count.format(state.rows.length) + " records. The page will not respond for a few seconds.";
    requestAnimationFrame(function () {
      setTimeout(work, 0);
    });
  }

  // Step 2 to 3: show what the comparison found.
  // fill: the fill rates, when the background worker worked them out along
  // with the groups. Otherwise they are worked out here.
  function finish(result, map, moveFocus, fill) {
    state.result = result;
    state.fill =
      fill && Array.isArray(fill.columns) && fill.columns.length === state.headers.length && fill.records === state.rows.length
        ? fill
        : window.DedupeHealth.fillRates(state.rows, state.headers.length, result.groups);
    byId("busy").textContent = "";
    refreshExpected(map);
    // A group keeps its number when the list is filtered.
    state.result.groups.forEach(function (group, index) {
      group.number = index + 1;
      group.decision = state.decisions.size > 0 ? state.decisions.get(group.members.join(",")) || "" : "";
    });
    renderFreeMail(map);
    state.shown = PAGE;
    chooseKeepers();
    render();
    renderHealth(map);
    renderFill();
    renderBreakdown();
    byId("results").hidden = false;
    runCross();
    runTrend();
    if (moveFocus) byId("step-results").focus({ preventScroll: true });
  }

  // Gives every group its key: a short label made from who its records are,
  // not where they sit in the file. With a record ID column the key is made
  // from the IDs. Without one it is made from the cleaned matching values.
  function assignKeys() {
    var made = window.DedupeKeys.groupKeys(state.result.groups, state.records, state.rows, Number(byId("col-id").value));
    state.result.groups.forEach(function (group, index) {
      group.key = made[index];
    });
  }

  function toRecords(rows, map) {
    var used = TYPES.filter(function (type) {
      return map[type] >= 0;
    });
    return rows.map(function (row) {
      var record = {};
      used.forEach(function (type) {
        record[type] = row[map[type]];
      });
      return record;
    });
  }

  // One checkbox for each column in the file, under "Left out of conflicts".
  function buildExpected() {
    state.detectedFor = "";
    state.expectedChoices = new Map();
    state.expectedBoxes = [];
    byId("expected-details").open = false;
    var list = byId("expected-columns");
    list.textContent = "";
    state.headers.forEach(function (header, column) {
      var box = make("div", "check");
      var input = make("input");
      input.type = "checkbox";
      input.id = "expected-" + column;
      input.addEventListener("change", function () {
        state.expectedChoices.set(column, input.checked);
        refreshExpected(mapping());
        if (state.result) renderGroups();
      });
      var label = make("label", "", header);
      label.htmlFor = input.id;
      box.appendChild(input);
      box.appendChild(label);
      list.appendChild(box);
      state.expectedBoxes.push(input);
    });
  }

  // One picker for each column in the file, under "Keep rules".
  function buildRules() {
    state.rules = new Map();
    state.ruleSelects = [];
    byId("rules-details").open = false;
    var list = byId("rules-columns");
    list.textContent = "";
    state.headers.forEach(function (header, column) {
      var field = make("div", "field");
      var select = make("select");
      select.id = "rule-" + column;
      window.DedupeMerge.KEEP_RULES.forEach(function (rule) {
        var option = make("option", "", rule.label);
        option.value = rule.value;
        select.appendChild(option);
      });
      select.addEventListener("change", function () {
        state.rules.set(column, select.value);
        refreshRules();
        if (state.result) renderGroups();
      });
      var label = make("label", "", header);
      label.htmlFor = select.id;
      field.appendChild(label);
      field.appendChild(select);
      list.appendChild(field);
      state.ruleSelects.push(select);
    });
  }

  // The rules in use: a column on "kept record's value" has none, and the
  // record ID column never takes one.
  function keepRules() {
    return window.DedupeMerge.activeRules(state.rules, Number(byId("col-id").value));
  }

  function usesDates(rules) {
    return Array.from(rules.values()).some(function (rule) {
      return rule === "newest" || rule === "oldest";
    });
  }

  // Says which rules are set, and shows the date column picker when the
  // record to keep or a rule goes by date.
  function refreshRules() {
    var idColumn = Number(byId("col-id").value);
    state.ruleSelects.forEach(function (select, column) {
      select.disabled = column === idColumn;
      if (select.disabled) {
        state.rules.delete(column);
        select.value = "kept";
      }
    });
    var rules = keepRules();
    var dated = usesDates(rules);
    byId("keep-date-field").hidden = byId("keep-rule").value === "complete" && !dated;
    var labels = {};
    window.DedupeMerge.KEEP_RULES.forEach(function (rule) {
      labels[rule.value] = rule.label.toLowerCase();
    });
    var set = [];
    rules.forEach(function (rule, column) {
      set.push({ column: column, text: state.headers[column] + ": " + labels[rule] });
    });
    set.sort(function (a, b) {
      return a.column - b.column;
    });
    byId("rules-now").textContent =
      set.length === 0
        ? "No keep rules are set. Every column keeps the kept record's value."
        : "Keep rules now: " +
          set
            .map(function (entry) {
              return entry.text;
            })
            .join("; ") +
          "." +
          (dated ? " Newest and oldest go by the date column: " + byId("keep-date").selectedOptions[0].textContent + "." : "");
  }

  // The merge map pairs records by ID, so it needs the record ID column.
  function refreshMapNote() {
    var has = Number(byId("col-id").value) >= 0;
    byId("export-map").disabled = !has;
    byId("map-note").textContent = has
      ? "The merge map lists one row for each record to merge away, by record ID, for the groups shown."
      : "The merge map needs a Record ID column. Choose one in step 2.";
  }

  // Works out which columns are left out of conflicts: those that are
  // different on nearly every record, and the date column when it is used to
  // pick the record to keep. The columns matched on are never picked, because
  // a conflict in a name or an email is the kind worth seeing. What the
  // person ticked wins.
  function refreshExpected(map) {
    var skip = [];
    TYPES.forEach(function (type) {
      if (map[type] >= 0) skip.push(map[type]);
    });
    if (state.detectedFor !== "at " + skip.join(",")) {
      state.detected = window.DedupeMerge.expectedToDiffer(state.rows, state.headers.length, { skip: skip });
      state.detectedFor = "at " + skip.join(",");
    }
    // The record ID and the date used to pick the record to keep always differ.
    var always = [Number(byId("col-id").value)];
    if (byId("keep-rule").value !== "complete") always.push(Number(byId("keep-date").value));
    state.expected = window.DedupeMerge.leftOut(state.detected, always, state.expectedChoices);
    state.expectedBoxes.forEach(function (input, column) {
      input.checked = state.expected.indexOf(column) !== -1;
    });
    byId("expected-now").textContent =
      state.expected.length === 0
        ? "No columns are left out now."
        : "Left out now: " +
          state.expected
            .map(function (column) {
              return state.headers[column];
            })
            .join(", ") +
          ".";
  }

  function emailDomains(map) {
    return byId("email-domains").checked && map.email >= 0;
  }

  // Says how many records sit on a free mailbox, where the domain means nothing.
  function renderFreeMail(map) {
    var free = 0;
    if (map.email >= 0) {
      state.rows.forEach(function (row) {
        var email = window.DedupeMatch.normalizeEmail(row[map.email]);
        if (email !== "" && window.DedupeMatch.isFreeEmailDomain(email.slice(email.lastIndexOf("@") + 1))) free++;
      });
    }
    var note = byId("free-mail");
    note.hidden = free === 0;
    note.textContent =
      count.format(free) + (free === 1 ? " record uses" : " records use") +
      " a free mailbox from a public email provider. These are matched on the full address only, never on the domain.";
  }

  // Says how many values on the ignore list were used for this comparison.
  function renderIgnored() {
    var ignore = state.ignore;
    var note = byId("ignored-note");
    note.hidden = ignore.values.length === 0 && ignore.unusable === 0 && ignore.over === 0;
    note.textContent =
      plural(ignore.values.length, "value", "values") + " ignored. Records were not matched on " +
      (ignore.values.length === 1 ? "it" : "them") + "." +
      (ignore.unusable > 0
        ? " " + plural(ignore.unusable, "line", "lines") + " on the list could not be used, because " +
          (ignore.unusable === 1 ? "it is" : "they are") + " blank once cleaned or too long."
        : "") +
      (ignore.over > 0 ? " " + plural(ignore.over, "line", "lines") + " past the limit of " + window.DedupeIgnore.MAX_VALUES + " were left off." : "");
  }

  // Compares again when the ignore list has changed since the last comparison.
  function applyIgnore() {
    if (state.rows.length === 0 || byId("ignore-list").value === state.ignoreText) return;
    run(false);
  }

  // The lines of the nickname list in force: none unless the box is ticked
  // and a first name column is picked.
  function nicknameLines(map) {
    return byId("nicknames").checked && map.firstName >= 0 ? state.nicknames.lines : [];
  }

  // Says what the nickname list in the box holds and whether it is in use.
  function refreshNicknames() {
    var read = window.DedupeNicknames.read(byId("nickname-list").value);
    var compiled = window.DedupeNicknames.compile(read.lines);
    var ticked = byId("nicknames").checked;
    var picked = state.headers.length > 0 && Number(byId("col-firstName").value) >= 0;
    byId("nicknames-now").textContent =
      (ticked
        ? picked
          ? "Nicknames are on. "
          : "Nicknames are ticked, but no First name column is picked, so the list is not used. "
        : "Nicknames are off. ") +
      "The list holds " + plural(read.lines.length, "line", "lines") + " and " + plural(compiled.names, "first name", "first names") + "." +
      (compiled.joined > 0
        ? " " + plural(compiled.joined, "line shares", "lines share") + " a name with an earlier line and " + (compiled.joined === 1 ? "is" : "are") + " joined to it."
        : "") +
      (read.unusable > 0
        ? " " + plural(read.unusable, "line", "lines") + " could not be used: a line needs two different names, at most " +
          window.DedupeNicknames.MAX_NAMES + ", each " + window.DedupeNicknames.MAX_LENGTH + " characters or fewer."
        : "") +
      (read.over > 0 ? " " + plural(read.over, "line", "lines") + " past the limit of " + window.DedupeNicknames.MAX_LINES + " were left off." : "");
  }

  // Says how many first names were compared as another name on the list.
  function renderNicknames() {
    var note = byId("nicknames-note");
    var on = state.compared && state.compared.nicknames.length > 0;
    note.hidden = !on;
    note.textContent =
      "Nicknames on: " + plural(state.swapped, "first name was", "first names were") +
      " compared as another name on the nickname list. The companion command line tool has no nickname option, so its groups can differ from these.";
  }

  // Takes the nickname list as it is in the box. Compares again when the
  // list is in use and has changed since the last comparison.
  function applyNicknames() {
    refreshNicknames();
    var text = byId("nickname-list").value;
    if (text === state.nicknameText) return;
    if (state.rows.length > 0 && byId("nicknames").checked) {
      run(false);
      return;
    }
    // Not in use: nothing to compare again, but the next preview counts with it.
    state.nicknameText = text;
    state.nicknames = window.DedupeNicknames.read(text);
    clearPreview(state.preview ? "The nickname list changed, so the preview was put away. Press the button to count again." : "");
  }

  // The preview of the match options: the file compared again with one choice
  // changed at a time, to say how many groups and records each would give.
  // A large file is counted in the background worker, one line at a time.
  var previewTurn = 0;
  var PREVIEW_TICKS = { closeNames: "Names spelled almost the same", emailDomains: "Company email domain", nicknames: "Nicknames in the first name column" };

  function clearPreview(message) {
    previewTurn++;
    state.preview = null;
    byId("preview-results").hidden = true;
    byId("preview-rows").textContent = "";
    byId("preview-status").textContent = message || "";
  }

  // What a line of the preview is called, and what it switches the option to.
  function previewWords(line, guess) {
    if (line.kind === "now") return { option: "The choices now", would: "As chosen" };
    if (line.kind === "tick") return { option: PREVIEW_TICKS[line.id], would: line.turns === "on" ? "Switched on" : "Switched off" };
    var label = TYPE_LABELS[line.type];
    // The column picked for it, or the one its header suggests when none is.
    var at = Number(byId("col-" + line.type).value);
    var header = state.headers[at >= 0 ? at : guess[line.type]];
    return {
      option: label.charAt(0).toUpperCase() + label.slice(1) + " column",
      would: line.turns === "on" ? 'Matched on, with "' + header + '"' : 'Not used, in place of "' + header + '"',
    };
  }

  function runPreview() {
    var status = byId("preview-status");
    if (!state.result) {
      status.textContent = state.rows.length > 0 ? "Wait for the comparison to finish, or choose a column to match on, then press the button again." : "";
      return;
    }
    clearPreview("");
    var turn = previewTurn;
    var guess = guessColumns(state.headers);
    var lines = window.DedupePreview.plan(
      mapping(),
      { closeNames: byId("close-names").checked, emailDomains: byId("email-domains").checked, nicknames: byId("nicknames").checked },
      guess,
    );
    // The lists as they were read for the comparison on screen.
    var lists = { ignore: state.ignore.values, nicknames: state.nicknames.lines };
    state.preview = lines;
    var body = byId("preview-rows");
    var cells = [];
    lines.forEach(function (line) {
      var words = previewWords(line, guess);
      var row = make("tr");
      row.appendChild(make("th", "", words.option));
      row.appendChild(make("td", "", words.would));
      var groups = make("td", "", line.available ? "Counting..." : "Pick a " + TYPE_LABELS[line.needs] + " column first");
      var strong = make("td");
      var records = make("td");
      var change = make("td");
      [groups, strong, records, change].forEach(function (cell) {
        row.appendChild(cell);
      });
      body.appendChild(row);
      cells.push({ groups: groups, strong: strong, records: records, change: change });
    });
    byId("preview-results").hidden = false;
    // The lines that can be counted, by their place in the table.
    var order = [];
    lines.forEach(function (line, index) {
      if (line.available) order.push(index);
    });
    var done = 0;
    var now = null;
    function answer(index, stats) {
      if (index === 0) now = stats;
      cells[index].groups.textContent = count.format(stats.groups);
      cells[index].strong.textContent = count.format(stats.strongGroups);
      cells[index].records.textContent = count.format(stats.recordsInGroups);
      cells[index].change.textContent = index === 0 ? "" : window.DedupePreview.change(now, stats, function (value) { return count.format(value); });
      done++;
      if (done < order.length) return;
      status.textContent =
        "Counted " + plural(order.length - 1, "option", "options") + " over " + plural(state.rows.length, "record", "records") +
        ". Nothing on the page was changed. Switch an option above to use it.";
    }
    // Counts the lines that are left in the page, one at a time, giving way
    // to the page between them.
    function here() {
      if (turn !== previewTurn) return;
      if (done >= order.length) return;
      var index = order[done];
      answer(index, window.DedupePreview.count(state.rows, lines[index].map, lines[index].ticks, lists));
      setTimeout(here, 0);
    }
    if (state.rows.length < BUSY_FROM || typeof Worker === "undefined" || !startWorker()) {
      status.textContent =
        state.rows.length < BUSY_FROM ? "Counting..." : "Counting " + plural(order.length, "comparison", "comparisons") + " in the page. It will not respond well until they are done.";
      requestAnimationFrame(function () {
        setTimeout(here, 0);
      });
      return;
    }
    status.textContent =
      "Counting " + plural(order.length, "comparison", "comparisons") + " of " + count.format(state.rows.length) + " records in the background. You can keep using the page.";
    var ticket = ++pending;
    var holds = workerHolds === state.loads;
    function broke() {
      stopWorker();
      here();
    }
    workerBusy = true;
    worker.onmessage = function (event) {
      var reply = event.data;
      if (reply.ticket !== ticket || turn !== previewTurn) return;
      if (reply.failed || !reply.preview || reply.preview.index !== done) {
        broke();
        return;
      }
      answer(order[reply.preview.index], reply.preview.stats);
      if (done >= order.length) workerBusy = false;
    };
    worker.onerror = function (event) {
      event.preventDefault();
      if (ticket !== pending || turn !== previewTurn) return;
      broke();
    };
    // The lines to count, with the columns and tick boxes of each, the two
    // lists, and the rows unless the worker already holds them.
    worker.postMessage({
      ticket: ticket,
      preview: order.map(function (index) {
        return { map: lines[index].map, ticks: lines[index].ticks };
      }),
      lists: lists,
      held: holds,
      rows: holds ? null : state.rows,
    });
  }

  // The column mapping of the merged records file: one line for each column
  // of the file, with the name it is saved under and buttons to move it.
  var MAX_MAPPING_BYTES = 2 * 1024 * 1024;

  function buildOutmap() {
    state.outmap = window.DedupeOutmap.create(state.headers);
    byId("outmap").open = false;
    byId("outmap-drop").checked = false;
    byId("outmap-status").textContent = "";
    showError("outmap-error", "");
    renderOutmap();
  }

  // Says what the mapping changes, and warns when two saved columns would
  // have the same name.
  function refreshOutmap() {
    var found = window.DedupeOutmap.describe(state.outmap, state.headers);
    var audit = found.dropAudit ? "The audit columns are left out." : "The " + window.DedupeOutmap.AUDIT.length + " audit columns come first.";
    byId("outmap-now").textContent =
      (found.renamed === 0 && found.moved === 0
        ? "The " + plural(state.headers.length, "column", "columns") + " of the file are saved under their own names, in the file's order. "
        : plural(found.renamed, "column", "columns") + " renamed, " + (found.moved === 0 ? "none moved" : count.format(found.moved) + " moved from where " + (found.moved === 1 ? "it is" : "they are") + " in the file") + ". ") +
      audit +
      (found.repeated.length > 0
        ? " More than one saved column would be named " +
          found.repeated
            .slice(0, 3)
            .map(function (name) {
              return '"' + name + '"';
            })
            .join(", ") +
          (found.repeated.length > 3 ? " and " + count.format(found.repeated.length - 3) + " more" : "") +
          ". Most imports need every name once."
        : "");
  }

  // focus: { source, way } puts the focus back on a move button of the column
  // that was moved, since the list is built again.
  function renderOutmap(focus) {
    var list = byId("outmap-columns");
    list.textContent = "";
    var last = state.outmap.columns.length - 1;
    var target = null;
    state.outmap.columns.forEach(function (column, position) {
      var header = state.headers[column.source];
      var item = make("li", "outmap-row");
      var label = make("label", "", header);
      var input = make("input");
      input.type = "text";
      input.id = "outmap-name-" + column.source;
      input.maxLength = window.DedupeOutmap.MAX_NAME;
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = column.name;
      input.placeholder = header;
      label.htmlFor = input.id;
      input.addEventListener("change", function () {
        state.outmap = window.DedupeOutmap.rename(state.outmap, position, input.value, state.headers);
        input.value = state.outmap.columns[position].name;
        refreshOutmap();
      });
      item.appendChild(label);
      item.appendChild(input);
      var buttons = make("span", "outmap-moves");
      [
        { way: -1, text: "Up", off: position === 0 },
        { way: 1, text: "Down", off: position === last },
      ].forEach(function (choice) {
        var button = make("button", "button", choice.text);
        button.type = "button";
        button.disabled = choice.off;
        button.setAttribute("aria-label", "Move " + header + " " + (choice.way < 0 ? "up" : "down"));
        button.addEventListener("click", function () {
          state.outmap = window.DedupeOutmap.move(state.outmap, position, choice.way);
          renderOutmap({ source: column.source, way: choice.way });
          byId("outmap-status").textContent = header + " is now column " + count.format(position + choice.way + 1) + " of " + count.format(last + 1) + ".";
        });
        buttons.appendChild(button);
        if (focus && focus.source === column.source && (focus.way === choice.way || target === null) && !choice.off) target = button;
      });
      item.appendChild(buttons);
      list.appendChild(item);
    });
    refreshOutmap();
    if (target) target.focus();
  }

  // Reads a column mapping saved from this page and puts it on the columns
  // of the file on screen. Only names, the order and the audit choice are read.
  function loadOutmap(text, fileName) {
    if (!state.outmap) return;
    var read = window.DedupeOutmap.parse(text, state.headers);
    if (!read.ok) {
      byId("outmap-status").textContent = "";
      showError("outmap-error", read.message);
      return;
    }
    showError("outmap-error", "");
    state.outmap = read.mapping;
    byId("outmap-drop").checked = read.mapping.dropAudit;
    renderOutmap();
    byId("outmap-status").textContent =
      "Loaded " + fileName + ": " + plural(read.matched, "column", "columns") + " of this file named and ordered." +
      (read.unknown > 0 ? " " + plural(read.unknown, "column", "columns") + " in the mapping " + (read.unknown === 1 ? "is" : "are") + " not in this file and " + (read.unknown === 1 ? "was" : "were") + " left out." : "") +
      (read.added > 0 ? " " + plural(read.added, "column", "columns") + " of this file " + (read.added === 1 ? "is" : "are") + " not in the mapping and " + (read.added === 1 ? "follows" : "follow") + " at the end." : "") +
      (read.skipped > 0 ? " " + plural(read.skipped, "entry", "entries") + " could not be read." : "");
  }

  // Steps 4 and 5 each take one more file. Their large jobs are done in a
  // second copy of the same worker, so the rows the first copy holds for the
  // main file are left alone. Each job has a way to be done in the page too,
  // for when the worker cannot start or fails.
  var side = null;
  var sideJobs = new Map();
  var sideTickets = 0;

  function stopSide() {
    if (side) side.terminate();
    side = null;
  }

  // Does a job in the page. It says so first and lets the message reach the
  // screen, because the page cannot respond while it works.
  function sideHere(job) {
    byId(job.lane.replace("-read", "") + "-status").textContent = "Working in the page. It will not respond for a moment.";
    requestAnimationFrame(function () {
      setTimeout(function () {
        job.done(job.here());
      }, 0);
    });
  }

  function sideBroke(event) {
    if (event) event.preventDefault();
    stopSide();
    var jobs = Array.from(sideJobs.values());
    sideJobs.clear();
    jobs.forEach(sideHere);
  }

  function sideReply(event) {
    var reply = event.data;
    var job = sideJobs.get(reply.ticket);
    if (!job) return;
    // The rows of a file come back in pieces, then the rest.
    if (reply.rows) {
      reply.rows.forEach(function (row) {
        job.rows.push(row);
      });
      return;
    }
    sideJobs.delete(reply.ticket);
    var answer = reply.table || reply.cross || reply.trend;
    if (reply.failed || !answer || (reply.table && reply.table.ok && reply.table.count !== job.rows.length)) {
      sideHere(job);
      return;
    }
    if (reply.table && reply.table.ok) answer.rows = job.rows;
    job.done(answer);
  }

  function sideSend(ticket) {
    var job = sideJobs.get(ticket);
    if (!job) return;
    job.rows = [];
    try {
      if (!side) {
        side = newWorker();
        side.onmessage = sideReply;
        side.onerror = sideBroke;
      }
      job.send(ticket);
    } catch (error) {
      sideBroke(null);
    }
  }

  // Drops the job of one kind that is still being worked on, if there is one.
  // The worker is started again for the jobs of other kinds it had.
  function cancelSide(lane) {
    var found = false;
    sideJobs.forEach(function (job, ticket) {
      if (job.lane !== lane) return;
      sideJobs.delete(ticket);
      found = true;
    });
    if (!found) return;
    stopSide();
    Array.from(sideJobs.keys()).forEach(sideSend);
  }

  // lane: what kind of job it is. A newer job of a kind replaces the older one.
  // send: posts the job to the worker. here: does it in the page instead.
  // done: is given the answer either way.
  function sideWork(lane, send, here, done) {
    cancelSide(lane);
    var ticket = ++sideTickets;
    sideJobs.set(ticket, { lane: lane, send: send, here: here, done: done, rows: [] });
    sideSend(ticket);
  }

  // Counts the files asked for in steps 4 and 5, so a slow read that is no
  // longer wanted is dropped when it finishes.
  var secondLoads = { cross: 0, trend: 0 };

  function secondFailed(lane, message) {
    showError(lane + "-error", message);
    byId(lane + "-status").textContent = "";
    byId(lane + "-results").hidden = true;
  }

  // Reads the file chosen in step 4 ("cross") or step 5 ("trend"): CSV text or
  // the first sheet of an .xlsx workbook, under the same size and row limits
  // as the first file. done is given the table and the file's name.
  function readSecond(file, lane, done) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      showError(lane + "-error", "That file is over 50 MB. Export fewer columns or split it, then try again.");
      return;
    }
    var turn = ++secondLoads[lane];
    cancelSide(lane + "-read");
    showError(lane + "-error", "");
    byId(lane + "-status").textContent = "Reading " + file.name + "...";
    function failed(message) {
      if (turn === secondLoads[lane]) secondFailed(lane, message);
    }
    var reader = new FileReader();
    reader.onload = function () {
      if (turn !== secondLoads[lane]) return;
      var bytes = new Uint8Array(reader.result);
      var xlsx = window.DedupeXlsx;
      if (xlsx && xlsx.looksLikeXlsx(bytes)) {
        window.DedupeXlsx.read(bytes, { sheetIndex: 0, maxRows: MAX_ROWS })
          .then(function (result) {
            if (turn !== secondLoads[lane]) return;
            if (!result.ok) {
              failed(result.message);
              return;
            }
            done(window.DedupeCsv.fromRows(result.rows, result.truncated), file.name + (result.sheets.length > 1 ? ', sheet "' + result.sheet + '"' : ""));
          })
          .catch(function () {
            failed("That file could not be read.");
          });
        return;
      }
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        failed("This browser cannot unpack .xlsx files. Use a current browser, or save the sheet as CSV.");
        return;
      }
      if (xlsx && xlsx.looksLikeOldWorkbook(bytes)) {
        failed("That looks like an old .xls file or a password protected workbook. Save it as .xlsx or CSV and try again.");
        return;
      }
      var text = decodeText(bytes);
      function here() {
        return window.DedupeCsv.parse(text, { maxRows: MAX_ROWS });
      }
      function finished(table) {
        if (turn === secondLoads[lane]) done(table, file.name);
      }
      if (file.size < READ_AWAY_FROM || typeof Worker === "undefined") {
        finished(here());
        return;
      }
      byId(lane + "-status").textContent = "Reading " + file.name + " in the background. You can keep using the page.";
      sideWork(
        lane + "-read",
        function (ticket) {
          side.postMessage({ ticket: ticket, text: text, maxRows: MAX_ROWS });
        },
        here,
        finished,
      );
    };
    reader.onerror = function () {
      failed("That file could not be read.");
    };
    // The bytes stay in this page. Nothing here can send them anywhere.
    reader.readAsArrayBuffer(file);
  }

  // Step 4: a second file, matched against the first.
  var crossTurn = 0;

  // Lets go of the second file of step 4 and what was found with it. A new
  // main file starts with none, so its rows are never shown matched against a
  // file loaded for another one.
  function clearCross() {
    state.cross = null;
    crossTurn++;
    secondLoads.cross++;
    cancelSide("cross-read");
    cancelSide("cross");
    showError("cross-error", "");
    byId("cross-status").textContent = "";
    byId("cross-results").hidden = true;
  }

  function loadCross(table, fileName) {
    state.cross = null;
    crossTurn++;
    cancelSide("cross");
    if (!table.ok) {
      secondFailed("cross", table.message);
      return;
    }
    var map = guessColumns(table.headers);
    var found = TYPES.filter(function (type) {
      return map[type] >= 0;
    });
    if (found.length === 0) {
      secondFailed("cross", "No name, website, email, phone, or street address column was found in that file. Check its header row.");
      return;
    }
    showError("cross-error", "");
    state.cross = {
      fileName: fileName,
      headers: table.headers,
      rows: table.rows,
      truncated: table.truncated,
      map: map,
      found: found,
      said: fileName + ": " + count.format(table.rows.length) + " rows.",
    };
    state.crossShown = PAGE;
    byId("cross-filter").value = "all";
    var ids = byId("cross-id");
    ids.textContent = "";
    var noId = make("option", "", "Not used");
    noId.value = "-1";
    ids.appendChild(noId);
    table.headers.forEach(function (header, index) {
      var option = make("option", "", header);
      option.value = String(index);
      ids.appendChild(option);
    });
    ids.value = "-1";
    byId("cross-status").textContent = state.cross.said;
    runCross();
  }

  function runCross() {
    var cross = state.cross;
    if (!cross || !state.records) return;
    var turn = ++crossTurn;
    cancelSide("cross");
    var base = state.records;
    var incoming = toRecords(cross.rows, cross.map);
    // The ignore list holds for the second file too.
    var options = { emailDomains: emailDomains(mapping()), ignore: state.ignore.values, nicknames: nicknameLines(mapping()) };
    function here() {
      return window.DedupeCompare.check(base, incoming, options);
    }
    function show(result) {
      if (turn !== crossTurn || cross !== state.cross) return;
      byId("cross-status").textContent = cross.said;
      showCross(result);
    }
    if (base.length + incoming.length < BUSY_FROM || typeof Worker === "undefined") {
      show(here());
      return;
    }
    cross.result = null;
    byId("cross-results").hidden = true;
    byId("cross-status").textContent =
      "Matching " + count.format(incoming.length) + " rows against " + count.format(base.length) + " records in the background. You can keep using the page.";
    sideWork(
      "cross",
      function (ticket) {
        side.postMessage({ ticket: ticket, base: base, incoming: incoming, options: options });
      },
      here,
      show,
    );
  }

  function showCross(result) {
    var cross = state.cross;
    cross.result = result;
    var stats = result.stats;
    byId("cross-total").textContent = count.format(stats.incoming);
    byId("cross-matched").textContent = count.format(stats.matched);
    byId("cross-fresh").textContent = count.format(stats.fresh);
    byId("cross-share").textContent = Math.round(stats.shareMatched * 10) / 10 + "%";
    byId("cross-columns").textContent =
      "Compared on: " +
      cross.found
        .map(function (type) {
          return TYPE_LABELS[type] + " (" + cross.headers[cross.map[type]] + ")";
        })
        .join(", ") +
      ". A row counts as already in your file when any of these matches a record there." +
      (cross.truncated ? " Only the first " + count.format(MAX_ROWS) + " rows were read." : "");
    var more = 0;
    result.rows.forEach(function (entry) {
      more += entry.more;
    });
    byId("cross-pairs").textContent =
      plural(stats.pairs, "matched pair", "matched pairs") +
      ". A pair is one row of the second file and one record of the first file it matches." +
      (more > 0 ? " " + plural(more, "more match", "more matches") + " past the first " + window.DedupeCompare.MAX_MATCHES + " for a row are not listed." : "");
    byId("cross-export-pairs").disabled = stats.pairs === 0;
    byId("cross-results").hidden = false;
    renderCross();
  }

  function crossWhy(entry) {
    return entry.reasons
      .map(function (reason) {
        return reason.label + ": " + reason.value;
      })
      .join("; ");
  }

  // The rows of the first file one row of the second matches, as text.
  function crossRows(entry) {
    return (
      entry.matches
        .map(function (found) {
          return found.index + 2;
        })
        .join(", ") + (entry.more > 0 ? " and " + count.format(entry.more) + " more" : "")
    );
  }

  function visibleCross() {
    var filter = byId("cross-filter").value;
    var list = [];
    state.cross.result.rows.forEach(function (entry, index) {
      if (filter === "all" || (filter === "matched") === entry.matched) list.push(index);
    });
    return list;
  }

  function renderCross() {
    var cross = state.cross;
    if (!cross || !cross.result) return;
    var columns = [];
    cross.found.forEach(function (type) {
      if (columns.indexOf(cross.map[type]) === -1) columns.push(cross.map[type]);
    });
    var head = byId("cross-head");
    head.textContent = "";
    ["Row", "Status", "Matches rows", "Why"].forEach(function (title) {
      head.appendChild(make("th", "", title));
    });
    columns.forEach(function (column) {
      head.appendChild(make("th", "", cross.headers[column]));
    });
    var body = byId("cross-rows");
    body.textContent = "";
    var visible = visibleCross();
    visible.slice(0, state.crossShown).forEach(function (index) {
      var entry = cross.result.rows[index];
      var row = make("tr");
      row.appendChild(make("td", "", String(index + 2)));
      var status = make("td");
      status.appendChild(make("span", entry.matched ? "merge" : "keep", entry.matched ? "Already in your file" : "New"));
      row.appendChild(status);
      row.appendChild(make("td", "", crossRows(entry)));
      row.appendChild(make("td", "", crossWhy(entry)));
      columns.forEach(function (column) {
        row.appendChild(make("td", "", cross.rows[index][column]));
      });
      body.appendChild(row);
    });
    var left = visible.length - state.crossShown;
    byId("cross-more").hidden = left <= 0;
    byId("cross-more").textContent = "Show " + Math.min(PAGE, left) + " more rows (" + count.format(left) + " left)";
  }

  // Saves a file built in the page straight to the device.
  function saveFile(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var link = make("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  // Every CSV download goes through here, where formula cells are neutralized.
  function download(rows, fileName) {
    saveFile(new Blob(["\ufeff" + window.DedupeCsv.serialize(rows)], { type: "text/csv;charset=utf-8" }), fileName);
  }

  // The one download that is not CSV: the column mapping, as JSON text. It
  // holds column names and nothing from the records.
  function saveOutmap() {
    if (!state.outmap) return;
    saveFile(new Blob([window.DedupeOutmap.serialize(state.outmap, state.headers)], { type: "application/json" }), "merged-records-columns.json");
    byId("outmap-status").textContent = "Column mapping saved as merged-records-columns.json.";
  }

  function exportCross() {
    var cross = state.cross;
    if (!cross || !cross.result) return;
    var rows = [["Status", "Matches row in first file", "Why", "All matching rows in first file"].concat(cross.headers)];
    visibleCross().forEach(function (index) {
      var entry = cross.result.rows[index];
      rows.push(
        [entry.matched ? "Already in your file" : "New", entry.matched ? entry.baseIndex + 2 : "", crossWhy(entry), crossRows(entry)].concat(cross.rows[index]),
      );
    });
    download(rows, "checked-list.csv");
  }

  // One row for each matched pair: a row of the second file and a record of
  // the first file it matches, with the record ID of each when a column for
  // it is chosen. It covers every matched row, whatever the filter shows.
  function exportPairs() {
    var cross = state.cross;
    if (!cross || !cross.result) return;
    var firstId = Number(byId("col-id").value);
    var secondId = Number(byId("cross-id").value);
    var rows = [["Second file row", "Second file ID", "First file row", "First file ID", "Why"]];
    cross.result.rows.forEach(function (entry, index) {
      entry.matches.forEach(function (found) {
        rows.push([
          index + 2,
          secondId >= 0 ? cross.rows[index][secondId] : "",
          found.index + 2,
          firstId >= 0 ? state.rows[found.index][firstId] : "",
          found.why.join("; "),
        ]);
      });
    });
    download(rows, "matched-pairs.csv");
  }

  // Step 5: an earlier export of the same records, compared with this one.
  var trendTurn = 0;
  var TREND_LABELS = { new: "New", resolved: "Resolved", changed: "Changed", same: "Unchanged" };
  // The most row numbers listed for one group in the table on the page.
  var MAX_TREND_ROWS = 10;

  function clearTrend() {
    state.trend = null;
    trendTurn++;
    secondLoads.trend++;
    cancelSide("trend-read");
    cancelSide("trend");
    showError("trend-error", "");
    byId("trend-status").textContent = "";
    byId("trend-results").hidden = true;
  }

  function loadTrend(table, fileName) {
    state.trend = null;
    trendTurn++;
    cancelSide("trend");
    if (!table.ok) {
      secondFailed("trend", table.message);
      return;
    }
    showError("trend-error", "");
    state.trend = {
      fileName: fileName,
      headers: table.headers,
      rows: table.rows,
      truncated: table.truncated,
      said: fileName + ": " + count.format(table.rows.length) + " records.",
    };
    state.trendShown = PAGE;
    byId("trend-filter").value = "all";
    byId("trend-status").textContent = state.trend.said;
    runTrend();
  }

  function runTrend() {
    var trend = state.trend;
    if (!trend || !state.result) return;
    var turn = ++trendTurn;
    cancelSide("trend");
    trend.result = null;
    // The columns chosen in step 2 are found in the earlier export by header.
    var map = mapping();
    var idColumn = Number(byId("col-id").value);
    var missing = [];
    function find(column) {
      var at = window.DedupeCompare.sameColumn(state.headers, column, trend.headers);
      var name = '"' + String(state.headers[column]).slice(0, 80) + '"';
      if (at < 0 && missing.indexOf(name) === -1) missing.push(name);
      return at;
    }
    var thenMap = {};
    TYPES.forEach(function (type) {
      thenMap[type] = map[type] >= 0 ? find(map[type]) : -1;
    });
    var thenId = idColumn >= 0 ? find(idColumn) : -1;
    byId("trend-status").textContent = trend.said;
    if (missing.length > 0) {
      showError(
        "trend-error",
        "The earlier export has no column named " + missing.join(", ") + ". Both exports need the columns chosen in step 2, under the same headers.",
      );
      byId("trend-results").hidden = true;
      return;
    }
    showError("trend-error", "");
    var groups = state.result.groups;
    var then = {
      records: toRecords(trend.rows, thenMap),
      ids:
        thenId >= 0
          ? trend.rows.map(function (row) {
              return row[thenId];
            })
          : null,
    };
    var now = {
      records: state.records,
      ids:
        idColumn >= 0
          ? state.rows.map(function (row) {
              return row[idColumn];
            })
          : null,
      groups: groups.map(function (group) {
        return { members: group.members, confidence: group.confidence };
      }),
    };
    var options = state.compared;
    function here() {
      return window.DedupeCompare.trend(then, now, options);
    }
    function show(result) {
      if (turn !== trendTurn || trend !== state.trend) return;
      byId("trend-status").textContent = trend.said;
      trend.result = result;
      trend.groups = groups;
      trend.idName = idColumn >= 0 ? state.headers[idColumn] : "";
      showTrend();
    }
    if (trend.rows.length + state.rows.length < BUSY_FROM || typeof Worker === "undefined") {
      show(here());
      return;
    }
    byId("trend-results").hidden = true;
    byId("trend-status").textContent =
      "Comparing with " + count.format(trend.rows.length) + " earlier records in the background. You can keep using the page.";
    sideWork(
      "trend",
      function (ticket) {
        side.postMessage({ ticket: ticket, then: then, now: now, options: options });
      },
      here,
      show,
    );
  }

  function showTrend() {
    var trend = state.trend;
    var result = trend.result;
    byId("trend-verdict").textContent = window.DedupeCompare.verdict(result, function (value) {
      return count.format(value);
    });
    byId("trend-then").textContent = count.format(result.then.groups);
    byId("trend-now").textContent = count.format(result.now.groups);
    byId("trend-new").textContent = count.format(result.counts.fresh);
    byId("trend-resolved").textContent = count.format(result.counts.resolved);
    byId("trend-detail").textContent =
      "Since the earlier export: " +
      plural(result.counts.fresh, "new group", "new groups") +
      ", " +
      count.format(result.counts.resolved) +
      " resolved, " +
      count.format(result.counts.changed) +
      " changed, " +
      count.format(result.counts.same) +
      " unchanged. Records in a duplicate group: " +
      count.format(result.then.recordsInGroups) +
      " of " +
      count.format(result.then.records) +
      " then, " +
      count.format(result.now.recordsInGroups) +
      " of " +
      count.format(result.now.records) +
      " now.";
    byId("trend-basis").textContent =
      (trend.idName !== ""
        ? 'Records are told apart by the record ID column "' + trend.idName + '".'
        : "Records are told apart by the cleaned values they are matched on, so a record edited since the earlier export counts as a different record. Choose a Record ID column in step 2 for a steadier comparison.") +
      (trend.truncated ? " Only the first " + count.format(MAX_ROWS) + " records of the earlier export were read." : "");
    byId("trend-results").hidden = false;
    renderTrend();
  }

  function visibleTrend() {
    var filter = byId("trend-filter").value;
    return state.trend.result.groups.filter(function (entry) {
      return filter === "all" || entry.status === filter;
    });
  }

  // The rows of the earlier export an entry's earlier groups hold.
  function trendRowsThen(entry) {
    var rows = [];
    entry.then.forEach(function (position) {
      state.trend.result.thenGroups[position].members.forEach(function (member) {
        rows.push(member + 2);
      });
    });
    return rows;
  }

  function trendRowsNow(entry) {
    if (entry.now < 0) return [];
    return state.trend.groups[entry.now].members.map(function (member) {
      return member + 2;
    });
  }

  function trendNote(entry) {
    var notes = [];
    if (entry.then.length > 1) notes.push("Joins " + count.format(entry.then.length) + " earlier groups");
    if (entry.added > 0) notes.push(plural(entry.added, "record", "records") + " not in the earlier export");
    if (entry.gone > 0) notes.push(plural(entry.gone, "record", "records") + " no longer in the file");
    return notes.join(". ");
  }

  function trendWhy(entry) {
    if (entry.now >= 0) return why(state.trend.groups[entry.now]);
    return state.trend.result.thenGroups[entry.then[0]].why.join("; ");
  }

  function shortList(rows) {
    return rows.slice(0, MAX_TREND_ROWS).join(", ") + (rows.length > MAX_TREND_ROWS ? " and " + count.format(rows.length - MAX_TREND_ROWS) + " more" : "");
  }

  function renderTrend() {
    var trend = state.trend;
    if (!trend || !trend.result) return;
    var body = byId("trend-rows");
    body.textContent = "";
    var visible = visibleTrend();
    visible.slice(0, state.trendShown).forEach(function (entry) {
      var row = make("tr");
      var status = make("td");
      status.appendChild(make("span", entry.status === "new" ? "merge" : entry.status === "resolved" ? "keep" : "", TREND_LABELS[entry.status]));
      row.appendChild(status);
      row.appendChild(make("td", "", entry.now >= 0 ? String(entry.now + 1) : ""));
      row.appendChild(make("td", "", entry.then.length > 0 ? count.format(entry.recordsThen) : ""));
      row.appendChild(make("td", "", entry.now >= 0 ? count.format(entry.recordsNow) : ""));
      row.appendChild(make("td", "", shortList(trendRowsNow(entry))));
      row.appendChild(make("td", "", shortList(trendRowsThen(entry))));
      row.appendChild(make("td", "", trendNote(entry)));
      row.appendChild(make("td", "", trendWhy(entry)));
      body.appendChild(row);
    });
    byId("trend-shown").textContent =
      "Showing " + count.format(visible.length) + " of " + plural(trend.result.groups.length, "group", "groups") + ".";
    var left = visible.length - state.trendShown;
    byId("trend-more").hidden = left <= 0;
    byId("trend-more").textContent = "Show " + Math.min(PAGE, left) + " more groups (" + count.format(left) + " left)";
  }

  // One row for each group shown, in either export.
  function exportTrend() {
    var trend = state.trend;
    if (!trend || !trend.result) return;
    var rows = [
      [
        "Status",
        "Group now",
        "Group key now",
        "Group keys then",
        "Records then",
        "Records now",
        "Rows now",
        "Rows then",
        "Records not in the earlier export",
        "Records no longer in the file",
        "Why",
      ],
    ];
    visibleTrend().forEach(function (entry) {
      rows.push([
        TREND_LABELS[entry.status],
        entry.now >= 0 ? entry.now + 1 : "",
        entry.key,
        entry.thenKeys.join("; "),
        entry.then.length > 0 ? entry.recordsThen : "",
        entry.now >= 0 ? entry.recordsNow : "",
        trendRowsNow(entry).join(", "),
        trendRowsThen(entry).join(", "),
        entry.added,
        entry.gone,
        trendWhy(entry),
      ]);
    });
    download(rows, "duplicate-trend.csv");
  }

  // Marks one record in each group as the one to keep.
  function chooseKeepers() {
    var rule = byId("keep-rule").value;
    refreshRules();
    var keepers = window.DedupeMatch.chooseKeepers(state.result.groups, state.rows, {
      rule: rule,
      dateColumn: Number(byId("keep-date").value),
    });
    state.result.groups.forEach(function (group, index) {
      group.keeper = keepers[index];
    });
  }

  // Why the record marked "Keep" is the suggested one, in words.
  function keeperWhy(group) {
    var dateColumn = Number(byId("keep-date").value);
    return window.DedupeMerge.keeperWhy(state.rows, group.members, group.keeper, {
      rule: byId("keep-rule").value,
      dateColumn: dateColumn,
      dateName: state.headers[dateColumn],
    });
  }

  function action(group, member) {
    if (group.decision === "not") return "Leave as is";
    return member === group.keeper ? "Keep" : "Merge into row " + (group.keeper + 2);
  }

  function decisionLabel(group) {
    return DECISIONS.filter(function (decision) {
      return decision.value === group.decision;
    })[0].label;
  }

  // What a decision is stored under: the rows in the group.
  function memberKey(group) {
    return group.members.join(",");
  }

  function storeDecision(group, value) {
    group.decision = value;
    var key = memberKey(group);
    if (value === "") state.decisions.delete(key);
    else state.decisions.set(key, value);
  }

  // Sets a decision on each group given and remembers what each one was, as
  // one action that "Undo" can take back. Returns how many groups changed.
  function decide(kind, entries) {
    var changed = state.history.record(
      kind,
      entries.map(function (entry) {
        return { key: memberKey(entry.group), before: entry.group.decision, after: entry.decision };
      }),
    );
    entries.forEach(function (entry) {
      storeDecision(entry.group, entry.decision);
    });
    return changed;
  }

  function setDecision(group, value) {
    decide("single", [{ group: group, decision: value }]);
    byId("bulk-status").textContent = "";
    renderDecisionCounts();
    renderBreakdown();
    refreshBulk(visibleGroups());
  }

  // The bulk button says how many groups it would mark, and is switched off
  // at none. Undo is switched off when there is nothing to take back.
  function refreshBulk(shown) {
    var targets = window.DedupeReview.bulkTargets(shown).length;
    var bulk = byId("bulk-merge");
    bulk.textContent = "Mark all shown strong matches as merge (" + count.format(targets) + ")";
    bulk.disabled = targets === 0;
    byId("undo").disabled = state.history.size() === 0;
  }

  // A button that is switched off cannot hold the keyboard focus, so the
  // focus moves to the first of these that can.
  function focusFirst(ids) {
    for (var i = 0; i < ids.length; i++) {
      if (!byId(ids[i]).disabled) {
        byId(ids[i]).focus();
        return;
      }
    }
  }

  // Marks every strong match left by the search and filters as "Merge", on
  // every page of the list. Groups already decided are left as they are.
  function bulkMerge() {
    if (!state.result) return;
    var shown = visibleGroups();
    var targets = window.DedupeReview.bulkTargets(shown);
    if (targets.length === 0) return;
    var strong = shown.filter(function (group) {
      return group.confidence === "strong";
    }).length;
    decide(
      "bulk",
      targets.map(function (group) {
        return { group: group, decision: "merge" };
      }),
    );
    renderDecisionCounts();
    renderBreakdown();
    renderGroups();
    byId("bulk-status").textContent =
      "Marked " + plural(targets.length, "strong match", "strong matches") + ' as "Merge".' +
      (strong > targets.length
        ? " " + plural(strong - targets.length, "strong match was", "strong matches were") + " already decided and left as " + (strong - targets.length === 1 ? "it was." : "they were.")
        : "") +
      ' Press "Undo last decision" to take it back.';
    focusFirst(["undo", "search"]);
  }

  // Takes back the last decision action: one group marked by hand, a bulk
  // mark, or a decisions file loaded. Each group goes back to what it was.
  function undoDecision() {
    if (!state.result) return;
    var action = state.history.undo();
    if (!action) return;
    var byKey = new Map();
    state.result.groups.forEach(function (group) {
      byKey.set(memberKey(group), group);
    });
    action.changes.forEach(function (change) {
      if (change.before === "") state.decisions.delete(change.key);
      else state.decisions.set(change.key, change.before);
      // A group that is not on screen now, because a setting changed, gets
      // its earlier decision back if it comes back.
      var group = byKey.get(change.key);
      if (group) group.decision = change.before;
    });
    renderDecisionCounts();
    renderBreakdown();
    renderGroups();
    var kinds = { single: "the last decision", bulk: "the bulk mark", load: "the decisions file" };
    byId("bulk-status").textContent =
      "Took back " + kinds[action.kind] + ": " +
      plural(action.changes.length, "group is", "groups are") + " back to what " + (action.changes.length === 1 ? "it was" : "they were") + ". " +
      (state.history.size() === 0 ? "Nothing more to undo." : plural(state.history.size(), "earlier action", "earlier actions") + " can still be undone.");
    focusFirst(["undo", "bulk-merge", "search"]);
  }

  // Puts back the decisions in a file saved earlier: this page's decisions
  // file or groups file, or a groups file with "not a duplicate" typed in its
  // Decision column. Only the group key and the decision are read. A decision
  // goes back on the group that has the same key today.
  function loadDecisions(text, fileName) {
    var status = byId("decisions-status");
    status.textContent = "";
    if (!state.result) return;
    var parsed = window.DedupeCsv.parse(text, { maxRows: MAX_ROWS });
    var read = parsed.ok ? window.DedupeKeys.readDecisions(parsed.headers, parsed.rows) : parsed;
    if (!read.ok) {
      showError("decisions-error", read.message);
      return;
    }
    showError("decisions-error", "");
    var found = window.DedupeKeys.matchDecisions(state.result.groups, read.decisions);
    decide("load", found.restored);
    byId("bulk-status").textContent = "";
    renderDecisionCounts();
    renderBreakdown();
    renderGroups();
    status.textContent =
      "Restored " + plural(found.restored.length, "decision", "decisions") + " from " + fileName + ". " +
      plural(found.unmatched, "key", "keys") + " in the file matched no group here." +
      window.DedupeKeys.unmatchedHint(found.unmatched, Number(byId("col-id").value) >= 0) +
      (read.notUnderstood > 0
        ? " " + plural(read.notUnderstood, "other decision was", "other decisions were") + " not understood and ignored."
        : "") +
      (parsed.truncated ? " Only the first " + count.format(MAX_ROWS) + " rows were read." : "");
  }

  function renderDecisionCounts() {
    var totals = { "": 0, merge: 0, not: 0 };
    state.result.groups.forEach(function (group) {
      totals[group.decision]++;
    });
    byId("decision-counts").textContent =
      "Decisions so far: " +
      DECISIONS.map(function (decision) {
        return decision.label + " " + count.format(totals[decision.value]);
      }).join(", ") +
      ".";
  }

  // Duplicates counted for each value of one column, such as owner or source.
  // Groups marked "Not a duplicate" are not counted.
  function renderBreakdown() {
    var column = Number(byId("breakdown-column").value);
    byId("breakdown-results").hidden = column < 0;
    if (column < 0 || !state.result) return;
    var inGroup = new Uint8Array(state.rows.length);
    state.result.groups.forEach(function (group) {
      if (group.decision === "not") return;
      group.members.forEach(function (member) {
        inGroup[member] = 1;
      });
    });
    var result = window.DedupeBreakdown.countByColumn(state.rows, column, inGroup, { limit: MAX_BREAKDOWN });
    byId("breakdown-head").textContent = state.headers[column];
    var body = byId("breakdown-rows");
    body.textContent = "";
    result.rows.forEach(function (entry) {
      var row = make("tr");
      row.appendChild(make("th", "", entry.blank ? "(blank)" : entry.value));
      row.appendChild(make("td", "", count.format(entry.records)));
      row.appendChild(make("td", "", count.format(entry.duplicates)));
      row.appendChild(make("td", "", Math.round(entry.share * 10) / 10 + "%"));
      body.appendChild(row);
    });
    var note = byId("breakdown-note");
    note.hidden = result.omitted.values === 0;
    note.textContent =
      "Showing the " + MAX_BREAKDOWN + " values with the most duplicates. " +
      plural(result.omitted.values, "more value is", "more values are") + " not shown. " +
      (result.omitted.values === 1 ? "It holds " : "They hold ") +
      plural(result.omitted.records, "record", "records") + ", " +
      count.format(result.omitted.duplicates) + " in a duplicate group.";
  }

  function why(group) {
    return group.reasons
      .map(function (reason) {
        return reason.label + ": " + reason.value;
      })
      .join("; ");
  }

  // Shows the cleaned values that tied the records of one group, and the rows
  // each value is on. It is worked out from the group's own records in this
  // page, whether the comparison ran here or in the background worker, and
  // only when the section is opened, so a long list of groups stays light.
  function renderWhy(container, group) {
    var found = window.DedupeExplain.groupWhy(group, state.records, state.compared);
    container.textContent = "";
    var list = make("ul", "why-list");
    found.ties.forEach(function (tie) {
      var item = make("li");
      item.appendChild(make("span", "why-label", tie.label));
      item.appendChild(document.createTextNode(" "));
      item.appendChild(make("code", "why-value", tie.value));
      item.appendChild(document.createTextNode(" on rows " + window.DedupeExplain.listRows(tie.rows)));
      list.appendChild(item);
    });
    container.appendChild(list);
    container.appendChild(
      make(
        "p",
        "help",
        "These are the cleaned values the records were compared on, not the cells as typed. " +
          (group.confidence === "strong"
            ? "Strong match: every record is tied by a shared email, or by two different kinds of value."
            : "Needs review: the records are not all tied by a shared email or by two different kinds of value.") +
          (found.partial ? " Some values are on only part of the group." : ""),
      ),
    );
    if (found.swapped) {
      container.appendChild(
        make(
          "p",
          "help",
          "Nicknames: " +
            found.swapped
              .slice(0, MAX_OTHERS)
              .map(function (swap) {
                return "the first name on row " + swap.row + " (" + swap.from + ") was compared as " + swap.to;
              })
              .join(", ") +
            (found.swapped.length > MAX_OTHERS ? ", and " + count.format(found.swapped.length - MAX_OTHERS) + " more" : "") +
            ".",
        ),
      );
    }
  }

  // Puts a short Markdown summary of the audit on the clipboard when the
  // button is pressed. The page writes to the clipboard and never reads it.
  // When the browser does not allow the copy, the text is shown to select.
  function copySummary() {
    if (!state.result) return;
    var text = window.DedupeExplain.markdownSummary({
      fileName: state.fileName,
      rows: state.rows.length,
      truncated: state.truncated,
      stats: state.result.stats,
      groups: state.result.groups,
      ignored: state.ignore.values.length,
      headers: state.headers,
      fill: state.fill,
    });
    var status = byId("copy-status");
    var fallback = byId("copy-fallback");
    function copied() {
      fallback.hidden = true;
      status.textContent =
        "Summary copied: " + plural(Math.min(state.result.groups.length, window.DedupeExplain.MAX_GROUPS), "group", "groups") +
        ", " + count.format(text.length) + " characters of Markdown.";
    }
    function showText() {
      status.textContent = "";
      byId("copy-text").value = text;
      fallback.hidden = false;
      byId("copy-text").focus();
      byId("copy-text").select();
    }
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      showText();
      return;
    }
    navigator.clipboard.writeText(text).then(copied, showText);
  }

  // The single record a merge of this group would produce.
  function merged(group, map) {
    return window.DedupeMerge.mergeGroup(state.rows, group.members, group.keeper, map, {
      ignore: state.expected,
      prefer: keepRules(),
      dateColumn: Number(byId("keep-date").value),
    });
  }

  function ruleLabel(value) {
    return window.DedupeMerge.KEEP_RULES.filter(function (rule) {
      return rule.value === value;
    })[0].label.toLowerCase();
  }

  function plural(number, one, many) {
    return count.format(number) + " " + (number === 1 ? one : many);
  }

  // Built only when a preview is opened, so a long list of groups stays light.
  function renderPreview(container, group, map) {
    var result = merged(group, map);
    container.textContent = "";
    container.appendChild(
      make(
        "p",
        "help",
        "Merging " + plural(group.members.length, "record", "records") + " into row " + (group.keeper + 2) + ". " +
          plural(result.filled, "field", "fields") + " filled from other rows. " +
          plural(result.conflicts, "conflict", "conflicts") + ". In a conflict the kept record's value wins." +
          (result.settled > 0 ? " " + plural(result.settled, "field", "fields") + " chosen by a keep rule." : "") +
          (result.expected > 0
            ? " " + plural(result.expected, "field differs", "fields differ") + " as expected and " + (result.expected === 1 ? "is" : "are") + " not counted."
            : ""),
      ),
    );
    var wrap = make("div", "table-wrap");
    var table = make("table");
    var headRow = make("tr");
    ["Field", "Merged value", "Came from", "Conflict"].forEach(function (title) {
      headRow.appendChild(make("th", "", title));
    });
    var thead = make("thead");
    thead.appendChild(headRow);
    table.appendChild(thead);
    var body = make("tbody");
    result.fields.forEach(function (field, column) {
      var row = make("tr");
      row.appendChild(make("th", "", state.headers[column]));
      row.appendChild(make("td", "", field.value));
      var source = make("td");
      if (field.source === "filled") source.appendChild(make("span", "filled", "Filled from row " + (field.from + 2)));
      else if (field.source === "rule") source.appendChild(make("span", "filled", "Row " + (field.from + 2) + ", by keep rule"));
      else source.textContent = field.source === "keeper" ? "Row " + (field.from + 2) + " (kept)" : "Empty in every row";
      row.appendChild(source);
      var conflict = make("td");
      if (field.conflict || field.expected || (field.settled && field.others.length > 0)) {
        conflict.appendChild(
          field.conflict
            ? make("span", "conflict", "Conflict")
            : make("span", "expected-tag", field.settled ? "Settled by keep rule: " + ruleLabel(field.rule) : "Expected to differ"),
        );
        var others = make("ul", "others");
        if (field.unread.length > 0) {
          others.appendChild(
            make(
              "li",
              "",
              "The keep rule (" + ruleLabel(field.rule) + ") settled nothing: the date on " +
                (field.unread.length === 1 ? "row " : "rows ") +
                window.DedupeExplain.listRows(
                  field.unread.map(function (row) {
                    return row + 2;
                  }),
                ) +
                " could not be read, so the " + (field.rule === "newest" ? "newest" : "oldest") + " record is not known. The kept value stays. Check this field by hand.",
            ),
          );
        } else if (field.conflict && field.rule) others.appendChild(make("li", "", "The keep rule (" + ruleLabel(field.rule) + ") found a tie or nothing to go by, so the kept value stays."));
        field.others.slice(0, MAX_OTHERS).forEach(function (other) {
          others.appendChild(make("li", "", "Row " + (other.row + 2) + ": " + other.value));
        });
        if (field.others.length > MAX_OTHERS) {
          others.appendChild(make("li", "", "and " + count.format(field.others.length - MAX_OTHERS) + " more"));
        }
        conflict.appendChild(others);
      }
      row.appendChild(conflict);
      body.appendChild(row);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    container.appendChild(wrap);
  }

  function renderHealth(map) {
    var body = byId("health-rows");
    body.textContent = "";
    var total = state.rows.length;
    window.DedupeHealth.profile(state.headers, state.rows, map).forEach(function (column) {
      var row = make("tr");
      row.appendChild(make("td", "", column.header));
      row.appendChild(make("td", "", Math.round(column.fillRate) + "% (" + count.format(column.filled) + ")"));
      row.appendChild(make("td", "", count.format(column.empty)));
      row.appendChild(make("td", "", count.format(column.placeholders)));
      row.appendChild(
        make("td", "", column.problems > 0 ? count.format(column.problems) + " " + column.problemLabel : column.problemLabel ? "None" : ""),
      );
      body.appendChild(row);
    });
    byId("health").hidden = total === 0;
  }

  // "24 (88.9%)", or "no records" when there are none to take a share of.
  function fillCell(filled, total) {
    var share = window.DedupeHealth.share(filled, total);
    return share === null ? "no records" : count.format(filled) + " (" + share + "%)";
  }

  // How full each column is across the file, among the records in a
  // duplicate group, and among the rest.
  function renderFill() {
    var fill = state.fill;
    var body = byId("fill-rows");
    body.textContent = "";
    byId("fill").hidden = !fill || fill.records === 0;
    if (!fill) return;
    var outside = fill.records - fill.inGroups;
    byId("fill-note").textContent =
      plural(fill.records, "record", "records") + ": " + count.format(fill.inGroups) + " in a duplicate group, " + count.format(outside) + " outside." +
      (state.truncated ? " Only the first " + count.format(MAX_ROWS) + " records were read." : "");
    fill.columns.forEach(function (column, index) {
      var row = make("tr");
      row.appendChild(make("th", "", state.headers[index]));
      row.appendChild(make("td", "", fillCell(column.filled, fill.records)));
      row.appendChild(make("td", "", fillCell(column.inFilled, fill.inGroups)));
      row.appendChild(make("td", "", fillCell(column.filled - column.inFilled, outside)));
      body.appendChild(row);
    });
  }

  // One row for each column of the file, with the counts and the shares.
  function exportFill() {
    if (!state.result || !state.fill) return;
    download(window.DedupeHealth.fillTable(state.headers, state.fill), "field-fill-rates.csv");
  }

  // The groups left after the search box and the four filters.
  function visibleGroups() {
    return window.DedupeReview.filterGroups(state.result.groups, state.rows, {
      confidence: byId("filter").value,
      decision: byId("decision-filter").value,
      reason: byId("reason-filter").value,
      size: byId("size-filter").value,
      search: byId("search").value,
    });
  }

  // Says how many groups the search and filters leave, out of how many.
  function renderShownCount(shown) {
    var total = state.result.stats.groups;
    var note = byId("shown-count");
    note.hidden = total === 0;
    note.textContent =
      shown === total
        ? "Showing " + (total === 1 ? "the 1 group" : "all " + count.format(total) + " groups") + "."
        : "Showing " + count.format(shown) + " of " + plural(total, "group", "groups") +
          ". The groups, merged records and merge map downloads cover only the groups shown.";
  }

  function render() {
    var result = state.result;
    var stats = result.stats;
    byId("headline").textContent = count.format(stats.recordsInGroups);
    byId("headline-label").textContent =
      "Records that look like duplicates (" + (Math.round(stats.shareAffected * 10) / 10) + "% of the file)";
    byId("stat-records").textContent = count.format(stats.records);
    byId("stat-groups").textContent = count.format(stats.groups);
    byId("stat-strong").textContent = count.format(stats.strongGroups);
    byId("stat-extra").textContent = count.format(stats.extraRecords);

    var truncated = byId("truncated");
    truncated.hidden = !state.truncated;
    truncated.textContent = "Only the first " + count.format(MAX_ROWS) + " records were checked.";

    var common = byId("too-common");
    common.hidden = result.tooCommon.length === 0;
    byId("too-common-intro").textContent =
      "These values appear on too many records to be a useful signal, so they were ignored:";
    var list = byId("too-common-list");
    list.textContent = "";
    result.tooCommon.slice(0, 10).forEach(function (item) {
      list.appendChild(make("li", "", item.label.replace("Same ", "") + " " + item.value + " (" + count.format(item.count) + " records)"));
    });

    renderIgnored();
    renderNicknames();
    // A summary copied earlier is about an earlier comparison.
    byId("copy-status").textContent = "";
    byId("copy-fallback").hidden = true;
    byId("copy-text").value = "";

    byId("group-tools").hidden = stats.groups === 0;
    byId("map-note").hidden = stats.groups === 0;
    byId("outmap").hidden = stats.groups === 0;
    refreshMapNote();
    byId("review-help").hidden = stats.groups === 0;
    renderDecisionCounts();
    byId("none").hidden = stats.groups !== 0;
    renderGroups();
  }

  function renderGroups() {
    var map = mapping();
    // A column picked for two jobs is still shown once.
    var seenColumns = [];
    var shownTypes = TYPES.filter(function (type) {
      if (map[type] < 0 || seenColumns.indexOf(map[type]) !== -1) return false;
      seenColumns.push(map[type]);
      return true;
    });
    var groups = visibleGroups();
    var container = byId("groups");
    container.textContent = "";
    if (groups.length === 0 && state.result.stats.groups > 0) {
      container.appendChild(make("p", "help", "No groups match the search and filters."));
    }
    renderShownCount(groups.length);
    refreshBulk(groups);

    groups.slice(0, state.shown).forEach(function (group) {
      var card = make("article", "group");
      // The keyboard shortcuts move the focus from one card to the next.
      card.id = "group-" + group.number;
      card.tabIndex = -1;
      card.setAttribute("aria-labelledby", "group-title-" + group.number);
      var head = make("div", "group-head");
      var title = make("h3", "", "Group " + group.number + ": " + group.members.length + " records");
      title.id = "group-title-" + group.number;
      head.appendChild(title);
      head.appendChild(
        make("span", "badge badge-" + group.confidence, group.confidence === "strong" ? "Strong match" : "Needs review"),
      );
      card.appendChild(head);

      var reasons = make("ul", "reasons");
      group.reasons.forEach(function (reason) {
        reasons.appendChild(make("li", "", reason.label + ": " + reason.value));
      });
      card.appendChild(reasons);

      var wrap = make("div", "table-wrap");
      var table = make("table");
      var headRow = make("tr");
      headRow.appendChild(make("th", "", "Row"));
      headRow.appendChild(make("th", "", "Suggested"));
      shownTypes.forEach(function (type) {
        headRow.appendChild(make("th", "", state.headers[map[type]]));
      });
      var thead = make("thead");
      thead.appendChild(headRow);
      table.appendChild(thead);
      var body = make("tbody");
      var suggestions = [];
      var keepNote = null;
      // Run again when the decision changes, so the card never needs rebuilding.
      function showSuggestions() {
        suggestions.forEach(function (entry) {
          entry.node.className = entry.member === group.keeper && group.decision !== "not" ? "keep" : "merge";
          entry.node.textContent = action(group, entry.member);
        });
        // A group that is not a duplicate has no record to keep.
        if (keepNote) keepNote.hidden = group.decision === "not";
      }
      group.members.forEach(function (member) {
        var row = make("tr");
        // Row numbers match the file as a spreadsheet shows it: the header is row 1.
        row.appendChild(make("td", "", String(member + 2)));
        var suggested = make("td");
        var suggestion = make("span");
        suggestions.push({ node: suggestion, member: member });
        suggested.appendChild(suggestion);
        row.appendChild(suggested);
        shownTypes.forEach(function (type) {
          row.appendChild(make("td", "", state.rows[member][map[type]]));
        });
        body.appendChild(row);
      });
      table.appendChild(body);
      wrap.appendChild(table);
      card.appendChild(wrap);
      // The rule that picked the record to keep, with the numbers behind it.
      var kept = keeperWhy(group);
      keepNote = make("p", "help keep-why");
      keepNote.appendChild(make("span", "keep-why-label", "Suggested keep: row " + (group.keeper + 2) + "."));
      keepNote.appendChild(document.createTextNode(" " + kept.text));
      if (kept.unread.length > 0) keepNote.classList.add("keep-why-check");
      card.appendChild(keepNote);
      showSuggestions();

      var whyBox = make("details", "why");
      whyBox.appendChild(make("summary", "", "Why these matched"));
      var whyBody = make("div");
      whyBox.appendChild(whyBody);
      whyBox.addEventListener("toggle", function () {
        if (whyBox.open && !whyBody.firstChild) renderWhy(whyBody, group);
      });
      card.appendChild(whyBox);

      var choices = make("fieldset", "decision");
      choices.setAttribute("aria-label", "Decision for group " + group.number);
      choices.appendChild(make("legend", "", "Decision"));
      DECISIONS.forEach(function (decision) {
        var choice = make("span", "choice");
        var input = make("input");
        input.type = "radio";
        input.name = "decision-" + group.number;
        input.id = "decision-" + group.number + "-" + (decision.value || "none");
        input.checked = group.decision === decision.value;
        input.addEventListener("change", function () {
          if (!input.checked) return;
          setDecision(group, decision.value);
          showSuggestions();
        });
        var label = make("label", "", decision.label);
        label.htmlFor = input.id;
        choice.appendChild(input);
        choice.appendChild(label);
        choices.appendChild(choice);
      });
      card.appendChild(choices);

      var preview = make("details", "preview");
      preview.appendChild(make("summary", "", "Merge preview"));
      var previewBody = make("div");
      preview.appendChild(previewBody);
      preview.addEventListener("toggle", function () {
        if (preview.open && !previewBody.firstChild) renderPreview(previewBody, group, map);
      });
      card.appendChild(preview);
      container.appendChild(card);
    });

    var more = byId("more");
    var left = groups.length - state.shown;
    more.hidden = left <= 0;
    more.textContent = "Show " + Math.min(PAGE, left) + " more groups (" + count.format(left) + " left)";
  }

  // The card the keyboard shortcuts act on: the one holding the focus, or
  // the one last moved to.
  function currentCard() {
    var active = document.activeElement;
    var card = active && active.closest ? active.closest("article.group") : null;
    return card || (state.current ? byId("group-" + state.current) : null);
  }

  // Carries out one keyboard shortcut. "next" and "previous" move the focus
  // through the groups shown, bringing in the next page of the list when it
  // is needed. The other three press the decision button of the group the
  // focus is on, so a decision made by key takes the same path as a click.
  function shortcut(action) {
    var status = byId("shortcut-status");
    var groups = visibleGroups();
    if (groups.length === 0) {
      status.textContent = "No groups are shown.";
      return;
    }
    var card = currentCard();
    var number = card ? Number(card.id.slice("group-".length)) : 0;
    var at = -1;
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].number === number) at = i;
    }
    if (action === "next" || action === "previous") {
      var to = window.DedupeReview.step(at, groups.length, action === "next" ? 1 : -1);
      if (to >= state.shown) {
        state.shown += PAGE;
        renderGroups();
      }
      state.current = groups[to].number;
      byId("group-" + state.current).focus();
      status.textContent =
        to === at
          ? "Group " + state.current + " is the " + (action === "next" ? "last" : "first") + " group shown."
          : "Group " + state.current + ", " + count.format(to + 1) + " of " + count.format(groups.length) + " shown.";
      return;
    }
    if (at === -1) {
      status.textContent = "Press j to go to a group first.";
      return;
    }
    var value = action === "undecided" ? "" : action;
    state.current = number;
    byId("decision-" + number + "-" + (value || "none")).click();
    status.textContent = "Group " + number + ": " + decisionLabel(groups[at]) + ".";
  }

  // The download is built in the browser and saved straight to the device.
  function exportGroups() {
    if (!state.result) return;
    var rows = [["Group", "Match", "Why", "Suggested action", "Row in file", "Group key", "Decision"].concat(state.headers)];
    visibleGroups().forEach(function (group) {
      var reasons = why(group);
      // A group someone has decided on no longer needs the "Review first" warning.
      var reviewFirst = group.confidence !== "strong" && group.decision === "";
      group.members.forEach(function (member) {
        rows.push(
          [
            group.number,
            group.confidence === "strong" ? "Strong match" : "Needs review",
            reasons,
            (reviewFirst ? "Review first: " : "") + action(group, member),
            member + 2,
            group.key,
            decisionLabel(group),
          ].concat(
            state.rows[member],
          ),
        );
      });
    });
    download(rows, "duplicate-groups.csv");
  }

  // One row per group, so the reviewer's work can be kept. Every group is
  // listed, whatever the filters show.
  function exportDecisions() {
    if (!state.result) return;
    var rows = [["Group", "Group key", "Decision", "Match", "Why", "Row to keep", "Rows in group"]];
    state.result.groups.forEach(function (group) {
      rows.push([
        group.number,
        group.key,
        decisionLabel(group),
        group.confidence === "strong" ? "Strong match" : "Needs review",
        why(group),
        group.decision === "not" ? "" : group.keeper + 2,
        group.members
          .map(function (member) {
            return member + 2;
          })
          .join("; "),
      ]);
    });
    download(rows, "decisions.csv");
  }

  // One row per group: the record a merge would produce. Groups marked
  // "Not a duplicate" are left out.
  function exportMerged() {
    if (!state.result) return;
    var map = mapping();
    var rows = [
      ["Group", "Match", "Decision", "Kept row", "Merged rows", "Fields filled from other rows", "Conflicting fields", "Fields chosen by a keep rule"].concat(
        state.headers,
      ),
    ];
    visibleGroups().forEach(function (group) {
      if (group.decision === "not") return;
      var result = merged(group, map);
      var filled = [];
      var conflicts = [];
      var chosen = [];
      result.fields.forEach(function (field, column) {
        if (field.source === "filled") filled.push(state.headers[column] + " (row " + (field.from + 2) + ")");
        if (field.conflict) conflicts.push(state.headers[column]);
        // Only where the rule changed the value or had different values to choose between.
        if (field.settled && (field.source === "rule" || field.others.length > 0)) chosen.push(state.headers[column] + " (" + ruleLabel(field.rule) + ", row " + (field.from + 2) + ")");
      });
      rows.push(
        [
          group.number,
          group.confidence === "strong" ? "Strong match" : "Needs review",
          decisionLabel(group),
          group.keeper + 2,
          group.members
            .filter(function (member) {
              return member !== group.keeper;
            })
            .map(function (member) {
              return member + 2;
            })
            .join("; "),
          filled.join("; "),
          conflicts.join("; "),
          chosen.join("; "),
        ].concat(result.values),
      );
    });
    // The columns are saved under the names and in the order of the column mapping.
    download(window.DedupeOutmap.apply(state.outmap, rows, state.headers), "merged-records.csv");
  }

  // One row per record to merge away: the ID of the record that stays and the
  // ID of the one merged into it, in the columns the command line tool writes.
  // Groups marked "Not a duplicate" are left out.
  function exportMap() {
    var idColumn = Number(byId("col-id").value);
    if (!state.result || idColumn < 0) return;
    var groups = visibleGroups().filter(function (group) {
      return group.decision !== "not";
    });
    var map = window.DedupeMerge.mergeMap(groups, state.rows, idColumn, {
      why: function (group) {
        return keeperWhy(group).short;
      },
    });
    var parts = [];
    if (map.emptyId > 0) parts.push(plural(map.emptyId, "merge", "merges") + " where a record has no ID");
    if (map.sharedId > 0) parts.push(plural(map.sharedId, "group", "groups") + " where an ID is on more than one row");
    var leftOut = parts.length === 0 ? "" : " Left out: " + parts.join(", ") + ". A merge by ID is not safe for those.";
    if (map.pairs === 0) {
      byId("map-note").textContent = "There is nothing to put in a merge map for the groups shown." + leftOut;
      return;
    }
    download(map.table, "merge-map.csv");
    byId("map-note").textContent =
      "Merge map saved: " + plural(map.pairs, "row", "rows") + ", one for each record to merge away." +
      (map.reviewPairs > 0 ? " " + count.format(map.reviewPairs) + " of them " + (map.reviewPairs === 1 ? "is" : "are") + " in a group that needs review." : "") +
      leftOut;
  }

  byId("file").addEventListener("change", function (event) {
    loadFile(event.target.files[0]);
    event.target.value = "";
  });

  var drop = byId("drop");
  ["dragenter", "dragover"].forEach(function (name) {
    drop.addEventListener(name, function (event) {
      event.preventDefault();
      drop.classList.add("drop-over");
    });
  });
  ["dragleave", "drop"].forEach(function (name) {
    drop.addEventListener(name, function (event) {
      event.preventDefault();
      drop.classList.remove("drop-over");
    });
  });
  drop.addEventListener("drop", function (event) {
    loadFile(event.dataTransfer && event.dataTransfer.files[0]);
  });
  // A file dropped outside the box would otherwise make the browser open it.
  ["dragover", "drop"].forEach(function (name) {
    window.addEventListener(name, function (event) {
      event.preventDefault();
    });
  });

  byId("sheet").addEventListener("change", function () {
    if (state.workbook) readSheet(Number(byId("sheet").value));
  });
  byId("sample").addEventListener("click", function () {
    loadText(window.DedupeSample.text, window.DedupeSample.name, true);
  });
  TYPES.forEach(function (type) {
    byId("col-" + type).addEventListener("change", function () {
      run(false);
    });
  });
  // The record ID is not matched on. It changes the group keys and nothing else.
  byId("col-id").addEventListener("change", function () {
    // A large file may still be comparing in the background with the earlier
    // choice. Start it again, so the group keys follow the column chosen now.
    if (!state.result && workerBusy) {
      run(false);
      return;
    }
    if (!state.result) return;
    assignKeys();
    refreshRules();
    refreshMapNote();
    refreshExpected(mapping());
    renderGroups();
    // Records are told apart by their ID in the comparison with an earlier export.
    runTrend();
  });
  byId("decisions-file").addEventListener("change", function (event) {
    var file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    byId("decisions-status").textContent = "";
    if (file.size > MAX_BYTES) {
      showError("decisions-error", "That file is over 50 MB. A decisions file is far smaller. Check that you picked the right one.");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      loadDecisions(String(reader.result), file.name);
    };
    reader.onerror = function () {
      showError("decisions-error", "That file could not be read.");
    };
    reader.readAsText(file);
  });
  byId("email-domains").addEventListener("change", function () {
    if (state.rows.length > 0) run(false);
  });
  byId("nicknames").addEventListener("change", function () {
    refreshNicknames();
    if (state.rows.length > 0) run(false);
  });
  byId("nickname-list").addEventListener("change", applyNicknames);
  byId("nickname-apply").addEventListener("click", applyNicknames);
  byId("nickname-starter").addEventListener("click", function () {
    byId("nickname-list").value = window.DedupeNicknames.STARTER.join("\n");
    applyNicknames();
  });
  byId("nickname-clear").addEventListener("click", function () {
    byId("nickname-list").value = "";
    applyNicknames();
  });
  byId("preview-run").addEventListener("click", runPreview);
  byId("outmap-drop").addEventListener("change", function () {
    if (!state.outmap) return;
    state.outmap = window.DedupeOutmap.dropAudit(state.outmap, byId("outmap-drop").checked);
    refreshOutmap();
  });
  byId("outmap-save").addEventListener("click", saveOutmap);
  byId("outmap-reset").addEventListener("click", function () {
    if (!state.outmap) return;
    buildOutmap();
    byId("outmap").open = true;
    byId("outmap-status").textContent = "The columns are back under their own names, in the file's order, with the audit columns.";
  });
  byId("outmap-file").addEventListener("change", function (event) {
    var file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    byId("outmap-status").textContent = "";
    if (file.size > MAX_MAPPING_BYTES) {
      showError("outmap-error", "That file is too large to be a column mapping. Check that you picked the right one.");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      loadOutmap(String(reader.result), file.name);
    };
    reader.onerror = function () {
      showError("outmap-error", "That file could not be read.");
    };
    reader.readAsText(file);
  });
  byId("ignore-list").addEventListener("change", applyIgnore);
  byId("ignore-apply").addEventListener("click", applyIgnore);
  byId("cross-file").addEventListener("change", function (event) {
    var file = event.target.files[0];
    event.target.value = "";
    readSecond(file, "cross", loadCross);
  });
  byId("cross-sample").addEventListener("click", function () {
    secondLoads.cross++;
    cancelSide("cross-read");
    loadCross(window.DedupeCsv.parse(window.DedupeSample.incoming.text, { maxRows: MAX_ROWS }), window.DedupeSample.incoming.name);
  });
  byId("cross-export-pairs").addEventListener("click", exportPairs);
  byId("trend-file").addEventListener("change", function (event) {
    var file = event.target.files[0];
    event.target.value = "";
    readSecond(file, "trend", loadTrend);
  });
  byId("trend-sample").addEventListener("click", function () {
    secondLoads.trend++;
    cancelSide("trend-read");
    loadTrend(window.DedupeCsv.parse(window.DedupeSample.earlier.text, { maxRows: MAX_ROWS }), window.DedupeSample.earlier.name);
  });
  byId("trend-filter").addEventListener("change", function () {
    state.trendShown = PAGE;
    renderTrend();
  });
  byId("trend-more").addEventListener("click", function () {
    state.trendShown += PAGE;
    renderTrend();
  });
  byId("trend-export").addEventListener("click", exportTrend);
  byId("cross-filter").addEventListener("change", function () {
    state.crossShown = PAGE;
    renderCross();
  });
  byId("cross-more").addEventListener("click", function () {
    state.crossShown += PAGE;
    renderCross();
  });
  byId("cross-export").addEventListener("click", exportCross);
  // The data health table is opened for the printout and put back afterwards.
  // So is the "Group duplicates by" table, when a column is chosen for it.
  byId("print").addEventListener("click", function () {
    var health = byId("health");
    var breakdown = byId("breakdown");
    var wasOpen = health.open;
    var breakdownWasOpen = breakdown.open;
    health.open = true;
    if (Number(byId("breakdown-column").value) >= 0) breakdown.open = true;
    window.print();
    health.open = wasOpen;
    breakdown.open = breakdownWasOpen;
  });
  byId("breakdown-column").addEventListener("change", renderBreakdown);
  byId("close-names").addEventListener("change", function () {
    run(false);
  });
  ["keep-rule", "keep-date"].forEach(function (id) {
    byId(id).addEventListener("change", function () {
      if (!state.result) return;
      chooseKeepers();
      refreshExpected(mapping());
      renderGroups();
    });
  });
  ["filter", "decision-filter", "reason-filter", "size-filter"].forEach(function (id) {
    byId(id).addEventListener("change", function () {
      state.shown = PAGE;
      renderGroups();
    });
  });
  // The list follows the search box as it is typed in.
  byId("search").addEventListener("input", function () {
    if (!state.result) return;
    state.shown = PAGE;
    renderGroups();
  });
  byId("more").addEventListener("click", function () {
    state.shown += PAGE;
    renderGroups();
  });
  // Keyboard shortcuts, only while the box is ticked. review.js says which
  // key presses count, and leaves alone anything typed into a control.
  document.addEventListener("keydown", function (event) {
    if (!byId("shortcuts").checked || !state.result || byId("results").hidden) return;
    var at = event.target || {};
    var action = window.DedupeReview.shortcutFor(event, { tag: at.tagName, type: at.type, editable: at.isContentEditable });
    if (action === "") return;
    event.preventDefault();
    shortcut(action);
  });
  byId("shortcuts").addEventListener("change", function () {
    byId("shortcut-status").textContent = byId("shortcuts").checked ? "Keyboard shortcuts are on." : "Keyboard shortcuts are off.";
  });
  byId("bulk-merge").addEventListener("click", bulkMerge);
  byId("undo").addEventListener("click", undoDecision);
  byId("copy-summary").addEventListener("click", copySummary);
  byId("export").addEventListener("click", exportGroups);
  byId("export-merged").addEventListener("click", exportMerged);
  byId("export-map").addEventListener("click", exportMap);
  byId("export-fill").addEventListener("click", exportFill);
  byId("export-decisions").addEventListener("click", exportDecisions);
  // The nickname box starts with the starter list. The list is off until ticked.
  byId("nickname-list").value = window.DedupeNicknames.STARTER.join("\n");
  state.nicknameText = byId("nickname-list").value;
  state.nicknames = window.DedupeNicknames.read(state.nicknameText);
  refreshNicknames();
})();
