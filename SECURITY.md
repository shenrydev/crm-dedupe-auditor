# Security

A CRM export is customer data. This tool is built so that data never leaves your device.

## What this tool does with your file

- The file is read by your browser, on your device. It is never uploaded. The same is true of a second list you check against it.
- There is no server, no database, no login, no cookies, and no analytics.
- The page has no third-party scripts, fonts, or images.
- A content security policy in `index.html` sets `default-src 'none'`. The browser itself refuses any network request the page tries to make, including to this project's author.
- Nothing is saved, on a server or in your browser. Reload the page and the file is gone from it.
- Review decisions are held in the page's memory only. Reload the page and they are gone too. To keep them, download them as a CSV.
- The download is built in your browser and saved straight to your device.
- The tool is read only. It has no connection to your CRM and cannot change it.

## How to check this yourself

1. Open the page, then open your browser's developer tools and select the Network tab.
2. Load a file. No requests appear.
3. Read the source. It is nine small files: `index.html`, `guard.js`, `csv.js`, `match.js`, `health.js`, `merge.js`, `breakdown.js`, `sample.js`, `app.js`.

You can also download the repo, turn off your internet connection, and open `index.html`. It works the same.

## What it defends against

| Attack | Defense |
|---|---|
| Your records being sent somewhere | The content security policy blocks every outbound request. There is no code that makes one. |
| A CSV cell that contains script or HTML | The page never builds HTML from text. Cells are shown as plain text. Trusted Types is enforced, so browsers that support it refuse to let any script do otherwise. |
| A CSV cell that contains a spreadsheet formula | In every download, any cell that starts with `=`, `+`, `-`, `@`, tab, or return gets a leading `'`, so a spreadsheet shows it as text. A plain signed number such as `-40` and a phone number such as `+1 555 010 0199` are left as typed, because they hold nothing a spreadsheet could run. The `'` means a spreadsheet shows the cell as text and does not run it. |
| Running text as code | The policy blocks `eval` and similar. Inline scripts and inline styles are blocked too. |
| Another site embedding the tool to trick you (clickjacking) | The page stays hidden unless it is the top-level page. |
| A huge or broken file freezing the page | Files over 50 MB are refused. Only the first 200,000 records are read. Files that are not text are refused. |
| A compromised dependency | There are none. |
| Tracking or data left behind | No cookies, no local storage, no analytics, and nothing written to the address bar. |

Tests in `test/security.test.js` check these on every change, so a later edit cannot quietly remove one.

## Limits you should know

- This is a static page hosted on GitHub Pages. Whoever controls this repository controls what the demo serves. If that matters to you, or your company's rules say customer data cannot go into web tools, download the files, read them, and run your own copy offline.
- The frame protection relies on script, because GitHub Pages cannot send the response header that does this job natively. It fails closed: if scripts are disabled, the page stays hidden.
- Browser extensions you have installed can read any page you visit. No web page can prevent that.
- The downloaded file contains your records. Treat it like the original export.
- The leading `'` added to formula-like cells is visible in some spreadsheet apps. Remove it before importing the file anywhere that would keep it.

## Supply chain

- Zero runtime dependencies and zero build step. What is in the repo is what runs.
- The test workflow pins its one GitHub Action to a commit and has read-only permissions.

## Reporting a problem

Open a private report from the repository's Security tab, under "Report a vulnerability". Please do not open a public issue for security problems.
