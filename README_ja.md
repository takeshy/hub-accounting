# Accounting - 複式簿記

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/accounting-dark.png">
  <img src="docs/accounting.png" alt="サンプル帳簿のダッシュボードと会計サイドバー">
</picture>

Beancount互換の複式簿記を行う [KiokuFlow](https://github.com/takeshy/kiokuflow)／[KiokuFlow Desktop](https://github.com/takeshy/kiokuflow-desktop)共通プラグインです。勘定科目の管理、取引の記録、財務レポートの生成をプレーンテキストで行えます。

[English](README.md) · [Obsidian Desktop 版](https://github.com/takeshy/obsidian-accounting)

## 機能

- **Beancount形式** — 標準的な `.beancount` / `.bean` / `.ledger` ファイルの読み書き
- **複式簿記** — すべての取引は貸借一致が必要（借方 = 貸方）
- **勘定科目体系** — 5つの種別による階層的な勘定科目: 資産、負債、収益、費用、純資産
- **取引入力** — サイドバーのフォームから取引先、摘要、複数仕訳、タグ、リンクを入力
- **自動残高計算** — 1つの仕訳の金額を空欄にすると自動で補完
- **ダッシュボード** — 月別の収益と費用、純資産の推移、科目別の費用内訳を表示。パネル幅とライト・ダークテーマに合わせて表示が切り替わります。
- **財務レポート** — 貸借対照表、損益計算書、試算表
- **バリデーション** — 貸借不一致、未登録の勘定科目、閉鎖済み勘定科目の使用、残高アサーション
- **Beancountディレクティブ** — open、close、balance、pad、commodity、option
- **エクスポート** — Driveに `.beancount` ファイルとして保存
- **多言語UI** — 日本語・英語

## インストール

1. KiokuFlow の **Settings > Plugins**、またはKiokuFlow Desktop 0.8.1以降のPlugin managerを開く
2. `takeshy/hub-accounting` を入力
3. **Install** をクリック

両hostが同じGitHub Releaseを使用します。KiokuFlowは`main.js`を直接読み込み、KiokuFlow Desktopは`manifest.json`で宣言されたrepository管理の`patches/kiokuflow-desktop.patch`を適用します（GitHub Releaseではbasenameがasset名になります）。Desktopでは帳簿をactive Workspaceへ保存し、レポート画面を2つ目のsidebar tabとして表示します。Google Sheets出力はhostが任意のSheets APIを提供する場合だけ利用できます。

## 使い方

1. KiokuFlow サイドバーで Accounting パネルを開く
2. **新規帳簿** をクリックしてデフォルト勘定科目付きの帳簿を作成、または既存の `.beancount` ファイルを開く
3. **科目を開設** で勘定科目を追加 — 種別（資産、負債など）と名前を選択
4. **新規取引** で取引を記録 — 日付、取引先、摘要、2つ以上の仕訳を入力
5. **ダッシュボード** を開き、上部のタブ（幅が狭い場合は選択メニュー）で帳票を切り替えます。**仕訳帳** では取引先、摘要、勘定科目名で検索できます。

## 使い方ガイド

Accounting パネルまたはプラグイン設定の **使い方** から、日英各15項目の[オフラインガイド](docs/guide-ja.png)を開けます。画像はクリックで拡大できます。

- **[取引の入力](src/guide/ja/entry.png)**　保存先を確認し、新規入力するか直近の仕訳を複製します。複製時は添付ファイルが外れます。金額欄が空なら差額を入力できます。重複の警告が出たら保存前に内容を確認します。
- **[定期仕訳](src/guide/ja/monthly.png)**　元の取引で **翌月から毎月の定期仕訳にする** を選びます。対象月の候補を開いて確認し、保存します。該当日がない月は月末になります。元のチェックを外すと停止し、過去の仕訳の日付は引き続き修正できます。年度繰越後は新しい帳簿で再設定します。
- **[仕訳帳](src/guide/ja/journal.png)**　`#office` や `^order-12` を検索するか、タグ・リンクを押して絞り込みます。**未確定** から対象の仕訳を確定できます。未確定の仕訳も集計に含みます。
- **[銀行CSV取込](src/guide/ja/csv.png)**　相手科目の候補と重複をプレビューで確認します。候補は確定済み仕訳から1科目に絞れる場合、または記憶したルールがある場合に表示されます。空の摘要は対象外で、購入と返金は区別します。**次回もこの摘要に適用** を選んで取り込むと、帳簿パス、口座、通貨、入出金の方向ごとに科目を記憶します。
- **[月別比較](src/guide/ja/comparison.png)**　前月または前年同月と収益・費用・純利益を比較します。比較元がゼロなら増減率は「—」です。年度別の帳簿では同じフォルダの別年度ファイルも参照します。各帳票では期間ボタンで絞り込み、科目の金額を押して元帳を開けます。

### 領収書とAI入力

新規取引と編集の「添付ファイル」で、AIを使わずに1件添付できます。

- **ワークスペースから選択** でファイルを選びます。**保存時に帳簿の添付フォルダへ移動する** は初回オンで、次回から前回の選択を引き継ぎます。オフにすると元の場所のファイルを参照します。
- **アップロード** で端末のファイル（JPEG・PNG・WebP・GIF・BMP・TIFF・PDF、20 MBまで）を選びます。仕訳の保存時に、帳簿ごとのフォルダへ取引月別にコピーします。例えば `books/2026.beancount` の6月分は `books/2026-receipts/06/` に入ります。同名なら連番を付けます。

移動先はアップロードと同じです。保存前にキャンセルしてもファイルは移動・コピーされません。既存の仕訳を編集しただけでは添付を移動しません。別の帳簿からも参照している場合は移動をオフにしてください。 Web版での移動には移動機能に対応したKiokuFlowが必要です。旧版では元ファイルを参照します。

既存の画像やPDFは開いた状態で Accounting の **この領収書から仕訳を作成** を押すと元ファイルを紐付けられます。仕訳帳から添付を開けます。仕訳を削除してもファイルは残ります。

**AI入力** では取引内容や勘定科目などをホストのAIサービスへ送ります。Web版では選択した添付ファイルも送信し、対応端末ではカメラも使えます。Desktop版では設定済みのモデルを選んでテキストから仕訳を作成できます。保存前に仕訳案と添付を確認します。最後に選んだモデルとCSV分類ルールはプラグイン設定に保存されます。

### ダッシュボードへの埋め込み

KiokuFlowのダッシュボードに **会計レポート** を追加します。帳簿パス（例 `accounting/2026.beancount`）、帳票（損益計算書・貸借対照表・試算表・ダッシュボード）、対象月を設定します。月を空欄にすると今月になります。[ウィジェット](src/guide/ja/widget.png)は選択中の帳簿の保存に追従します。別の帳簿を表示中は **再読込** で更新できます。

## アーキテクチャ

```
src/
├── main.ts                  # プラグインエントリポイント
├── types.ts                 # 共有型定義 (Account, Transaction, LedgerData 等)
├── i18n.ts                  # 国際化 (en/ja)
├── store.ts                 # 状態管理
├── core/
│   ├── parser.ts            # Beancount形式パーサ
│   ├── formatter.ts         # Beancount形式フォーマッタ (LedgerData → テキスト)
│   ├── ledger.ts            # 帳簿エンジン（残高計算、バリデーション、CRUD）
│   └── reports.ts           # レポート生成（貸借対照表、損益計算書、試算表）
└── ui/
    ├── LedgerPanel.tsx      # サイドバーパネル（取引入力、勘定科目管理）
    ├── MainView.tsx         # メインビュー（レポート表示）
    └── SettingsPanel.tsx    # 設定ダイアログ
```

## 設定

| 設定 | デフォルト | 説明 |
|---|---|---|
| デフォルト通貨 | JPY | 一覧にない通貨は「その他…」でコードを指定 |
| 保存ディレクトリ | `accounting` | 空欄ならワークスペース直下 |
| 年度開始月 | 1月 | 会計年度が始まる月 |
| 日付形式 | yyyy-MM-dd | 日付の表示形式 |
| 小数点桁数 | 0 | 金額の小数点以下桁数 |

## 開発

```bash
npm install
npm run dev      # ウォッチモード
npm run build    # 型チェック + プロダクションビルド
npm test         # vitest 実行
```

### デプロイ

```bash
cp main.js styles.css manifest.json ~/pkg/kiokuflow/data/plugins/accounting/
```

## ライセンス

MIT
