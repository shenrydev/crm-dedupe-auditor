// Reads the chosen file, runs the matching in match.js, and shows the groups.
// The file is read with the browser's own file reader. It is never sent anywhere.
(function () {
  "use strict";

  var MAX_BYTES = 50 * 1024 * 1024;
  var MAX_ROWS = 200000;
  var PAGE = 50;
  var TYPES = ["name", "website", "email", "phone"];

  var state = { fileName: "", headers: [], rows: [], truncated: false, result: null, shown: PAGE };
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

  // Step 1: a file arrives, from the picker, a drop, or the sample button.
  function loadText(text, fileName) {
    var parsed = window.DedupeCsv.parse(text, { maxRows: MAX_ROWS });
    if (!parsed.ok) {
      showError("file-error", parsed.message);
      byId("mapping").hidden = true;
      byId("results").hidden = true;
      byId("file-status").textContent = "";
      return;
    }
    showError("file-error", "");
    state.fileName = fileName;
    state.headers = parsed.headers;
    state.rows = parsed.rows;
    state.truncated = parsed.truncated;
    byId("file-status").textContent =
      fileName + ": " + count.format(parsed.rows.length) + " records, " + parsed.headers.length + " columns.";

    var guess = window.DedupeMatch.guessColumns(parsed.headers);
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
    var dateGuess = window.DedupeMatch.guessDateColumn(parsed.headers);
    dates.value = String(dateGuess === -1 ? 0 : dateGuess);
    byId("filter").value = "all";
    byId("mapping").hidden = false;
    run(true);
  }

  function loadFile(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      showError("file-error", "That file is over 50 MB. Export fewer columns or split it, then try again.");
      return;
    }
    byId("file-status").textContent = "Reading " + file.name + "...";
    var reader = new FileReader();
    reader.onload = function () {
      loadText(String(reader.result), file.name);
    };
    reader.onerror = function () {
      showError("file-error", "That file could not be read.");
      byId("file-status").textContent = "";
    };
    reader.readAsText(file);
  }

  function mapping() {
    var map = {};
    TYPES.forEach(function (type) {
      map[type] = Number(byId("col-" + type).value);
    });
    return map;
  }

  // Step 2 to 3: compare the records on the chosen columns.
  function run(moveFocus) {
    var map = mapping();
    var used = TYPES.filter(function (type) {
      return map[type] >= 0;
    });
    if (used.length === 0) {
      showError("mapping-error", "Choose at least one column to match on.");
      byId("results").hidden = true;
      state.result = null;
      return;
    }
    showError("mapping-error", "");

    var records = state.rows.map(function (row) {
      var record = {};
      used.forEach(function (type) {
        record[type] = row[map[type]];
      });
      return record;
    });
    state.result = window.DedupeMatch.findDuplicates(records, {
      closeNames: byId("close-names").checked && map.name >= 0,
    });
    state.shown = PAGE;
    chooseKeepers();
    render();
    renderHealth(map);
    byId("results").hidden = false;
    if (moveFocus) byId("step-results").focus({ preventScroll: true });
  }

  // Marks one record in each group as the one to keep.
  function chooseKeepers() {
    var rule = byId("keep-rule").value;
    byId("keep-date-field").hidden = rule === "complete";
    var keepers = window.DedupeMatch.chooseKeepers(state.result.groups, state.rows, {
      rule: rule,
      dateColumn: Number(byId("keep-date").value),
    });
    state.result.groups.forEach(function (group, index) {
      group.keeper = keepers[index];
    });
  }

  function action(group, member) {
    return member === group.keeper ? "Keep" : "Merge into row " + (group.keeper + 2);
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

  function visibleGroups() {
    var filter = byId("filter").value;
    return state.result.groups.filter(function (group) {
      return filter === "all" || group.confidence === filter;
    });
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

    byId("group-tools").hidden = stats.groups === 0;
    byId("none").hidden = stats.groups !== 0;
    renderGroups();
  }

  function renderGroups() {
    var map = mapping();
    var shownTypes = TYPES.filter(function (type) {
      return map[type] >= 0;
    });
    var groups = visibleGroups();
    var container = byId("groups");
    container.textContent = "";
    if (groups.length === 0 && state.result.stats.groups > 0) {
      container.appendChild(make("p", "help", "No groups match this filter."));
    }

    groups.slice(0, state.shown).forEach(function (group, index) {
      var card = make("article", "group");
      var head = make("div", "group-head");
      head.appendChild(make("h3", "", "Group " + (index + 1) + ": " + group.members.length + " records"));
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
      group.members.forEach(function (member) {
        var row = make("tr");
        // Row numbers match the file as a spreadsheet shows it: the header is row 1.
        row.appendChild(make("td", "", String(member + 2)));
        var suggested = make("td");
        suggested.appendChild(make("span", member === group.keeper ? "keep" : "merge", action(group, member)));
        row.appendChild(suggested);
        shownTypes.forEach(function (type) {
          row.appendChild(make("td", "", state.rows[member][map[type]]));
        });
        body.appendChild(row);
      });
      table.appendChild(body);
      wrap.appendChild(table);
      card.appendChild(wrap);
      container.appendChild(card);
    });

    var more = byId("more");
    var left = groups.length - state.shown;
    more.hidden = left <= 0;
    more.textContent = "Show " + Math.min(PAGE, left) + " more groups (" + count.format(left) + " left)";
  }

  // The download is built in the browser and saved straight to the device.
  function exportGroups() {
    if (!state.result) return;
    var rows = [["Group", "Match", "Why", "Suggested action", "Row in file"].concat(state.headers)];
    visibleGroups().forEach(function (group, index) {
      var why = group.reasons
        .map(function (reason) {
          return reason.label + ": " + reason.value;
        })
        .join("; ");
      group.members.forEach(function (member) {
        rows.push(
          [
            index + 1,
            group.confidence === "strong" ? "Strong match" : "Needs review",
            why,
            (group.confidence === "strong" ? "" : "Review first: ") + action(group, member),
            member + 2,
          ].concat(
            state.rows[member],
          ),
        );
      });
    });
    var blob = new Blob(["\ufeff" + window.DedupeCsv.serialize(rows)], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = make("a");
    link.href = url;
    link.download = "duplicate-groups.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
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

  byId("sample").addEventListener("click", function () {
    loadText(window.DedupeSample.text, window.DedupeSample.name);
  });
  TYPES.forEach(function (type) {
    byId("col-" + type).addEventListener("change", function () {
      run(false);
    });
  });
  byId("close-names").addEventListener("change", function () {
    run(false);
  });
  ["keep-rule", "keep-date"].forEach(function (id) {
    byId(id).addEventListener("change", function () {
      if (!state.result) return;
      chooseKeepers();
      renderGroups();
    });
  });
  byId("filter").addEventListener("change", function () {
    state.shown = PAGE;
    renderGroups();
  });
  byId("more").addEventListener("click", function () {
    state.shown += PAGE;
    renderGroups();
  });
  byId("export").addEventListener("click", exportGroups);
})();
