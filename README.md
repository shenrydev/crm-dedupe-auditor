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
- **Exports the groups:** download a CSV with every original column plus group number, confidence, and reason.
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

**What it skips on purpose**

- Blank cells and placeholders such as `N/A`, `unknown`, `test`, and `000-000-0000`.
- Any value shared by more than 25 records. One email on 4,000 leads is a default value, not a duplicate signal. The page lists what it skipped.

**What it does not do**

- Fuzzy spelling. `Lanternfish` and `Lantern Fish` match only if they share something else, such as a website.
- Free email domains. It matches on the full email address, never on `gmail.com` alone. If you map a website column that holds free email domains, expect to see them in the skipped list.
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
| `match.js` | Cleans values and groups duplicates |
| `app.js` | Connects the page to the reader and the matching |
| `sample.js` | Made-up records for the sample button |
| `guard.js` | Keeps the page hidden if another site tries to embed it |
| `style.css` | Styles, light and dark |
| `test/` | Tests for the reader, the matching, and the security promises |

## Want a database that stays clean?

Finding duplicates is step one. Keeping them out takes merge rules, a choice of which record wins, and checks at the point where records get created.

- **Guidebook:** a step-by-step guide to CRM cleanup and duplicate prevention is in progress.
- **Build it with me:** [start a conversation](https://seankhenry.com/?intent=project#contact).

More tools in this series: [Speed-to-Lead Calculator](https://github.com/shenrydev/speed-to-lead-calculator).

## License

MIT. See [LICENSE](LICENSE).
