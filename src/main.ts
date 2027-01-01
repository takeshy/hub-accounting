/**
 * Accounting - Beancount-compatible Double-Entry Bookkeeping Plugin for KiokuFlow
 *
 * Manages accounts, records transactions using double-entry bookkeeping,
 * and generates financial reports (balance sheet, income statement, trial balance).
 */

import { reportWidget } from "./ui/ReportWidget";
import { receiptMime } from "./receipts";
import { setLanguage, t } from "./i18n";
import { LedgerPanel } from "./ui/LedgerPanel";
import { SettingsPanel } from "./ui/SettingsPanel";
import { MainView } from "./ui/MainView";
import { JournalTemplate, AccountingSettings, DEFAULT_SETTINGS } from "./types";
import { getDefaultTemplates, householdTemplates } from "./core/templates";
import { closeLedger, setState, type LedgerFiles } from "./store";
import { adaptPluginAPI, accountingMainViewLocation } from "./host";

type FileTarget = { scope: string; isDirectory: boolean; path: string };
interface PluginAPI {
  registerWidget?(definition: ReturnType<typeof reportWidget>): void;
  language?: string;
  fileTree?: {
    registerContextMenuItem(action: {
      id: string; label: string; when: (target: FileTarget) => boolean; onClick: (target: FileTarget) => void;
    }): () => void;
  };
  registerView(view: {
    id: string;
    name: string;
    icon?: string;
    location: "sidebar" | "main";
    extensions?: string[];
    component: unknown;
  }): void;
  registerSettingsTab(tab: {
    component: unknown;
  }): void;
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
  drive: LedgerFiles;
}

class AccountingPlugin {
  private removeAction?: () => void;

  onload(hostAPI: PluginAPI): void {
    const api = adaptPluginAPI(hostAPI);
    if (api.language) setLanguage(api.language);
    api.registerWidget?.(reportWidget(api.drive));
    this.removeAction = api.fileTree?.registerContextMenuItem({
      id: "accounting-receipt", label: t("receipt.menu"),
      when: file => file.scope === "workspace" && !file.isDirectory && !!receiptMime(file.path),
      onClick: file => setState({ receiptPath: file.path }),
    });
    void api.storage.get("accountingSettings").then((saved) => {
      setState({ settings: { ...DEFAULT_SETTINGS, ...(saved as Partial<AccountingSettings>) }, settingsReady: true });
    }).catch((error) => {
      setState({ settingsReady: true });
      alert(String(error));
    });
    api.registerView({
      id: "accounting",
      name: "Accounting",
      location: "sidebar",
      component: LedgerPanel,
    });

    api.registerView({
      id: "accounting-main",
      name: "Accounting",
      location: accountingMainViewLocation,
      extensions: [".beancount", ".bean", ".ledger"],
      component: MainView,
    });

    api.registerSettingsTab({
      component: SettingsPanel,
    });

    void api.storage.get("householdTemplates").then(saved => {
      setState({ householdTemplates: Array.isArray(saved) ? saved : householdTemplates() });
    }).catch(() => setState({ householdTemplates: householdTemplates() }));

    // Load templates from storage (async, fire-and-forget)
    (async () => {
      try {
        const saved = await api.storage.get("journalTemplates") as JournalTemplate[] | null;
        // null = never saved → init with defaults.  Array (even empty) = user's intent.
        const templates = Array.isArray(saved) ? saved : getDefaultTemplates();
        setState({ templates });
        if (!Array.isArray(saved)) {
          await api.storage.set("journalTemplates", templates);
        }
      } catch {
        setState({ templates: getDefaultTemplates() });
      }
    })();
  }

  onunload(): void {
    this.removeAction?.();
    closeLedger();
  }
}

module.exports = AccountingPlugin;
