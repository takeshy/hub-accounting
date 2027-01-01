# Accounting - Double-Entry Bookkeeping

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/accounting-en-dark.png">
  <img src="docs/accounting-en.png" alt="Dashboard and sidebar with a sample ledger">
</picture>

A shared [KiokuFlow](https://github.com/takeshy/kiokuflow) and [KiokuFlow Desktop](https://github.com/takeshy/kiokuflow-desktop) plugin for Beancount-compatible double-entry bookkeeping. Manage accounts, record transactions, and generate financial reports — all in plain text.

[Japanese / 日本語](README_ja.md) · [Obsidian Desktop edition](https://github.com/takeshy/obsidian-accounting)

## Features

- **Beancount format** — read and write standard `.beancount` / `.bean` / `.ledger` files
- **Double-entry bookkeeping** — every transaction must balance (debits = credits)
- **Chart of accounts** — hierarchical accounts with five types: Assets, Liabilities, Income, Expenses, Equity
- **Transaction entry** — sidebar form with payee, narration, multiple postings, tags, and links
- **[Check rules](#check-rules)** — generate questions from an OKF ontology and review decisions, missing answers, reasoning and sources
- **Auto-balancing** — leave one posting amount blank and it fills automatically
- **Dashboard** — compare monthly income and expenses, track net worth, and see spending by account. The layout adapts to the pane width and follows the host theme.
- **Financial reports** — balance sheet, income statement, trial balance
- **Validation** — unbalanced transactions, missing accounts, closed account usage, balance assertions
- **Beancount directives** — open, close, balance, pad, commodity, option
- **Export** — save to Drive as `.beancount` file
- **Bilingual UI** — English and Japanese

## Installation

**Desktop compatibility** — Accounting 0.8.0 requires a Desktop build that recognizes the `decisions` permission ([host change](https://github.com/takeshy/kiokuflow-desktop/commit/19ff1509bb71453e786f7679966b014b5ef9fb6d)). If you use the published Desktop 1.14.1 or earlier, keep [Accounting 0.7.0](https://github.com/takeshy/hub-accounting/releases/tag/v0.7.0) until you update Desktop.

1. Go to **Settings > Plugins** in KiokuFlow, or open the Plugin manager in KiokuFlow Desktop
2. Enter `takeshy/hub-accounting`
3. Click **Install**

The same GitHub Release is used by both hosts. KiokuFlow loads `main.js` directly; KiokuFlow Desktop applies the repository-owned `patches/kiokuflow-desktop.patch` declared in `manifest.json` (GitHub publishes its basename as the release asset). Desktop stores ledgers in the active Workspace and exposes the report view as a second sidebar tab. Google Sheets export remains available only when the host provides the optional Sheets API.

## Usage

1. Open the Accounting panel in the KiokuFlow sidebar
2. Click **New Ledger** to create a ledger with default accounts, or open an existing `.beancount` file
3. Add accounts via **Add account** — choose a type (Assets, Liabilities, etc.) and name
4. Record transactions via **New Transaction** — enter date, payee, narration, and at least two postings
5. Open **Dashboard** and select a report from the tabs or the dropdown in narrow panes. In **Journal**, search by payee, narration, or account name.

### Transactions before account opening

An opening date is the first day an account can be used in the ledger. A March 17 purchase may flag two accounts if you set up Supplies and Ordinary Deposit on April 6.

- If the receipt and payment account match, choose **Looks right**. Only the listed opening dates move back to March 17. The purchase date, amounts and other accounts stay unchanged.
- Choose **Edit** to open the original entry. Nothing changes until you save. The form confirms any opening date changes before saving, including for AI drafts.
- Where available, **Ask AI for help** sends account types, transaction and opening dates, and counts of accounts opened together. The model cannot change the ledger.

Entries outside the fiscal year or with ambiguous opening directives require manual review. Check the year and the source file.

[Example review](src/guide/en/opening.png)

### Household and business ledgers

- Click the ledger path, select **Household** and the fiscal year, then click **New Ledger**. With default settings, the 2026 business file is `accounting/2026.beancount` and the household file is `accounting/household/2026.beancount`. The two books have separate templates.
- [Record household expenses, income and transfers](src/guide/en/household.png). Review spending changes on the dashboard or use [By tag](src/guide/en/tags.png) to explore a category. For mixed receipts, separate the categories and compare the amounts with the receipt total.
- In a JPY business ledger, choose [Split household expense](src/guide/en/share.png). Enter the total, business percentage and payment account. Select a household ledger for the same fiscal year to link the personal share. Edit or delete the pair from the business ledger. The two files are saved in sequence. A failed business write triggers an attempt to restore the household file. Check both files if restoration fails.

## Check rules

Open **Check rules** in the sidebar, a transaction or the plugin settings. You can use this before creating a ledger. Evaluation runs locally without AI. Closing the window discards the answers and leaves the ledger unchanged.

1. Save the [sample purchasing policy](docs/examples/purchase-approval.md) in your workspace under its original filename.
2. Click **Check rules** and select `purchase-approval.md`. Search by path or check the box to scan Markdown notes for `type: Ontology` alongside standard ontology paths.
3. Enter `29800`. The result is **Undecided** until you answer **Within budget?**. Choose **Yes** for **Applies**, then change the amount to `30000` for **Does not apply**. Open **Reasoning** to inspect the conditions or click a source to open the note.

<img src="src/guide/en/rule-check.png" width="560" alt="Purchase approval awaiting a budget check">

Supported formats include standalone JSON-LD, fenced `jsonld` in Markdown and legacy `onto-schema/1` definitions. The picker lists `.jsonld`, `ontology.md`, `*.ontology.json` and files in `Ontologies/` first. Test cases embedded in a note never supply answers to the form.

The [Japanese interface](README_ja.md#個人事業の税務ルール) also offers optional [jp-tax-okf](https://github.com/takeshy/jp-tax-okf/releases/latest) sample rules. Install and update actions contact GitHub, verify the ZIP and write the definitions and sources to `Knowledge/jp-tax-okf/` in the workspace. The form switches between four topics and can also open the older `jp-tax-okf/ontology.md` file. They store version and checksum information and stop on local edits. If the host has cached an older ZIP, select the latest ZIP from the link shown. On Web, an interrupted install may leave new files in place. Retry to reuse matching files. These examples have not had professional review.

## Illustrated guide

Click **Guide** in Accounting or the plugin settings. The [offline guide](docs/guide-en.png) covers 21 topics in English and Japanese. Click any screenshot to enlarge it.

- **[Transactions](src/guide/en/entry.png)** — Check the ledger path, then enter a transaction or duplicate a recent one. A copy omits the attachment. Use **Fill difference** for an empty amount. Check possible duplicates before saving. **Save & next** keeps the date and clears the other fields. Open **Tags, memo & options** to set up monthly drafts or mark an entry incomplete.
- **[Monthly drafts](src/guide/en/monthly.png)** — Select **Suggest monthly from next month** on the original entry. Choose a month and review the draft before saving. Short months use the last available day. Stop suggestions by clearing the original checkbox. You can still change past dates. Set up recurring entries again after year-end close.
- **[Journal](src/guide/en/journal.png)** — Search for `#office` or `^order-12`, click a tag or link, or use **Incomplete** to find entries to mark complete. Reports include incomplete transactions.
- **[Bank CSV](src/guide/en/csv.png)** — Check duplicate warnings and suggested accounts in the preview. A suggestion requires a unique match in completed entries or a saved rule. Blank descriptions are skipped and refunds are distinct from purchases. Select **Remember for this description** before importing to save the account for that ledger path, bank account, currency and direction.
- **[Monthly comparison](src/guide/en/comparison.png)** — Compare income, expenses and net income against the previous month or the same month last year. A zero baseline shows a dash. For annual ledgers, Accounting can read a neighboring year’s file from the same folder. Use period shortcuts in reports and click account amounts to open the general ledger.

### Receipts and AI

Use **Attachment** when creating or editing a transaction to attach one file without AI. Drop an image or PDF onto the form, or paste an image. Click the image to enlarge it in the [receipt review](src/guide/en/review.png). Narrow panels show the image above the form. PDFs appear by file name.

- **Choose from workspace** lets you search by file name or path. **Move to the ledger’s attachment folder on save** starts checked and remembers your last choice. Uncheck it to link the file in place.
- **Upload** selects a file on your device (JPEG, PNG, WebP, GIF, BMP, TIFF or PDF up to 20 MB). Saving the transaction copies the file into a folder for that ledger and transaction month. For example, June receipts for `books/2026.beancount` go in `books/2026-receipts/06/`. A number is added if the name is taken.

Moves use the same folder as uploads. Canceling before saving leaves files untouched. Editing a transaction keeps its existing attachment in place. If other ledgers also reference the file, leave the move option off. Older KiokuFlow Web versions without file move support link the original in place.

To link an existing image or PDF, open it and choose **Create a transaction from this receipt** in Accounting. Click the attachment in Journal to open it. Deleting an entry keeps the file.

**AI Input** sends the description and account context through the host’s AI service. The web version also sends selected attachments and offers camera capture on supported devices. Desktop supports text prompts and configured models. Check the draft and attachment before saving. The last selected model and remembered CSV rules are stored in plugin settings.

Check the date, amounts and payment method, especially fields marked **AI estimate**. Drafts with out-of-year dates, incompatible currencies, unknown or closed accounts, invalid tax categories or unequal totals are rejected. If you send multiple files to the web model, select one file again in the entry form to link it.

After saving a new transaction with an attachment, choose **Read next receipt** on the web or **Enter next receipt** on Desktop.

Before AI submission or saving, the plugin checks other entries in this ledger for the same attachment path or identical file contents. It cannot compare the contents of unreadable attachments.

**AI model for category and tag suggestions** is off by default. Set it to request suggestions for a new entry, unmatched CSV rows or receipt items on the web. Use a version of KiokuFlow Web or Desktop that supports the Decisions API, grant the plugin the `decisions` permission and select a configured Gemini Decision 2 or JEV model. Requests share descriptions, merchant or item names and account choices with the selected model. Only the reading model receives the receipt file. Opening date advice is a separate action.

### Ledger text and precision

Editing a transaction preserves the original text of unrelated entries, including their comments, spacing and line endings. Edit an entry directly in the ledger file if the form cannot preserve its syntax. Debit and credit checks, balance assertions and year-end carry-forward use exact decimal arithmetic. Closing entries still use `Equity:OpeningCapital`. The freee CSV retains exact amounts. The Google Sheets journal receives amounts as text when converting them to numbers would lose digits.

### Dashboard widget

Add **Accounting report** to a KiokuFlow dashboard. Enter a ledger path such as `accounting/2026.beancount`, choose the income statement, balance sheet, trial balance or dashboard, and set the month. A blank month follows the current month. The [widget](src/guide/en/widget.png) follows saves to the active ledger. For another ledger, click **Refresh** to read the file again.

## Architecture

```
src/
├── main.ts                  # Plugin entry point
├── types.ts                 # Shared types (Account, Transaction, LedgerData, etc.)
├── i18n.ts                  # Internationalization (en/ja)
├── store.ts                 # State management
├── core/
│   ├── parser.ts            # Beancount format parser
│   ├── formatter.ts         # Beancount format formatter (LedgerData → text)
│   ├── ledger.ts            # Ledger engine (balances, validation, CRUD)
│   └── reports.ts           # Report generation (balance sheet, income statement, trial balance)
└── ui/
    ├── LedgerPanel.tsx      # Sidebar panel (transaction entry, account management)
    ├── MainView.tsx         # Main view (reports display)
    └── SettingsPanel.tsx    # Settings dialog
```

## Settings

| Setting | Default | Description |
|---|---|---|
| Default Currency | JPY | Choose a currency or select Other… for a custom code |
| Directory | `accounting` | Clear to save at the workspace root |
| Fiscal Year Start Month | January | First month of the fiscal year |
| Date Format | yyyy-MM-dd | Display format for dates |
| Decimal Places | 0 | Number of decimal places for amounts |

## Development

Use Node.js 22.18 or newer and Git.

```bash
npm install
npm run dev      # Watch mode
npm run build    # Type-check + production bundle
npm test         # Run vitest
```

### Deploy

```bash
cp main.js styles.css manifest.json ~/pkg/kiokuflow/data/plugins/accounting/
```

## License

MIT
