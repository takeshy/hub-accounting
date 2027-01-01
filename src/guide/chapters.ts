import enhome from "./en/home.png";
import ensettings from "./en/settings.png";
import encreate from "./en/create.png";
import enentry from "./en/entry.png";
import enopening from "./en/opening.png";
import enhousehold from "./en/household.png";
import enshare from "./en/share.png";
import entags from "./en/tags.png";
import enrules from "./en/rule-check.png";
import enai from "./en/ai.png";
import enreview from "./en/review.png";
import enjournal from "./en/journal.png";
import enmonthly from "./en/monthly.png";
import entemplate from "./en/template.png";
import enaccount from "./en/account.png";
import enbalance from "./en/balance.png";
import encsv from "./en/csv.png";
import enreports from "./en/reports.png";
import encomparison from "./en/comparison.png";
import enwidget from "./en/widget.png";
import enclose from "./en/close.png";
import jahome from "./ja/home.png";
import jasettings from "./ja/settings.png";
import jacreate from "./ja/create.png";
import jaentry from "./ja/entry.png";
import jaopening from "./ja/opening.png";
import jahousehold from "./ja/household.png";
import jashare from "./ja/share.png";
import jatags from "./ja/tags.png";
import jarules from "./ja/rule-check.png";
import jaai from "./ja/ai.png";
import jareview from "./ja/review.png";
import jajournal from "./ja/journal.png";
import jamonthly from "./ja/monthly.png";
import jatemplate from "./ja/template.png";
import jaaccount from "./ja/account.png";
import jabalance from "./ja/balance.png";
import jacsv from "./ja/csv.png";
import jareports from "./ja/reports.png";
import jacomparison from "./ja/comparison.png";
import jawidget from "./ja/widget.png";
import jaclose from "./ja/close.png";

export const chapters = {
  en: [
    { title: "Getting started", image: enhome,
      text: "Open Accounting in the sidebar. Check the ledger path before you save. Use Dashboard for reports and Journal to review entries. Desktop shows reports in a second sidebar tab." },
    { title: "Settings", image: ensettings,
      text: "The defaults are JPY, the accounting directory and a January start. Select Other… for a custom currency code. Save before creating a ledger." },
    { title: "Ledger files", image: encreate,
      text: "Choose the ledger type and fiscal year, then click New Ledger or open a .beancount, .bean or .ledger file in KiokuFlow. When there are several annual ledgers in your directory, use the year selector to switch." },
    { title: "Transactions", image: enentry,
      text: "Choose New Transaction and enter the date, payee and description. Select debit and credit accounts. Leave one amount empty for automatic balancing or use Fill difference. Open Tags, memo & options for monthly drafts or incomplete entries. Save & next keeps the date and clears the other fields. Under Attachment, Choose from workspace lets you move the file on save. The checkbox starts checked and remembers your last choice. Uncheck it to link the original in place. Upload copies a device file when you save. For example, June receipts for 2026.beancount go in 2026-receipts/06/." },
    { title: "Opening dates", image: enopening,
      text: "If you registered accounts late, check the transaction date and payment method. Looks right moves only the listed opening dates to the transaction date. Edit opens the entry form. Ask AI for help is optional and never writes to the ledger." },
    { title: "Household ledger", image: enhousehold,
      text: "Click the file path, select Household and choose the fiscal year. New Ledger keeps household entries in a separate file. For an expense, enter the total, category and payment account. Use Enter debits and credits to separate items on a mixed receipt. Check the receipt total before saving." },
    { title: "Split household expense", image: enshare,
      text: "In a JPY business book, choose Split household expense. Enter the total and business percentage. Select a household ledger for the same year to record the personal share there. Check both amounts and paths. Edit or delete linked entries in the business ledger." },
    { title: "By tag", image: entags,
      text: "Add a tag such as #groceries to an entry. Choose By tag in reports to compare income or expenses. Filter by account and expand a tag to see the entries behind the total." },
    { title: "Check rules", image: enrules,
      text: "Choose Check rules in the sidebar or a transaction. Select a .jsonld file or an OKF note. Search by path or scan Markdown notes for type: Ontology. Undecided highlights the questions you still need to answer. Open Reasoning or follow a source link to review the result. Answers stay in this window and leave the ledger unchanged." },
    { title: "AI and receipts", image: enai,
      text: "Choose a model and describe the transaction. On the web you can also attach an image or PDF for the model to read. Check the draft before saving. To skip AI, attach a receipt directly in the transaction form or link an open workspace file." },
    { title: "Check the receipt", image: enreview,
      text: "Drop an image or PDF on the entry form, or paste an image. Click the preview to enlarge it. Compare the date, amounts and payment method with the receipt, especially fields marked AI estimate. After saving a new entry with an attachment, choose Read next receipt on the web or Enter next receipt on Desktop. Desktop AI accepts text only." },
    { title: "Journal", image: enjournal,
      text: "Search by payee, description or account. Click #tags and ^links to filter. Use Incomplete to review pending entries and mark them complete. Duplicating an entry leaves out the attachment." },
    { title: "Monthly drafts", image: enmonthly,
      text: "Enable monthly suggestions on the original entry. Starting the following month, open Monthly drafts, pick a month and save after review. Short months use the last day. Turn off the original setting to stop. Past entries remain editable." },
    { title: "Templates", image: entemplate,
      text: "Open Templates to set a command name, accounts and multipliers. In the AI input box type / and select a template, then enter an amount. Template commands run locally." },
    { title: "Accounts", image: enaccount,
      text: "Use Add account to select a type and set the account name and opening date. Open Accounts to review the list and choose an account for its ledger." },
    { title: "Balance checks", image: enbalance,
      text: "Compare the opening balance on a date with your statement. To check the end of June, choose July 1 and enter the expected amount and currency." },
    { title: "Bank CSV", image: encsv,
      text: "Choose a CSV, bank account and format. Check the preview for duplicates and suggested accounts. Remember a description to reuse your choice. Blank descriptions are skipped for suggestions. Refunds and purchases are matched separately." },
    { title: "Reports", image: enreports,
      text: "Pick a report from the tabs or the menu on narrow screens. Choose a month or fiscal year with the shortcuts. Click an account amount in a statement for its ledger entries." },
    { title: "Monthly comparison", image: encomparison,
      text: "Select a month and compare income, expenses and net income with the previous month or the same month last year. A dash indicates a zero baseline. For annual ledgers, the comparison can read another year from the same directory." },
    { title: "Report widget", image: enwidget,
      text: "Add Accounting report to a KiokuFlow dashboard. In the widget settings enter the ledger path, choose a report and set the month. Leave the month blank for the current month." },
    { title: "Year-end close", image: enclose,
      text: "Check your balances and resolve warnings first. Choose Year-End Close to create the next fiscal year with opening balances. Existing ledgers are protected. Set up recurring entries again in the new year." },
  ],
  ja: [
    { title: "はじめに", image: jahome,
      text: "サイドバーで Accounting を開きます。保存前に帳簿のパスを確認しましょう。集計は「ダッシュボード」、取引の確認は「仕訳帳」を開きます。Desktop版の帳票はもう一つのサイドバータブに表示されます。" },
    { title: "初期設定", image: jasettings,
      text: "初期値は通貨が JPY、保存ディレクトリが accounting、年度開始月が1月です。通貨が一覧になければ「その他…」で指定できます。設定を保存してから帳簿を作成します。" },
    { title: "帳簿の作成と選択", image: jacreate,
      text: "帳簿の種類と年度を選び、「新規帳簿」を押します。既存の .beancount、.bean、.ledger ファイルは KiokuFlow から開きます。保存先に年度別の帳簿が複数あれば年度欄で切り替えられます。" },
    { title: "仕訳の入力", image: jaentry,
      text: "「新規取引」で日付、取引先、摘要を入力し、借方と貸方の科目を選びます。金額を1か所空けると自動で貸借が合います。「差額を入力」で金額を確認でき、重複の警告が出たら保存前に内容を確認できます。「タグ・メモ・その他の設定」で定期仕訳や未確定を選べます。「保存して次へ」は日付だけを残します。「添付ファイル」の「ワークスペースから選択」で選んだファイルは保存時に移動します。移動のチェックは初回オンで、次回から前回の選択を引き継ぎます。オフなら元の場所を参照します。「アップロード」は端末からコピーします。2026.beancount の6月分は 2026-receipts/06/ に入ります。" },
    { title: "開設日より前の取引", image: jaopening,
      text: "あとから科目を登録した場合は、取引日と支払方法を確認します。「問題ない」で表示された科目の開設日だけが取引日まで早まります。「修正」は元の取引を入力画面に開きます。「迷ったらAIに相談」だけでは帳簿は変わりません。" },
    { title: "家計簿", image: jahousehold,
      text: "帳簿のパスを押し、「家計簿」と年度を選んで「新規帳簿」を押すと、事業用とは別のファイルができます。支出は金額、費目、支払元で入力できます。食材と日用品を一緒に買った場合は「借方・貸方で入力する」で行を分け、レシートの合計と照合します。" },
    { title: "家事按分", image: jashare,
      text: "円建ての事業用帳簿で「家事按分」を選び、支払総額と事業割合を入力します。家計分も記録するには、同じ年度の家計簿を選びます。金額と保存先を確認して保存します。連動する取引の修正や削除は事業用帳簿から行います。" },
    { title: "タグ別集計", image: jatags,
      text: "取引に #自炊 などのタグを付けます。帳票で「タグ別集計」を選び、支出か収入を選びます。科目で絞り込んでからタグを開くと、合計に含まれる取引を確認できます。" },
    { title: "ルールで判定", image: jarules,
      text: "サイドバーか仕訳の「ルールで判定」で .jsonld ファイルや OKF ノートを選びます。ファイル名で検索するか、ノートの type: Ontology を探せます。「未確定」なら、枠で示された項目に回答してください。「判定の根拠」や出典のリンクから条件を確認できます。税務判定の見本は「個人事業の税務ルール」から取り込めます。判定しても仕訳は変わりません。" },
    { title: "AI入力と領収書", image: jaai,
      text: "モデルを選び取引内容を入力します。Web版では画像やPDFを添付してAIに送れます。仕訳案を確認して保存します。AIを使わずに入力フォームから領収書を添付したり、開いているファイルを紐付けたりすることもできます。" },
    { title: "領収書と仕訳の照合", image: jareview,
      text: "入力画面に画像やPDFを1件ドロップするか、画像を貼り付けます。画像はクリックで拡大できます。「AI推定」の項目を中心に、日付、金額、支払方法を領収書と照合します。添付付きの新規取引を保存すると、Web版は「次の領収書を読み取る」、Desktop版は「次の領収書を入力」から続けられます。Desktop版のAI入力はテキストのみです。" },
    { title: "仕訳の検索と修正", image: jajournal,
      text: "取引先、摘要、科目名で検索できます。#タグ や ^リンク を押して絞り込み、「未確定」で対象を確認して確定します。仕訳を複製すると添付ファイルは外れます。" },
    { title: "定期仕訳", image: jamonthly,
      text: "元の取引で「翌月から毎月の定期仕訳にする」を有効にします。翌月以降は「定期仕訳の候補」で対象月を選び、内容を確認して保存します。該当日がない月は月末になります。元の仕訳のチェックを外すと停止し、過去の仕訳は引き続き修正できます。" },
    { title: "テンプレート", image: jatemplate,
      text: "「テンプレート」でコマンド名、科目、倍率を設定します。AI入力欄で / を入力し、テンプレートを選んで金額を指定します。この操作はAIに送信されません。" },
    { title: "勘定科目", image: jaaccount,
      text: "「科目を開設」で種別、科目名、開設日を指定します。勘定科目一覧から科目を選ぶと元帳で明細を確認できます。" },
    { title: "残高の照合", image: jabalance,
      text: "指定日の開始時点の残高を明細と照合します。6月末の残高を確認する場合は7月1日を選び、科目、金額、通貨を指定します。" },
    { title: "銀行CSV取込", image: jacsv,
      text: "CSV、銀行口座、形式を選び、プレビューで重複や相手科目の候補を確認します。摘要ごとに科目を記憶できます。空の摘要は候補と記憶の対象外です。返金と購入は区別されます。" },
    { title: "レポート", image: jareports,
      text: "タブまたは狭い画面の選択メニューで帳票を切り替えます。今月や前年度のボタンで期間を指定できます。帳票の科目金額を押すと元帳を開きます。" },
    { title: "月別比較", image: jacomparison,
      text: "対象月を選び、収益・費用・純利益を前月または前年同月と比較します。比較元がゼロなら増減率は「—」です。年度別帳簿では同じフォルダにある別年度の帳簿も参照します。" },
    { title: "帳票ウィジェット", image: jawidget,
      text: "KiokuFlowのダッシュボードに「会計レポート」を追加します。ウィジェット設定で帳簿のパス、帳票、対象月を指定します。月を空欄にすると今月を表示します。" },
    { title: "年度繰越", image: jaclose,
      text: "残高や警告を確認してから「年度繰越」を選び、開始残高を含む翌年度の帳簿を作成します。既存の帳簿は上書きされません。定期仕訳は新年度の帳簿で再設定してください。" },
  ],
};
