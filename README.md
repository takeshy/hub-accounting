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
- **Auto-balancing** — leave one posting amount blank and it fills automatically
- **Dashboard** — compare monthly income and expenses, track net worth, and see spending by account. The layout adapts to the pane width and follows the host theme.
- **Financial reports** — balance sheet, income statement, trial balance
- **Validation** — unbalanced transactions, missing accounts, closed account usage, balance assertions
- **Beancount directives** — open, close, balance, pad, commodity, option
- **Export** — save to Drive as `.beancount` file
- **Bilingual UI** — English and Japanese

## Installation

1. Go to **Settings > Plugins** in KiokuFlow, or open the Plugin manager in KiokuFlow Desktop 0.8.1+
2. Enter `takeshy/hub-accounting`
3. Click **Install**

The same GitHub Release is used by both hosts. KiokuFlow loads `main.js` directly; KiokuFlow Desktop applies the repository-owned `patches/kiokuflow-desktop.patch` declared in `manifest.json` (GitHub publishes its basename as the release asset). Desktop stores ledgers in the active Workspace and exposes the report view as a second sidebar tab. Google Sheets export remains available only when the host provides the optional Sheets API.

## Usage

1. Open the Accounting panel in the KiokuFlow sidebar
2. Click **New Ledger** to create a ledger with default accounts, or open an existing `.beancount` file
3. Add accounts via **Add account** — choose a type (Assets, Liabilities, etc.) and name
4. Record transactions via **New Transaction** — enter date, payee, narration, and at least two postings
5. Open **Dashboard** and select a report from the tabs or the dropdown in narrow panes. In **Journal**, search by payee, narration, or account name.

## Illustrated guide

Click **Guide** in Accounting or the plugin settings. The [offline guide](docs/guide-en.png) covers 15 topics in English and Japanese. Click any screenshot to enlarge it.

- **[Transactions](src/guide/en/entry.png)** — Check the ledger path, then enter a transaction or duplicate a recent one. A copy omits the attachment. Use **Fill difference** for an empty amount. Check possible duplicates before saving.
- **[Monthly drafts](src/guide/en/monthly.png)** — Select **Suggest monthly from next month** on the original entry. Choose a month and review the draft before saving. Short months use the last available day. Stop suggestions by clearing the original checkbox. You can still change past dates. Set up recurring entries again after year-end close.
- **[Journal](src/guide/en/journal.png)** — Search for `#office` or `^order-12`, click a tag or link, or use **Incomplete** to find entries to mark complete. Reports include incomplete transactions.
- **[Bank CSV](src/guide/en/csv.png)** — Check duplicate warnings and suggested accounts in the preview. A suggestion requires a unique match in completed entries or a saved rule. Blank descriptions are skipped and refunds are distinct from purchases. Select **Remember for this description** before importing to save the account for that ledger path, bank account, currency and direction.
- **[Monthly comparison](src/guide/en/comparison.png)** — Compare income, expenses and net income against the previous month or the same month last year. A zero baseline shows a dash. For annual ledgers, Accounting can read a neighboring year’s file from the same folder. Use period shortcuts in reports and click account amounts to open the general ledger.

### Receipts and AI

Use **Attachment** when creating or editing a transaction to attach one file without AI.

- **Choose from workspace** lets you search by file name or path. **Move to the ledger’s attachment folder on save** starts checked and remembers your last choice. Uncheck it to link the file in place.
- **Upload** selects a file on your device (JPEG, PNG, WebP, GIF, BMP, TIFF or PDF up to 20 MB). Saving the transaction copies the file into a folder for that ledger and transaction month. For example, June receipts for `books/2026.beancount` go in `books/2026-receipts/06/`. A number is added if the name is taken.

Moves use the same folder as uploads. Canceling before saving leaves files untouched. Editing a transaction keeps its existing attachment in place. If other ledgers also reference the file, leave the move option off. Older KiokuFlow Web versions without file move support link the original in place.

To link an existing image or PDF, open it and choose **Create a transaction from this receipt** in Accounting. Click the attachment in Journal to open it. Deleting an entry keeps the file.

**AI Input** sends the description and account context through the host’s AI service. The web version also sends selected attachments and offers camera capture on supported devices. Desktop supports text prompts and configured models. Check the draft and attachment before saving. The last selected model and remembered CSV rules are stored in plugin settings.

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
