# Security

A CRM export is customer data. This tool is built so that data never leaves your device.

## What this tool does with your file

- The file is read by your browser, on your device. It is never uploaded. The same is true of a second file you match against it, of an earlier export you compare it with, and of a decisions file you load back.
- An .xlsx workbook is unpacked in the page, in memory, by `xlsx.js`. No part of it is written anywhere or sent anywhere.
- A large file is read and compared by `worker.js`, the page's own background worker. It runs in the same tab, on your device, and is the only thing the page ever hands your records to. A large second file or earlier export goes to a second copy of the same `worker.js`.
- There is no server, no database, no login, no cookies, and no analytics.
- The page has no third-party scripts, fonts, or images.
- A content security policy in `index.html` sets `default-src 'none'`. The browser itself refuses any network request the page tries to make, including to this project's author.
- Nothing is saved, on a server or in your browser. Reload the page and the file is gone from it.
- Review decisions, the undo history, keep rules, the ignore list and the search text are held in the page's memory only. Reload the page and they are gone too. To keep your decisions, download them as a CSV.
- Keyboard shortcuts are off until you tick "Use keyboard shortcuts". While the box is ticked the page looks at key presses for five letters, `j`, `k`, `m`, `n` and `u`, and acts on those. No key press is recorded, kept or sent, and nothing typed into a text box is read as a shortcut.
- The download is built in your browser and saved straight to your device.
- "Copy summary as Markdown" puts a short summary on your clipboard, and only when you press it. The summary holds the file name, counts, row numbers, the cleaned values the first 20 groups matched on, and the names of the first 30 columns with how many records fill each. The page writes to the clipboard and never reads it. From there the text goes wherever you paste it.
- The tool is read only. It has no connection to your CRM and cannot change it.

## How to check this yourself

1. Open the page, then open your browser's developer tools and select the Network tab.
2. Load a file. No requests appear.
3. Read the source. It is sixteen small files: `index.html`, `guard.js`, `csv.js`, `xlsx.js`, `match.js`, `keys.js`, `ignore.js`, `health.js`, `merge.js`, `breakdown.js`, `review.js`, `explain.js`, `compare.js`, `sample.js`, `app.js`, `worker.js`.

You can also download the repo, turn off your internet connection, and open `index.html`. It works the same.

## What it defends against

| Attack | Defense |
|---|---|
| Your records being sent somewhere | The content security policy blocks every outbound request. There is no code that makes one. |
| A CSV cell that contains script or HTML | The page never builds HTML from text. Cells are shown as plain text. Trusted Types is enforced, so browsers that support it refuse to let any script do otherwise. The policy has one named rule, and it can only ever load `worker.js`, the page's own background worker. |
| A CSV cell that contains a spreadsheet formula | In every download, the merge map and its record IDs included, any cell that starts with `=`, `+`, `-`, `@`, tab, or return gets a leading `'`, so a spreadsheet shows it as text. A plain signed number such as `-40` and a phone number such as `+1 555 010 0199` are left as typed, because they hold nothing a spreadsheet could run. The `'` means a spreadsheet shows the cell as text and does not run it. |
| Running text as code | The policy blocks `eval` and similar. Inline scripts and inline styles are blocked too. |
| Another site embedding the tool to trick you (clickjacking) | The page stays hidden unless it is the top-level page. |
| A huge or broken file freezing the page | Files over 50 MB are refused. Only the first 200,000 records are read. Files that are neither text nor an .xlsx workbook are refused. A CSV file of 2 MB or more is turned into rows in a background worker, and a file of 20,000 records or more is compared there. The second file in step 4 and the earlier export in step 5 go through the same 50 MB and 200,000 record limits, the same workbook limits, and the same two thresholds, counted over both files together for the comparing. If the worker cannot start or fails, the page does the same work itself, under the same limits. |
| The background worker doing more than its job | `worker.js` loads six of the page's own files, `csv.js`, `match.js`, `keys.js`, `ignore.js`, `compare.js` and `health.js`, and nothing else. The page sends it one of five fixed messages: the text of a large CSV file, the column choices for a file it has read, the records to compare with their full rows, the records of two files to match against each other, or the records of two exports and the groups found in the newer one. The matching choices go with all but the first, and the values on your ignore list are among them, because the worker does the comparing. The full rows go with the records of the main file so the worker can count how full each column is inside the duplicate groups and outside them. For a file the worker read itself it already holds them. It answers with rows, with groups, group keys and those fill counts, with the matches of a second file, or with the change since an earlier export. It keeps the rows of the one file it read last, in memory, until the page closes it. The page runs at most two copies of it: one for the first file, and one for the second file and the earlier export. It has no network, storage or file access. Review decisions, the undo history, keep rules and the search text are never sent to it. |
| A second file or an earlier export built to attack the page | Both are read by the same CSV and .xlsx readers as the first file, under the same limits. Their cells and headers are only ever compared as text and shown as plain text, and a header is looked up, never run. A record ID is used to tell records apart and is written to a download through the same step that neutralizes formulas. `matched-pairs.csv` and `duplicate-trend.csv` are built by the same download helper as every other file. |
| A header or a date built to attack the new report and the keep explanation | `field-fill-rates.csv` holds column names from your file and numbers, and the "Why this winner" column of the merge map can hold a column name and a date from your file. Both go through the same download helper, so a cell that starts like a formula gets the leading `'`. On the page both are shown as plain text, and in the Markdown summary a column name is escaped like every other value. A column name or a date in the keep explanation is cut at 40 characters. |
| An .xlsx workbook built to attack the reader | An .xlsx file is a zip of XML files, and both layers can be abused. The reader in `xlsx.js` takes bytes and returns rows, and can do nothing else. A small file that unpacks to a huge one: the unpacked bytes are counted as they come out, each part is stopped the moment it passes the size it claimed, and the whole workbook is refused past 400 MB. Entity expansion and outside entities: any part holding a `DOCTYPE` or `ENTITY` declaration is refused, and only the five standard XML entities are decoded. Names inside the zip: they are compared as text and never used as a path or an address, so `../` leads nowhere. Zip64, split, and encrypted archives, a name that appears twice, more than 2,000 entries, and more than 50 million cells are all refused. Formulas are not calculated and macros are never touched. Sheet names and cells are shown as plain text like any CSV cell. |
| A decisions file built to attack the page | Only two columns are read: the group key and the decision. A key is looked up, never run or shown as HTML. A decision must be one of a short list of words, or it is ignored and counted. The file can set "Merge" or "Not a duplicate" on a group whose key it holds, and can do nothing else. It goes through the same 50 MB and 200,000 row limits. |
| Text typed into the ignore list or the search box | Both are only ever compared with cells as plain text. Neither is run, shown as HTML, or used as a pattern. The ignore list takes at most 200 values of 200 characters, and the search uses the first 200 characters typed. A value on the ignore list empties matching cells in a copy used for the comparison. Your file's rows and every download are left as they are. |
| A cell or a file name that turns the copied summary into something else | The Markdown summary is built by `explain.js`. Every value that comes from your file, the file name included, is escaped at the last step: a backslash, `&`, `<`, `>`, the pipe, the backtick, `*`, `_`, `[`, `]`, `~` and `#` get a backslash or become an entity, control and text-direction characters become spaces, and a web address that starts with `http:`, `https:`, `ftp:`, `mailto:` or `www.` is broken so a Markdown reader does not make it a live link. A value is cut at 80 characters and the list stops at 20 groups. If the browser refuses the copy, the same text is shown in a read-only box to select. |
| A compromised dependency | There are none. |
| Tracking or data left behind | No cookies, no local storage, no analytics, and nothing written to the address bar. |

Tests in `test/security.test.js` check these on every change, so a later edit cannot quietly remove one. `test/xlsx.test.js` and `test/keys.test.js` feed the readers hostile and broken files. `test/ignore.test.js` and `test/review.test.js` feed the ignore list and the search odd text. `test/explain.test.js` feeds the Markdown summary hostile values. `test/compare.test.js` feeds the second file and the earlier export hostile values and record IDs. `test/health.test.js` and `test/merge.test.js` feed the fill rates and the keep explanation hostile headers, dates and odd rows.

## Limits you should know

- This is a static page hosted on GitHub Pages. Whoever controls this repository controls what the demo serves. If that matters to you, or your company's rules say customer data cannot go into web tools, download the files, read them, and run your own copy offline.
- The frame protection relies on script, because GitHub Pages cannot send the response header that does this job natively. It fails closed: if scripts are disabled, the page stays hidden.
- Browser extensions you have installed can read any page you visit. No web page can prevent that.
- The downloaded file contains your records. Treat it like the original export. The copied summary holds matched values such as emails and phone numbers. Treat it the same way.
- The .xlsx reader is written for this tool and is small on purpose. It has not had an outside security review. If a workbook comes from someone you do not trust, the limits above are what stands between it and the page. The worst a hostile workbook can do is make the tab slow or use a lot of memory until it is refused. The content security policy still blocks every outbound request, whatever the file holds.
- Unpacking uses the browser's built-in `DecompressionStream`. A browser without it cannot read .xlsx files and says so. CSV still works.
- The leading `'` added to formula-like cells is visible in some spreadsheet apps. Remove it before importing the file anywhere that would keep it.

## Supply chain

- Zero runtime dependencies and zero build step. What is in the repo is what runs.
- The test workflow pins its one GitHub Action to a commit and has read-only permissions.

## Reporting a problem

Open a private report from the repository's Security tab, under "Report a vulnerability". Please do not open a public issue for security problems.
