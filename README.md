# CRM Dedupe Auditor

Find the duplicate accounts, contacts, and leads hiding in your CRM. Export a CSV or .xlsx file, drop it on the page, and see which records are the same company or person entered more than once.

Your file is read in your browser and never uploaded. No signup, no API keys, no tracking.

**[Try the live demo](https://shenrydev.github.io/crm-dedupe-auditor/)**

[![The auditor results on its sample file with two values ignored: 6 duplicate groups holding 12 records, the search and filters, the copy summary button, the closed "Columns of the merged records file" section, the bulk merge button, and one group with its suggested record to keep explained and "Why these matched" open, listing the cleaned values its two records share](docs/screenshot.png)](https://shenrydev.github.io/crm-dedupe-auditor/)

## What it does

- **Reads any CRM export:** CSV that is comma, semicolon, tab, or pipe separated, or an .xlsx workbook. Up to 50 MB and 200,000 records. A workbook with several sheets gets a sheet picker.
- **Picks the columns for you:** it guesses which columns hold name, website, email, phone, and street address. Change any of them, or switch one off.
- **Matches the way a person would:** "Harbor & Pine Logistics" and "Harbor and Pine Logistics, Inc." are the same company. So are `https://www.site.example/contact` and `site.example`, and `(555) 010-0101` and `555.010.0101`.
- **Shows why:** every group lists what its records share. Open "Why these matched" in a group to see the cleaned values that tied its records and the rows each value is on, such as "Same phone 5550100105 on rows 6 and 11".
- **Sorts by confidence:** "Strong match" for groups you can merge with a quick look, "Needs review" for the ones that need a person.
- **Suggests which record to keep, and says why:** the most complete one, the oldest, or the newest. Every other record in the group is marked "Merge into row N". Each group says which rule picked its record and the numbers behind it, such as "Most filled cells: 10 of 10, against 9 on row 4", and says so when a tie went to the first record or a date could not be read.
- **Catches near-miss spellings, if you ask:** tick one box to also match "Lantern Fish" with "Lanternfish" and names one typed letter apart.
- **Matches people, not just companies:** pick first name, last name, and company to find the same person at the same company in a contact or lead list.
- **Matches street addresses:** "100 Main Street, Suite 200" and "100 main st. #200" are the same address when the postal code or city agrees. A shared address on its own is always "Needs review".
- **Matches nicknames, if you ask:** tick one box and `Bob` and `Robert` count as the same first name when matching the same person at the same company. The list of names is yours to change: add lines, remove lines, or paste your own. It is off by default.
- **Previews the match options:** one button counts what each option would give before you switch it: similar names, company email domain and nicknames switched the other way, and each column switched off or on. For each it shows the duplicate groups, the strong matches, the records in groups, and the change against the choices now.
- **Handles free mailboxes:** tick one box to also match on company email domain. Free mailboxes from public email providers are never treated as a company.
- **Takes an ignore list:** type the values that should never link two records, such as a shared switchboard number or a generic mailbox. The results say how many values were ignored.
- **Matches a second file against the first:** load a lead list next to your contacts, or a list you are about to import, as CSV or .xlsx. Each row is marked "Already in your file" or "New", with every record it matches and why. Download the checked list, or the matched pairs with the record ID from each file.
- **Shows whether duplicates are growing:** load an earlier export of the same records and see the groups then, the groups now, the new groups and the resolved groups, with a row for each.
- **Grades your data:** a data health table shows how full each column is, how many placeholders it holds, and how many emails, phones, and websites cannot be used.
- **Reports field fill rates:** for every column, how many records hold a real value and the share, across the file, among the records in a duplicate group, and among the rest. It is a table on the page, a section of the Markdown summary, and a CSV download.
- **Previews each merge:** open "Merge preview" in a group to see the one record a merge would produce, field by field. Empty cells are filled from the other rows, and fields where the records disagree are marked as conflicts.
- **Keeps the conflict count honest:** a record ID is different on every record, so it would be a conflict in every group. Columns like that are found, listed under "Left out of conflicts", and not counted. Tick or untick any column to change the list.
- **Records your decisions:** mark each group "Merge" or "Not a duplicate". See the counts, filter the list by decision, and download the decisions.
- **Searches and filters the groups:** type in the search box, or filter by match reason (email, phone, name, website, address), by group size (2 records, 3 to 5, more than 5), by confidence, and by decision. The page says how many groups are shown.
- **Reviews from the keyboard:** tick "Use keyboard shortcuts" and press `j` and `k` to move between groups, and `m`, `n` or `u` to mark the group you are on "Merge", "Not a duplicate" or "Undecided". The keys are off until you tick the box.
- **Marks in bulk, with undo:** one button marks every strong match shown as "Merge". "Undo last decision" takes back the last decision action, single or bulk.
- **Loads your decisions back:** every group has a key made from its records. Load a decisions file you saved earlier and each decision goes back on the group with the same key.
- **Shows where duplicates come from:** pick an owner or source column and see how many records each value has, how many sit in a duplicate group, and the share.
- **Exports the groups:** download a CSV with every original column plus group number, confidence, reason, suggested action, group key, and your decision.
- **Lets you set keep rules:** for any column, choose the longest value, the newest or oldest record's value, the most common value, or the first one filled in. The merge preview and the merged records follow the rules.
- **Exports the merged records:** download one row for each group with the merged values and a list of the fields in conflict.
- **Maps the merged file to your import names:** rename the columns of `merged-records.csv`, move them up or down, and leave out the audit columns, so the file matches the column names your CRM import expects. Save the mapping as a small JSON file and load it back for the next export.
- **Exports a merge map:** pick the record ID column and download one row for each record to merge away, with the ID of the record it goes into and why that record was chosen, ready for a bulk merge by ID.
- **Stays usable on large files:** a large CSV file is read and compared in the background, so the page keeps responding while it works.
- **Copies a summary as Markdown:** one button puts a short summary on your clipboard to paste into a ticket or a message: the file name, rows read, groups by confidence, match reasons with counts, the ignore list count, the first 20 groups with their rows and reasons, and the fill rate of each column. Every value from your file is escaped, so it cannot add formatting, HTML or a live link.
- **Prints a summary:** one button prints the numbers, the data health table, and the groups on a clean page.
- **Read only:** it never touches your CRM. You decide what to merge.

Press **Try it with sample data** on the page to see it work on made-up records first. As an example, the sample has 27 records. With the columns the page picks, it finds 8 duplicate groups holding 16 records: 5 strong matches and 3 that need review. One of the 3 is two different companies in the same building, joined by their address alone. "Left out of conflicts" lists Account ID and Created Date. Group 1 says "Suggested keep: row 2. Most filled cells: 10 of 10, against 9 on row 4." Groups 7 and 8 are ties at 10 of 10, so each keeps the record that comes first and says so. Pick Account ID as the record ID column and the merge map has 8 rows, 3 of them in groups that need review, each with why its winner was chosen. Open "Field fill rates" and the page says "27 records: 16 in a duplicate group, 11 outside": Website is filled on 21 of 27 records (77.8%), on 14 of the 16 in a group (87.5%) and on 7 of the 11 outside (63.6%). Set the keep rule for Phone to "Newest record's value" and group 4 takes `555-010-0199` from row 16 over the kept row's `555-010-0106`, and its one conflict is settled. Type `Redfern Property Group` and `lanternfish.example` in the ignore list and the page says "2 values ignored" and finds 6 groups holding 12 records. Search for `boise` and 2 of the 8 groups are shown. Set the reason filter to "Phone" and 2 are shown. "Mark all shown strong matches as merge" marks the 5 strong matches, and one press of "Undo last decision" puts all 5 back. Every group in the sample is a pair, so the size filter shows all 8 under "2 records" and none under "3 to 5 records". Tick "Use keyboard shortcuts", press `j` twice and then `m`, and group 2 is marked "Merge" and the page says "Group 2: Merge." Press "Try it with a sample list" in step 4 and 4 of its 8 rows are already in the file, in 5 matched pairs: row 2 of the list matches rows 2 and 4 of the file. Press "Try it with a sample earlier export" in step 5 and the page says "Duplicates are growing: 6 groups in the earlier export, 8 now", with 3 new groups, 1 resolved, 1 changed and 4 unchanged. Press "Preview the match options" and the page says "Counted 9 options over 27 records": the choices now give 8 groups, 5 strong matches and 16 records in groups, similar names switched on would give 9 groups and 18 records ("1 more group, 2 more records"), the company email domain switched on gives "No change", and the name column switched off gives 7 groups, 4 strong matches and 14 records. Open "Columns of the merged records file", type `Name` for Account Name and `External ID` for Account ID, move Account ID down once and tick "Leave out the audit columns", and `merged-records.csv` starts with `Name,External ID,Website,Phone` in place of the eight audit columns and `Account ID,Account Name`.

Nicknames need a contact list, so here is a made-up one of 9 people, with Contact ID, First Name, Last Name, Company, Email and Phone columns:

```
Contact ID,First Name,Last Name,Company,Email,Phone
C-1,Bob,Marsh,Harbor & Pine Logistics,bob.marsh@harborpine.example,555-010-0131
C-2,Robert,Marsh,Harbor and Pine Logistics Inc.,,555-010-0131
C-3,Liz,Okafor,Brightwell Analytics,liz@brightwell.example,555-010-0132
C-4,Elizabeth,Okafor,Brightwell Analytics,,
C-5,Tom,Reyes,Copperline Roofing,tom@copperline.example,555-010-0133
C-6,Tomas,Reyes,Copperline Roofing,,555-010-0134
C-7,Dana,Whitlock,Quill & Ledger Accounting,dana@quillledger.example,555-010-0135
C-8,William,Ashgrove,Summit Row Coffee,will@summitrow.example,555-010-0136
C-9,Bill,Ashgrove,Summit Row Coffee Co.,,555-010-0137
```

Save it as a .csv file and choose it on the page to follow along. It holds `Bob Marsh` and `Robert Marsh` at one company with one phone number, `Liz Okafor` and `Elizabeth Okafor` at one company, `William Ashgrove` and `Bill Ashgrove` at one company, and `Tom Reyes` and `Tomas Reyes` at one company. With nicknames off the page finds 1 group holding 2 records, by the shared phone number. Tick "Also match nicknames in the first name column" and it finds 3 groups holding 6 records, 1 of them a strong match, and says "Nicknames on: 4 first names were compared as another name on the nickname list". Tom and Tomas stay apart, because that pair is not on the starter list. Add the line `Tom, Tomas` and there are 4 groups.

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

## Getting a file out of your CRM

Build a report or list view of the records you want to check, include the name, website, email, and phone columns plus the record ID, and export it as CSV or .xlsx. Add the street, city, and postal code columns if you want to match on address. Keeping the record ID means you can find each duplicate again when you merge, it keeps saved decisions attached to the right groups, and the merge map needs it. Add the record owner or lead source column if you want to see where duplicates come from.

## How matching works

Each value is cleaned up before it is compared.

| Column | What is ignored | Example of a match |
|---|---|---|
| Name | Capitals, punctuation, accents, a leading "The", `&` versus "and", and endings such as Inc, LLC, Ltd, Corp, Co, Company | `The Summit Row Coffee Company` and `Summit Row Coffee Co.` |
| Website | `http://`, `https://`, `www.`, paths, and capitals | `www.brightwell.example` and `http://brightwell.example/about` |
| Email | Capitals and spaces | `Finance@Brightwell.example` and `finance@brightwell.example` |
| Phone | Spaces, dashes, dots, brackets, and a leading `+1` | `555-010-0105` and `+1 555 010 0105` |
| Street address | Capitals, punctuation, accents, and common short forms: Street and St, Avenue and Ave, North and N. Suite, Ste, Unit, Apt, and `#` all mean the same thing | `220 Foundry Lane, Suite 5` and `220 Foundry Ln #5` |
| Postal code | Spaces, dashes, capitals, and the last four digits of a nine digit code | `33602-1234` and `33602` |

Two records land in the same group when they share any cleaned value. Groups chain: if A matches B on phone and B matches C on website, all three are one group.

**Confidence**

- **Strong match:** records share an email, or two records agree on two or more kinds of value (for example name and phone), and every record in the group is tied in that way. A chain of single shared values, such as a name shared with one record and a phone shared with another, needs review.
- **Needs review:** the group shares only one thing that is not an email. Two branches of one company can share a website. Two different companies can share a name.
- A group held together by a street address alone is always "Needs review". See below.

**Street address**

Pick the street address column, and the city and postal code columns if the file has them. The page picks them for you when the headers leave no doubt. A file with both a billing street and a shipping street is left for you to choose.

- A street address is never matched alone. It is paired with the postal code. When a record has no postal code, it is paired with the city. When a record has a street but neither, it is not matched on address.
- If the file has no city or postal code column at all, the address cell is taken to hold the full address.
- A line with no number in it, such as "Head office", is not used.
- A different suite or unit is a different address.
- Many companies share a building. An address match counts as one kind of value, so name plus address is a strong match. But when the address is the only thing joining records that otherwise do not match, the whole group is "Needs review", however strong its other matches are.
- City and postal code are only used beside a street address.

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

**Nicknames (optional)**

Tick "Also match nicknames in the first name column" and first names on the nickname list are treated as one name when the page matches the same person at the same company. `Bob Marsh` and `Robert Marsh` at the same company then match.

- The list is under "Nickname list" in step 2. Each line holds names that stand for the same first name, with a comma between them, such as `Bob, Robert` or `Liz, Beth, Elizabeth`. A semicolon, an equals sign or a tab works too. Capitals and accents are ignored.
- It starts as a short list of 53 lines of common English short forms. Change it, add lines, remove lines, or paste a list of your own. "Put the starter list back" and "Clear the list" do what they say. Press "Apply nickname list" or leave the box to use your changes.
- Only the first name column is touched, and only for the comparison. The last name and the company still have to agree. Company names and full names in the Name column are left alone, so `Bob's Diner` and `Robert's Diner` do not match.
- A nickname match is a person match like any other: "Needs review" on its own, and a strong match with a second shared value such as a phone number.
- The reason on the group shows the name the line stands for, which is the longest name on the line: `robert marsh at harbor and pine logistics`. Open "Why these matched" and the page says which rows were compared under another name, such as "the first name on row 2 (bob) was compared as robert".
- Two lines that share a name are joined, so every name on both stands for one name. `Al, Albert` and `Al, Alan` together would make Albert and Alan the same name. Keep a short form that stands for two different names off the list. The starter list has no name on two lines, and the page says how many lines are joined.
- A line needs two different names. A line with one name, more than 8 names, or a name longer than 40 characters cannot be used, and the page says how many of those there were. The list takes up to 500 lines.
- The list holds for the second file in step 4 and the earlier export in step 5 too.
- Group keys are made from the records as they are in the file. A group that is the same with nicknames on keeps its key, so a saved decision still fits.
- The list is held in the page's memory only. It stays while you load another file, and is gone when you reload the page.
- The [Dedupe CLI](https://github.com/shenrydev/Dedupe-CLI) has no nickname option, and neither has the shared matching engine. The names are swapped in this page before the engine compares the records. So with nicknames on, this page can find groups the command line tool does not, and a groups file from one will not line up with the other. Leave it off when the two have to agree. It is off by default.

**Preview the match options**

Press "Preview the match options" in step 2 to see what each option would give before you switch it. The page compares the file again with one choice changed at a time and fills in a table.

| Line | What is changed |
|---|---|
| The choices now | Nothing. These are the numbers the results show |
| Names spelled almost the same | The tick box, switched the other way |
| Company email domain | The tick box, switched the other way |
| Nicknames in the first name column | The tick box, switched the other way |
| One line for each column | A column in use is switched off. A column that is "Not used" is switched on, with the column its header suggests |

- Each line gives the duplicate groups, the strong matches and the records in groups, and says how that differs from the choices now, such as "1 more group, 2 more records" or "No change".
- A line that cannot be counted says which column to pick first. Similar names need the name column, the company email domain needs the email column, nicknames need the first name column, and city and postal code need the street address.
- A column that is "Not used" and has no header the page can guess is left out of the table.
- Every line uses the ignore list and the nickname list as they were for the results on screen.
- Nothing on the page changes. To use an option, switch it yourself. When you do, the preview is put away, because its numbers no longer start from the choices on screen.
- Each line is a full comparison, so a preview of a large file takes several times as long as the comparison did. For a file of 20,000 records or more it is counted in the background worker, one line at a time, and the table fills in as the answers arrive.
- The lines are counted one change at a time. Two options switched together can give something other than the two changes added up.

**Company email domain (optional)**

Tick "Also match on company email domain" to link records whose emails share a domain, such as `ap@brightwell.example` and `sales@brightwell.example`. Free mailboxes from public email providers are skipped, including their country versions. The list is in `match.js`. A shared domain never makes a strong match. Use it for account lists. In a list of people it groups colleagues. It is off by default.

The results also say how many records sit on a free mailbox.

**Ignore list**

Some values are shared by records that are not duplicates: the switchboard number of a shared office, a generic mailbox such as `info@`, a reseller's website. Type them in "Never match on these values" in step 2, one on each line, and press "Apply ignore list" or leave the box.

- A value can be an email address, a phone number, a website, a name or a street address. It is cleaned the way the matching cleans a cell, so `555-010-0100` on the list also covers `(555) 010-0100` and `+1 555 010 0100` in the file.
- A record that holds an ignored value is compared as if that one cell were empty. Its other values still count, so two records that share an ignored phone number and also a name are still grouped, by the name.
- A full email address only ever stands for an email. Ignoring `info@site.example` leaves the website `site.example` alone. A domain stands for a website or a name, and does not touch email addresses on that domain.
- The results say "N values ignored". A line that is blank once cleaned, such as `N/A`, or longer than 200 characters cannot be used, and the page says how many of those there were. The list takes up to 200 values.
- The list holds for the second file in step 4 and the earlier export in step 5 too.
- Only the comparison changes. The file's cells, the merge preview, the downloads and the data health table show every value as it is in the file. Group keys are made from the records as they are in the file, so a saved decision still fits a group whose rows are the same.
- The list is held in the page's memory only. It stays while you load another file, and is gone when you reload the page.

**Search and filters**

Above the groups are four filters and a search box. They narrow the list together.

- **Show:** all groups, strong matches only, or needs review only.
- **Decision:** any, undecided, merge, or not a duplicate.
- **Reason:** how the group matched: email, phone, name, website or address. A group with several reasons is shown under each of them. A company email domain counts as email. A similar name and the same person at the same company count as name.
- **Size:** how many records the group holds: 2 records, 3 to 5 records, or more than 5 records. Pairs are quick to check. A large group is often a chain of records joined by one shared value, and deserves a closer look.
- **Search:** looks in every cell of the group's records, in the reasons, and in the group key. Capitals are ignored. With several words, every word has to be found somewhere in the group, in any order. It is plain text, with no wildcards.

Under the filters the page says how many groups are shown, such as "Showing 2 of 8 groups". "Download groups as CSV", "Download merged records" and "Download merge map" cover the groups shown, so clear the search and filters to download everything. "Download decisions" always covers every group.

**Match a second file against the first**

Step 4 on the page takes a second file: a lead list next to the contacts in the first file, or a list you are about to import. It can be CSV or .xlsx. Its name, website, email, phone, street address, and person columns are found by their headers. Each row is marked "Already in your file" or "New", with the rows it matched and the reason. Filter to the new rows and download them.

- A row counts as already there when any one value matches. Check the reason before you drop it.
- "Matches rows" lists every record in the first file the row matches, up to 25. Past that the page says how many more there are.
- Similar-name matching is not used here. Only exact matches after cleaning.
- A value on more than 25 records in the first file is ignored, the same as in the main check.
- Values on the ignore list are left out here too, and nicknames are matched here when they are switched on.
- "Download the checked list" saves `checked-list.csv`: the rows shown, each with its status, the first row it matched, the reason, and all the rows it matched.
- "Download matched pairs" saves `matched-pairs.csv`: one row for each pair, whatever the filter shows.

| Column | What it holds |
|---|---|
| Second file row | Where the row sits in the second file |
| Second file ID | Its record ID, when you pick "Record ID column in the second file" |
| First file row | Where the record it matches sits in the first file |
| First file ID | That record's ID, when a "Record ID column" is picked in step 2 |
| Why | What the two share, such as "Same phone; Same name" |

- A workbook's first sheet is read. A large second file is read and matched in the background, like the first file.

**Compare with an earlier export**

Step 5 takes an export of the same records taken earlier, such as last quarter's, as CSV or .xlsx. The page finds its duplicate groups with the choices made in step 2 and says which way things are going, such as "Duplicates are growing: 6 groups in the earlier export, 8 now".

| Count | What it means |
|---|---|
| Groups then | Duplicate groups in the earlier export |
| Groups now | Duplicate groups in the file loaded in step 1 |
| New groups | Groups none of whose records were in a group before |
| Resolved groups | Earlier groups none of whose records are in a group now |

- A group that holds the same records as before is "Unchanged". A group that gained a record, lost one, or joins two earlier groups is "Changed". It is counted as neither new nor resolved.
- "Growing" and "shrinking" go by the number of groups. When that is level, they go by the number of records in a group. When the two move opposite ways, neither word is used and the page says both, such as "Fewer duplicate groups, but more records in them: 2 groups holding 4 records in the earlier export, 1 group holding 5 records now". That happens when two pairs are joined into one group of five by a new record.
- The table has a row for every group: its status, its number in the results above, the records it held then and now, the rows in each file, and why it matched. The note says how many of its records were not in the earlier export, and how many are no longer in the file. A resolved group with a record no longer in the file was most likely merged. One with every record still there was fixed some other way.
- The columns chosen in step 2 are found in the earlier export by their headers, capitals ignored. If one is missing, the page names it and compares nothing.
- The same matching choices are used for both exports: similar names, company email domain, nicknames, and the ignore list. Change one and the comparison runs again.
- Pick a "Record ID column" in step 2 and records are told apart by their ID. Without one they are told apart by their cleaned values, so a record edited since the earlier export counts as a different record, and two records with the same cleaned values cannot be told from each other. They are still counted one by one, so an exact copy added to a group shows as one record not in the earlier export.
- Decisions play no part. A group marked "Not a duplicate" is still counted.
- "Download the comparison" saves `duplicate-trend.csv`: one row for each group shown, with its status, both group keys, the record counts and the rows.
- The earlier export is dropped when you load another file in step 1. A workbook's first sheet is read. Two large exports are compared in the background.

**Which record to keep**

Each group gets one record marked "Keep". Pick the rule under the column picker:

- **The most complete record** (default): the one with the most filled-in cells across every column in the file. Ties go to the record that comes first.
- **The oldest or the newest record:** by a date column you choose. Dates are read the way your browser reads them. `2024-03-01` always works. `03/01/2024` is read as month first. If no date in a group can be read, the most complete record is used.

Under each group's records the page says which record is suggested and which of these steps decided it:

| What decided | What the group says |
|---|---|
| Filled cells | "Most filled cells: 10 of 10, against 9 on row 4." |
| A tie on filled cells | "Tied on filled cells: 10 of 10 here and on row 22, so the record that comes first is kept." |
| The date column | "Oldest record by Created Date: 2020-06-12." |
| A tie on the date | The date, then "Row 3 has the same date, so the record that comes first is kept." |
| No date that can be read | "No date in Created Date could be read in this group, so the most complete record is kept.", then the filled cells |

- When some dates in a group can be read and some cannot, the record is picked among the ones that can, and the group says which rows were not compared and to check them by hand. The line gets a mark at its left edge. A day-first date is the usual cause: `25/12/2023` cannot be read, while `05/06/2024` is read as May 6. Export dates as `2023-12-25` to be safe.
- The line is hidden for a group marked "Not a duplicate".
- The record is picked by the shared matching engine, as before. This line only explains the pick. It does not change it, and there is nothing to accept: the suggestion is in force as soon as the groups are shown, as it always was.

This is a suggestion for whoever does the merge. For "Needs review" groups the export says "Review first".

**Merge preview**

Open "Merge preview" in any group. It shows the record a merge would produce, one field per line.

- It starts from the record marked "Keep".
- A cell that is empty or a placeholder such as `N/A` is filled from the first other row in the group that has a real value. The field is marked "Filled from row N".
- Where another row holds a different real value, the field is marked "Conflict" and the other values are listed with their rows. The kept record's value wins.
- Values in the columns you matched on are compared after cleaning, so `(555) 010-0101` and `555.010.0101` are not a conflict. Other columns ignore capitals and extra spaces only.
- Columns listed under "Left out of conflicts" are shown with the tag "Expected to differ" and are not counted.

**Left out of conflicts**

A record ID is different on every record. Counted as a conflict, it would sit in every group and bury the real ones. So the page leaves some columns out of the conflict counts and lists them under the column pickers:

- Any column where at least 95% of the real values in the whole file are different from each other, once the column has 20 or more real values. Blank cells and placeholders are not counted. Capitals and extra spaces are ignored.
- The date column, when you ask to keep the oldest or the newest record.
- The record ID column, when you pick one.

The columns you match on are never picked this way. A conflict in a name or an email is worth seeing. Open "Change the columns left out" to tick a column that should be left out or untick one that should count. Your ticks win.

Columns left out are still filled from other rows when the kept record is empty. They are not counted in the preview, and not listed in the "Conflicting fields" column of `merged-records.csv`.

"Download merged records" saves `merged-records.csv`: one row for each group shown, with the merged values, the kept row, the rows merged into it, the fields filled from other rows, the fields in conflict, and the fields chosen by a keep rule. Groups marked "Not a duplicate" are left out. To rename or reorder its columns, see "Columns of the merged records file" below.

**Columns of the merged records file**

Open "Columns of the merged records file" in the results to make `merged-records.csv` match the column names your CRM import expects.

- Every column of your file has a line with a name box and two buttons. Type the name the column should be saved under. "Up" and "Down" move it one place. A name left blank keeps the name in the file.
- Tick "Leave out the audit columns" to save the file without the eight columns this page adds in front: Group, Match, Decision, Kept row, Merged rows, Fields filled from other rows, Conflicting fields and Fields chosen by a keep rule. When they are kept they stay first, under those names.
- Until you change something, the file is saved exactly as before: the eight audit columns, then the columns of your file under their own names in the file's order.
- Every column of your file is always saved. The mapping renames and reorders. It does not drop a column of yours.
- The page says how many columns are renamed and moved, and warns when two saved columns would have the same name, because most imports need every name once.
- "Save column mapping" saves `merged-records-columns.json`. It holds the name each column has in the file, the name it is saved under, the order, and the audit choice. It holds nothing from your records.
- "Load a column mapping (JSON)" puts a saved mapping on the file on screen. A column is found by the name it has in the file, capitals and outer spaces ignored, so the mapping still fits when the next export has its columns in another order. A column in the mapping that the file does not have is left out. A column of the file that the mapping does not list follows at the end under its own name. The page says how many of each there were.
- A name is cut at 200 characters. A name that starts like a formula gets the same leading `'` as any other cell when the file is written.
- Only `merged-records.csv` changes. The page, the other downloads and the names in "Conflicting fields" keep the names in your file.
- The mapping is held in the page's memory. It is gone when you reload or load another file, so save it to keep it. There are no ready-made mappings for any one CRM: the names are the ones you type.

A saved mapping looks like this, shortened here to two columns:

```json
{
  "tool": "crm-dedupe-auditor",
  "kind": "merged-records-columns",
  "version": 1,
  "dropAuditColumns": true,
  "columns": [
    { "from": "Account Name", "to": "Name" },
    { "from": "Account ID", "to": "External ID" }
  ]
}
```

**Keep rules**

Without a rule, every column keeps the kept record's value. Open "Choose a keep rule for a column" under the column pickers to give any column one of these:

| Rule | What it takes |
|---|---|
| Kept record's value | The default. The kept record's value, or the first other value when the kept cell is empty |
| Longest value | The value with the most characters |
| Newest record's value | The value from the record with the newest date in the date column |
| Oldest record's value | The value from the record with the oldest date in the date column |
| Most common value | The value most records in the group agree on |
| First filled value | The first real value in file order |

- A rule looks at every record in the group, the kept one included. Blank cells and placeholders are never chosen.
- A field a rule settles is not a conflict. The preview marks it "by keep rule" and lists the values it passed over.
- On a tie between different values the rule settles nothing: the kept record's value stays and the conflict is still shown. In the sample, "Longest value" on Account Name leaves group 8 in conflict, because `Juniper Gate Staffing` and `Orchard Quay Software` are the same length.
- A tie between values that mean the same, such as one phone number written two ways, goes to the kept record's own value.
- Newest and oldest need a date that can be read. With none in the group, the field is merged the usual way.
- When some of the records holding a value have a date that can be read and some do not, newest and oldest settle nothing. The record whose date cannot be read may be the newest or the oldest, so picking among the rest could take the wrong value. The kept record's value stays, the conflict is shown, and the preview names the rows whose date could not be read. A blank date counts as one that cannot be read.
- A rule wins over "Left out of conflicts". The record ID column never takes a rule, because an ID is never copied from one record to another.
- Rules are held in the page's memory, like decisions. They are gone when you reload or load another file.

The rules have the same names and outcomes as `--prefer` in the companion command line tool: `kept`, `longest`, `newest`, `oldest`, `most-common`, `filled-first`.

**Merge map**

A bulk merge in a CRM is done by record ID. Pick the "Record ID column" in step 2 and "Download merge map" saves `merge-map.csv`: one row for each record to merge away.

| Column | What it holds |
|---|---|
| Winner ID | The ID of the record to keep |
| Loser ID | The ID of the record to merge into it |
| Group key | The group's key |
| Match | "Strong match" or "Needs review" |
| Winner row, Loser row | Where each record sits in the file |
| Why this winner | The rule that picked the record to keep, such as "Most filled cells (10 of 10)", "Tie on filled cells (10 of 10), first record" or "Oldest by Created Date (2020-06-12)" |

- The button is switched off until a record ID column is chosen.
- It covers the groups shown, so the search box and the "Show", "Decision", "Reason" and "Size" filters apply. Filter to strong matches to leave the "Needs review" groups out.
- Groups marked "Not a duplicate" are left out.
- A merge is left out when either record has no ID. A whole group is left out when one of its IDs is on more than one row of the file. A merge by ID is not safe for those, and the page says how many were left out.
- The first six columns are the ones the companion command line tool writes with `--merge-map`, in the same order. "Why this winner" is a seventh column added by this page.

**Decisions**

Each group has three choices: "Undecided", "Merge", and "Not a duplicate". They are radio buttons, so they work from the keyboard.

- The page shows a count of each, and the "Decision" filter narrows the list to one of them.
- A group marked "Not a duplicate" shows "Leave as is" for every record. It is left out of the merged records download, the merge map, and the owner or source table.
- "Download groups as CSV" includes a "Group key" column and a "Decision" column.
- "Download decisions" saves `decisions.csv`: one row for every group with its key, its decision, the reason it matched, the row to keep, and the rows in the group.
- Decisions are held in the page's memory only. Nothing is saved or sent. Reload the page or load another file and they are gone, so download them before you leave.
- If you change a matching setting, a group made of the same rows keeps its decision. A group whose rows change loses it.

**Bulk decisions and undo**

- "Mark all shown strong matches as merge" marks every strong match left by the search and filters as "Merge", on every page of the list and not only the 50 on screen. The button shows how many groups it will mark.
- It only marks groups that are undecided. A group you already marked "Merge" or "Not a duplicate" is left as it is, and the page says how many were left.
- "Needs review" groups are never marked in bulk. Those need a person.
- "Undo last decision" takes back the last action that changed a decision: one group you marked, a bulk mark, or a decisions file you loaded. Every group in that action goes back to what it was before. Press it again to take back the action before that, up to the last 100 actions.
- The undo history is held in the page's memory, like the decisions. Loading another file or reloading the page empties it.

**Keyboard shortcuts**

Tick "Use keyboard shortcuts" under the bulk buttons to review without the mouse. The box starts unticked, and the page does nothing with a key press until you tick it.

| Key | What it does |
|---|---|
| `j` | Moves to the next group shown |
| `k` | Moves to the previous group shown |
| `m` | Marks the group you are on "Merge" |
| `n` | Marks the group you are on "Not a duplicate" |
| `u` | Puts the group you are on back to "Undecided" |

- The first press of `j` or `k` goes to the first group shown. The group you are on gets an outline, and the page says where you are, such as "Group 2, 2 of 8 shown."
- The keys follow the search and filters. At the last group shown `j` stays there and says so. Past the 50 groups on screen, `j` brings in the next 50.
- `m`, `n` and `u` work on the group that holds the focus, so they also work after you tab into a group. Press `j` first if you are not on one.
- A decision made by key is the same as one made by clicking. It is counted, and "Undo last decision" takes it back.
- The keys do nothing while you type in the search box, the ignore list or any other text box, or while a picker has the focus. A key pressed with Ctrl, Alt or the command key is left to the browser.
- The tick is held in the page's memory only. Reload the page and the shortcuts are off again.

**Group keys and loading decisions**

Every group gets a key such as `g-618bde48576d2867`. It is made from which records are in the group, not from where they sit in the file, so sorting the file does not change it.

- Pick a "Record ID column" and the key is made from the record IDs. It then survives edits to the records.
- With no record ID column, the key is made from the cleaned values you match on. Edit one of those values, or change which columns you match on, and the key changes.
- A record with a blank ID falls back to its cleaned values.
- A group that gains or loses a record gets a new key, so it comes back as undecided. That is on purpose: it is no longer the group you looked at.

"Load decisions" takes a CSV with a "Group key" column and a "Decision" column: a `decisions.csv` or `duplicate-groups.csv` saved from this page. Load the same export first, with the same columns picked, then load the decisions. The page says how many decisions were put back and how many keys in the file matched no group. The "Record ID column" picker starts at "Not used" each time a file is loaded, so a decisions file saved with a record ID column picked puts back nothing until the same column is picked again. When keys match no group, the page says to pick the same record ID column and load the file again.

The keys follow the same rule as the companion command line tool, so a groups file saved by its `audit --out` can be loaded here too, with "not a duplicate" typed in its Decision column. Pick the same record ID column here as you named there, or the keys will not match.

**Duplicates by owner or source**

Open "Duplicates by owner or source" in the results and pick a column under "Group duplicates by". A record owner or lead source column works well. The table lists each value in that column, how many records it has, how many of them are in a duplicate group, and the share. Values with the most duplicates come first.

- Capitals and outer spaces are ignored, so `Web Form` and `web form` are one value.
- Blank cells and placeholders are counted together as "(blank)".
- Only the 50 values with the most duplicates are listed. The page says how many values were left out and how many records they hold.

**Data health**

Open "Data health" in the results to see, for every column, how many cells are filled, empty, or placeholders. For the columns you matched on, it also counts emails, websites, and phone numbers that cannot be used.

**Field fill rates**

Open "Field fill rates" in the results. For every column in the file the table gives the number of records with a real value and the share, three ways:

| Column of the table | What it counts |
|---|---|
| All records | Every record read from the file |
| In duplicate groups | The records that sit in a duplicate group |
| Outside groups | The rest |

- "Filled" means the same as in the data health table: a real value. A blank cell and a placeholder such as `N/A` are not filled.
- A column that is fuller outside the groups than inside them is one a merge can fill from the other records.
- Every duplicate group found is counted, whatever its decision, and whatever the search and filters show.
- A share with no records to take it of, such as "In duplicate groups" when there are no groups, says "no records".
- "Download fill rates as CSV" saves `field-fill-rates.csv`: one row for each column, with the three record counts, the three filled counts and the three shares as numbers.
- "Copy summary as Markdown" includes the same table, for the first 30 columns.
- For a file of 20,000 records or more the counting is done in the background worker, together with the comparison.

**Spreadsheet workbooks (.xlsx)**

Drop an .xlsx file the same way as a CSV. It is unpacked in your browser, by this page's own code. The first sheet is read. If the workbook has more than one sheet, a "Sheet" picker appears.

- The first row with anything in it is the header row. Blank rows are skipped.
- Formulas are not calculated. The page reads the value the spreadsheet program saved with each formula.
- Dates stored as dates come through as day counts, such as `45292`. They are hard to read, and the oldest and newest rules may not read them at all. Format the date column as text before you save, or export CSV.
- Number formats are not applied. A phone number stored as a number arrives as its digits.
- Old `.xls` files, password protected workbooks, and `.xlsb` or `.ods` files are not read. Save as .xlsx or CSV.
- A second file in step 4 or an earlier export in step 5 can be a workbook too. Its first sheet is read. The decisions file must be CSV.
- It needs a current browser. Unpacking relies on a built-in browser feature that older browsers lack. The page says so if it is missing. CSV still works.

**Large files**

A CSV file of 2 MB or more is turned into rows in a background worker, and a file of 20,000 records or more is compared there, with the ignore list and the nickname list applied. The field fill rates are counted there too, and so is the preview of the match options. For a file the page read itself, such as a workbook, the page hands the worker the full rows along with the values to compare. The page says so and keeps responding while it works. The worker is the page's own `worker.js`, running in the same tab on your device. If the browser will not start it, the page does the work itself and says first that it will not respond while it works. An .xlsx workbook is unpacked in the page and, at 20,000 records or more, compared in the worker.

The second file in step 4 and the earlier export in step 5 follow the same rule, in a second copy of the same worker: a CSV file of 2 MB or more is read there, and the matching or the comparison runs there when the two files together hold 20,000 records or more. The same 50 MB and 200,000 record limits hold for each file.

**What it skips on purpose**

- Blank cells and placeholders such as `N/A`, `unknown`, `test`, and `000-000-0000`.
- Any value shared by more than 25 records. One email on 4,000 leads is a default value, not a duplicate signal. The page lists what it skipped.
- Any value on your ignore list.

**What it does not do**

- Loose fuzzy matching. The optional name check allows one typed character of difference and no more. `Harbor Logistics` and `Harbour Logistix` will not match on name.
- Nicknames, unless you switch them on. `Bob` and `Robert` are different first names until you tick the box, and then only names on your list are joined. The starter list is short and English. It does not know that `Tomas` may be `Tom`, and it leaves off short forms that stand for more than one name, such as `Alex`, `Chris`, `Pat` and `Sam`.
- Nicknames in a company name or a full name. Only the first name column is compared through the list.
- Telling which of two names a short form means. Two lines that share a name are joined into one.
- The same nickname matching in the command line tool. The Dedupe CLI has no nickname option, so its groups can differ from this page's when nicknames are on.
- Dropping one of your columns from the merged records file. The column mapping renames and reorders, and can leave out the audit columns only.
- Ready-made column mappings for a named CRM. You type the names.
- A name that ends in "& Co". `Acme & Co` is cleaned to `acme and`, because `&` becomes "and" before the ending "Co" is dropped. So it matches `Acme and Co` and `Acme & Company`, but not plain `Acme`.
- Websites with letters outside plain English, such as `münchen.de`. They are not read as a website, so they never match on website. The form that starts with `xn--` is read.
- Day-first dates. Dates are read the way your browser reads them, so `25/12/2023` cannot be read and `05/06/2024` is read as May 6. With the oldest or the newest record kept, a group where only some dates can be read picks among those, and the group says which rows were left out. A keep rule of newest or oldest settles nothing for such a group.
- Checking addresses against a postal database. `100 Main Street` and `100 Main St` match. `100 Main Street` and `100 Main` do not, and a misspelled street name does not either.
- Workbooks over 50 MB, or that unpack to more than 400 MB. Those are refused. Export CSV and split it.
- Merging. It finds duplicates, previews the merge, and hands you a list. It never changes your CRM.
- Saving your review. Decisions live in the open page only. Download them to keep them, and load the file back next time.
- Picking a winner in a conflict on its own. The kept record's value wins in the preview and in the merged records file unless you give the column a keep rule. Check conflicts by hand.
- Listing more than five other values for one field in a merge preview. Past five it says how many more there are.

## Security

Your file never leaves your browser, and the browser enforces that. An .xlsx workbook is unpacked in the page under fixed limits, and anything odd is refused. Review decisions, the ignore list, the nickname list, the column mapping and what you search for are never stored. A column mapping leaves the page only as a file you save yourself, and holds column names only. Every export is protected against spreadsheet formula injection. Details and how to verify it are in [SECURITY.md](SECURITY.md).

## Run the tests

Needs Node 20 or newer. No install step. The run is not instant: it reads a 200,000 row workbook and tries to unpack a file built to be huge.

```bash
node --test
```

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `csv.js` | Reads and writes CSV, with no dependencies |
| `xlsx.js` | Reads one sheet of an .xlsx workbook, with no dependencies |
| `match.js` | Cleans values, groups duplicates, and picks the record to keep. The same file, byte for byte, is in the [Dedupe CLI](https://github.com/shenrydev/dedupe-cli) and the [GTM MCP Server](https://github.com/shenrydev/gtmmcpserver), and a test pins its hash |
| `worker.js` | Reads and compares large files in the background, so the page stays usable |
| `keys.js` | Makes each group's key and reads a saved decisions file |
| `ignore.js` | Reads the ignore list and empties the ignored values before records are compared |
| `nicknames.js` | Holds the starter nickname list, reads the list in the box, and swaps a listed first name for the name its line stands for before records are compared |
| `health.js` | Measures how complete and clean each column is, and counts the fill rates inside and outside the duplicate groups |
| `merge.js` | Works out the single record a merge would produce, applies the keep rules, builds the merge map, says why a record is the suggested one to keep, and finds the columns expected to differ |
| `breakdown.js` | Counts duplicates for each value of a column, such as owner or source |
| `review.js` | Searches and filters the groups, picks the groups a bulk decision applies to, remembers decisions for undo, and says which key presses are shortcuts |
| `explain.js` | Says which cleaned values tied the records of a group, and writes the Markdown summary with every value from the file escaped |
| `compare.js` | Lists every record of the first file a row of a second file matches, and compares the duplicate groups of two exports: new, resolved, changed and unchanged |
| `preview.js` | Lists what a preview of the match options counts, and counts the groups and records one set of choices would give |
| `outmap.js` | Renames and reorders the columns of the merged records file, leaves out the audit columns, and writes and reads the mapping as JSON |
| `app.js` | Connects the page to the reader and the matching |
| `sample.js` | Made-up records for the sample buttons: an account list, a lead list, and an earlier export of the accounts |
| `guard.js` | Keeps the page hidden if another site tries to embed it |
| `style.css` | Styles, light and dark |
| `test/` | Tests for the CSV and .xlsx readers, the matching, the address matching, the second-list check, the data health check, the field fill rates, the merge preview, the reason for each suggested record to keep, the keep rules, the merge map, the group keys and decisions, the owner or source counts, the ignore list, the nickname list, the preview of the match options, the column mapping of the merged records file, the search and filters, the size filter, the keyboard shortcuts, bulk decisions and undo, the match explanations, the Markdown summary, the shared matching engine, the second file and its matched pairs, the comparison with an earlier export, the background worker, and the security promises |

## Want a database that stays clean?

Finding duplicates is step one. Keeping them out takes merge rules, a choice of which record wins, and checks at the point where records get created.

- **Guidebook:** a step-by-step guide to CRM cleanup and duplicate prevention is in progress.
- **Build it with me:** [start a conversation](https://seankhenry.com/?intent=project#contact).

## More free GTM tools

This is one of a series of open source tools. Each one is free, has no signup, and keeps your data on your machine. Three of them can optionally send text you pick to a model provider, with your own key, and only when you turn that on.

| Tool | What it does | Code |
|---|---|---|
| [Speed-to-Lead Calculator](https://seankhenry.com/tools/speed-to-lead-calculator) | How fast your team answers new leads, and what the delay costs. Runs in the browser. | [Source](https://github.com/shenrydev/speed-to-lead-calculator) |
| [Rev Share and Payout Calculator](https://seankhenry.com/tools/rev-share-payout-calculator) | Partner payouts, tiers, holds and statements from one file. Runs in the browser. | [Source](https://github.com/shenrydev/rev-share-payout-calculator) |
| [Dedupe CLI](https://seankhenry.com/tools/dedupe-cli) | The duplicate finder as a terminal command, with merge plans and cleaned files. | [Source](https://github.com/shenrydev/Dedupe-CLI) |
| [GTM Agent Skills](https://seankhenry.com/tools/gtm-agent-skills) | Skills that teach a coding agent common RevOps jobs. | [Source](https://github.com/shenrydev/gtm-agent-skills) |
| [GTM MCP Server](https://seankhenry.com/tools/gtm-mcp-server) | A read-only local MCP server with tools for CRM exports. | [Source](https://github.com/shenrydev/GTMMCPserver) |
| [RevOps Plugin for Claude Code](https://seankhenry.com/tools/revops-plugin) | The skills, an analyst agent and the server in one install. | [Source](https://github.com/shenrydev/RevOpspluginforClaudeCode) |
| [Awesome GTM Engineering](https://seankhenry.com/tools/awesome-gtm-engineering) | A curated list of open source GTM tools, with the license on every entry. | [Source](https://github.com/shenrydev/awesome-gtm-engineering) |
| [Agent Guardrail Starter](https://seankhenry.com/tools/agent-guardrail-starter) | A plan, limits, approval, a receipt and an undo between an automated agent and changes to your CRM records. | [Source](https://github.com/shenrydev/agent-guardrail-starter) |
| [GTM Systems Scorecard](https://seankhenry.com/tools/gtm-systems-scorecard) | Grades your go-to-market systems across six areas and ranks your own gaps. Runs in the browser. | [Source](https://github.com/shenrydev/GTM-Systems-Scorecard) |
| [ICP Account Scorer](https://seankhenry.com/tools/icp-account-scorer) | Scores every account in a CSV from 0 to 100 against your ideal customer profile, with a tier and the reasons. Runs in the browser. | [Source](https://github.com/shenrydev/ICP-account-scorer) |
| [Reverse Funnel Calculator](https://seankhenry.com/tools/reverse-funnel-calculator) | Works backwards from a revenue target to the deals, meetings and leads it takes, and the latest date each must exist. Runs in the browser. | [Source](https://github.com/shenrydev/reverse-funnel-calculator) |
| [Pipeline Coverage Calculator](https://seankhenry.com/tools/pipeline-coverage-calculator) | Says whether you have enough pipeline to hit the number, and how much more you need if not. Runs in the browser. | [Source](https://github.com/shenrydev/pipeline-coverage-calculator) |
| [Account Research Brief](https://seankhenry.com/tools/account-research-brief) | Paste what you already have about one account and get a one-page brief with fixed sections, every signal quoted from your own text. Runs in the browser. | [Source](https://github.com/shenrydev/account-research-brief) |
| [Call Transcript to CRM Notes](https://seankhenry.com/tools/call-transcript-to-crm-notes) | Paste one sales call transcript and get CRM-ready notes with fixed sections, every next step quoted from the transcript. Runs in the browser. | [Source](https://github.com/shenrydev/call-transcript-to-crm-notes) |
| [Sales Capacity Planner](https://seankhenry.com/tools/sales-capacity-planner) | How many reps you need, hired by when, to hit the number, from your own quota, ramp, attrition and hiring plan. Runs in the browser. | [Source](https://github.com/shenrydev/sales-capacity-planner) |
| [CAC Payback and LTV Calculator](https://seankhenry.com/tools/cac-payback-ltv-calculator) | What a customer costs to win, how long it takes to earn that back, and what a customer is worth, with the definition used shown. Runs in the browser. | [Source](https://github.com/shenrydev/cac-payback-ltv-calculator) |
| [Sales Commission Calculator](https://seankhenry.com/tools/sales-commission-calculator) | What each rep is paid on a set of closed deals under a tiered plan, with quota, tiers, a cap and a draw, and the working shown line by line. Runs in the browser. | [Source](https://github.com/shenrydev/sales-commission-calculator) |
| [Discount Impact Calculator](https://seankhenry.com/tools/discount-impact-calculator) | What a discount does to margin per deal and how many more deals it takes to make the same total margin, with the working shown line by line. Runs in the browser. | [Source](https://github.com/shenrydev/discount-impact-calculator) |
| [Outbound Math Calculator](https://seankhenry.com/tools/outbound-math-calculator) | How many accounts, contacts, replies and touches it takes to hold the meetings you need, from your own rates, with a check against the team's time. Runs in the browser. | [Source](https://github.com/shenrydev/outbound-math-calculator) |

Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
