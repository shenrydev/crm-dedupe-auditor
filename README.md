# CRM Dedupe Auditor

Find the duplicate accounts, contacts, and leads hiding in your CRM. Export a CSV, drop it on the page, and see which records are the same company or person entered more than once.

Your file is read in your browser and never uploaded. No signup, no API keys, no tracking.

**[Try the live demo](https://shenrydev.github.io/crm-dedupe-auditor/)**

[![The auditor showing duplicate groups found in a sample file, with the reason each group matched](docs/screenshot.png)](https://shenrydev.github.io/crm-dedupe-auditor/)

## What it does

- **Reads any CRM export:** comma, semicolon, tab, or pipe separated. Up to 50 MB and 200,000 records.
- **Picks the columns for you:** it guesses which columns hold name, website, email, and phone. Change any of them, or switch one off.
- **Matches the way a person would:** "Harbor & Pine Logistics" and "Harbor and Pine Logistics, Inc." are the same company. So are `https://www.site.example/contact` and `site.example`, and `(555) 010-0101` and `555.010.0101`.
- **Shows why:** every group lists what its records share.
- **Sorts by confidence:** "Strong match" for groups you can merge with a quick look, "Needs review" for the ones that need a person.
- **Suggests which record to keep:** the most complete one, the oldest, or the newest. Every other record in the group is marked "Merge into row N".
- **Catches near-miss spellings, if you ask:** tick one box to also match "Lantern Fish" with "Lanternfish" and names one typed letter apart.
- **Matches people, not just companies:** pick first name, last name, and company to find the same person at the same company in a contact or lead list.
- **Handles free mailboxes:** tick one box to also match on company email domain. Gmail, Yahoo, Outlook and similar are never treated as a company.
- **Checks a new list before you import it:** load a second CSV and see which rows are already in the first file, and why.
- **Grades your data:** a data health table shows how full each column is, how many placeholders it holds, and how many emails, phones, and websites cannot be used.
- **Exports the groups:** download a CSV with every original column plus group number, confidence, reason, and suggested action.
- **Prints a summary:** one button prints the numbers, the data health table, and the groups on a clean page.
- **Read only:** it never touches your CRM. You decide what to merge.

Press **Try it with sample data** on the page to see it work on made-up records first.

## Use it

**Option 1: use the [live demo](https://shenrydev.github.io/crm-dedupe-auditor/).** Nothing to install.

**Option 2: download and open.**

1. Click the green **Code** button on GitHub, then **Download ZIP**.
2. Unzip it.
3. Double-click `index.html`.

**Option 3: run it from a terminal.**

```bash
git clone https://github.com/shenrydev/crm-dedupe-auditor.git
```

```bash
cd crm-dedupe-auditor && python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Getting a CSV out of your CRM

Build a report or list view of the records you want to check, include the name, website, email, and phone columns plus the record ID, and export it as CSV. Keeping the record ID means you can find each duplicate again when you merge.

## How matching works

Each value is cleaned up before it is compared.

| Column | What is ignored | Example of a match |
|---|---|---|
| Name | Capitals, punctuation, accents, a leading "The", `&` versus "and", and endings such as Inc, LLC, Ltd, Corp, Co, Company | `The Summit Row Coffee Company` and `Summit Row Coffee Co.` |
| Website | `http://`, `https://`, `www.`, paths, and capitals | `www.brightwell.example` and `http://brightwell.example/about` |
| Email | Capitals and spaces | `Finance@Brightwell.example` and `finance@brightwell.example` |
| Phone | Spaces, dashes, dots, brackets, and a leading `+1` | `555-010-0105` and `+1 555 010 0105` |

Two records land in the same group when they share any cleaned value. Groups chain: if A matches B on phone and B matches C on website, all three are one group.

**Confidence**

- **Strong match:** the group shares an email, or shares two or more kinds of value (for example name and phone).
- **Needs review:** the group shares only one thing that is not an email. Two branches of one company can share a website. Two different companies can share a name.

**Names spelled almost the same (optional)**

Tick "Also match names spelled almost the same" to add a looser name check. Two names match when, after cleaning, they are:

- the same letters with different spacing (`Lantern Fish` and `Lanternfish`), or
- one typed character apart: one extra, one missing, one wrong, or two neighbours swapped (`Halcyon Freight` and `Halcyon Frieght`).

Names shorter than six letters are left alone, and so are names that differ in their numbers (`Store 12` and `Store 13`). A similar name is a guess, so it never makes a group a strong match. It is off by default.

**The same person at the same company**

For contacts and leads, pick the first name, last name, and company columns. Two records match when all three agree after cleaning. `José O'Neil` at `Harbor & Pine Logistics, Inc.` matches `jose ONeil` at `Harbor and Pine Logistics`.

- If there is no company column, or the cell is blank, the company comes from a work email domain, then from the website.
- A name with no company is never a match. Two different people can share a name.
- A person match on its own is "Needs review". With a second shared value, such as a phone, it is a strong match.
- When a file has first and last name columns, the Name picker starts as "Not used". Matching a contact list on company name alone would group every colleague.

**Company email domain (optional)**

Tick "Also match on company email domain" to link records whose emails share a domain, such as `ap@brightwell.example` and `sales@brightwell.example`. Free mailboxes are skipped: `gmail.com`, `yahoo.com`, `outlook.com`, `hotmail.com`, `icloud.com`, `proton.me`, and others, including country versions such as `yahoo.co.uk`. A shared domain never makes a strong match. Use it for account lists. In a list of people it groups colleagues. It is off by default.

The results also say how many records sit on a free mailbox.

**Check a new list against the file**

Step 4 on the page takes a second CSV, such as a lead list you are about to import. Its name, website, email, phone, and person columns are found by their headers. Each row is marked "Already in your file" or "New", with the row it matched and the reason. Filter to the new rows and download them.

- A row counts as already there when any one value matches. Check the reason before you drop it.
- Similar-name matching is not used here. Only exact matches after cleaning.
- A value on more than 25 records in the first file is ignored, the same as in the main check.

**Which record to keep**

Each group gets one record marked "Keep". Pick the rule under the column picker:

- **The most complete record** (default): the one with the most filled-in cells across every column in the file. Ties go to the record that comes first.
- **The oldest or the newest record:** by a date column you choose. Dates are read the way your browser reads them. `2024-03-01` always works. `03/01/2024` is read as month first. If no date in a group can be read, the most complete record is used.

This is a suggestion for whoever does the merge. For "Needs review" groups the export says "Review first".

**Data health**

Open "Data health" in the results to see, for every column, how many cells are filled, empty, or placeholders. For the columns you matched on, it also counts emails, websites, and phone numbers that cannot be used.

**What it skips on purpose**

- Blank cells and placeholders such as `N/A`, `unknown`, `test`, and `000-000-0000`.
- Any value shared by more than 25 records. One email on 4,000 leads is a default value, not a duplicate signal. The page lists what it skipped.

**What it does not do**

- Loose fuzzy matching. The optional name check allows one typed character of difference and no more. `Harbor Logistics` and `Harbour Logistix` will not match on name.
- Nicknames. `Bob` and `Robert` are different first names to this tool.
- Merging. It finds duplicates and hands you a list.

## Security

Your file never leaves your browser, and the browser enforces that. The export is protected against spreadsheet formula injection. Details and how to verify it are in [SECURITY.md](SECURITY.md).

## Run the tests

Needs Node 20 or newer. No install step.

```bash
node --test
```

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `csv.js` | Reads and writes CSV, with no dependencies |
| `match.js` | Cleans values, groups duplicates, and picks the record to keep |
| `health.js` | Measures how complete and clean each column is |
| `app.js` | Connects the page to the reader and the matching |
| `sample.js` | Made-up records for the sample button |
| `guard.js` | Keeps the page hidden if another site tries to embed it |
| `style.css` | Styles, light and dark |
| `test/` | Tests for the reader, the matching, the second-list check, the data health check, and the security promises |

## Want a database that stays clean?

Finding duplicates is step one. Keeping them out takes merge rules, a choice of which record wins, and checks at the point where records get created.

- **Guidebook:** a step-by-step guide to CRM cleanup and duplicate prevention is in progress.
- **Build it with me:** [start a conversation](https://seankhenry.com/?intent=project#contact).

More tools in this series: [Speed-to-Lead Calculator](https://github.com/shenrydev/speed-to-lead-calculator).

## License

MIT. See [LICENSE](LICENSE).
