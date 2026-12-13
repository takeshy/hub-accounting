/**
 * SettingsPanel - Plugin settings for accounting configuration.
 */

import { Guide } from "../guide/Guide";
import * as React from "react";
import { t, getLanguage } from "../i18n";
import { useLanguage } from "./useLanguage";
import { setState } from "../store";
import { AccountingSettings, DEFAULT_SETTINGS } from "../types";

const currencies = [
  "JPY", "USD", "EUR", "GBP", "CNY", "KRW", "TWD", "HKD", "SGD", "AUD",
  "CAD", "CHF", "NZD", "INR", "THB", "MYR", "IDR", "PHP", "VND", "BRL",
];

interface PluginAPI {
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
  language?: string;
}

interface SettingsPanelProps {
  api: PluginAPI;
  language?: string;
}

export function SettingsPanel(props: SettingsPanelProps) {
  const [customCurrency, setCustomCurrency] = React.useState(false);
  const [settings, setLocalSettings] = React.useState<AccountingSettings>(DEFAULT_SETTINGS);

  useLanguage(props.language ?? props.api.language);

  React.useEffect(() => {
    (async () => {
      const saved = (await props.api.storage.get("accountingSettings")) as Partial<AccountingSettings> | null;
      if (saved) {
        const merged = { ...DEFAULT_SETTINGS, ...saved };
        setLocalSettings(merged);
        setState({ settings: merged });
      }
    })();
  }, []);

  async function handleSave() {
    if (!/^[A-Z][A-Z0-9]*$/.test(settings.defaultCurrency)) {
      alert(t("settings.invalidCurrency"));
      return;
    }
    await props.api.storage.set("accountingSettings", settings);
    setState({ settings });
  }

  function handleReset() {
    setCustomCurrency(false);
    setLocalSettings(DEFAULT_SETTINGS);
  }

  const custom = customCurrency || !currencies.includes(settings.defaultCurrency);
  const monthNames = new Intl.DateTimeFormat(getLanguage(), { month: "long" });
  const names = typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames([getLanguage()], { type: "currency" }) : undefined;

  return (
    <div className="accounting-settings">
      <div className="accounting-panel-header">
        <h3>{t("plugin.name")} - {t("settings.title")}</h3>
        <Guide />
      </div>

      <div className="accounting-form">
        <label>{t("settings.defaultCurrency")}</label>
        <select
          aria-label={t("settings.defaultCurrency")}
          value={custom ? "" : settings.defaultCurrency}
          onChange={e => {
            const code = e.currentTarget.value;
            setCustomCurrency(!code);
            setLocalSettings({ ...settings, defaultCurrency: code });
          }}
        >
          {currencies.map(code => (
            <option key={code} value={code}>{names ? code + " · " + names.of(code) : code}</option>
          ))}
          <option value="">{t("settings.otherCurrency")}</option>
        </select>
        {custom && <input
          type="text"
          aria-label={t("settings.currencyCode")}
          placeholder={t("settings.currencyCode")}
          value={settings.defaultCurrency}
          onChange={e => setLocalSettings({ ...settings, defaultCurrency: e.currentTarget.value.toUpperCase() })}
          maxLength={5}
        />}

        <label>{t("settings.dateFormat")}</label>
        <select
          value={settings.dateFormat}
          onChange={(e) => {
            const v = e.target.value as AccountingSettings["dateFormat"];
            setLocalSettings((prev) => ({ ...prev, dateFormat: v }));
          }}
        >
          <option value="yyyy-MM-dd">yyyy-MM-dd</option>
          <option value="dd/MM/yyyy">dd/MM/yyyy</option>
          <option value="MM/dd/yyyy">MM/dd/yyyy</option>
        </select>

        <label>{t("settings.decimalPlaces")}</label>
        <select
          value={settings.decimalPlaces}
          onChange={(e) => {
            const v = Number(e.target.value);
            setLocalSettings((prev) => ({ ...prev, decimalPlaces: v }));
          }}
        >
          <option value={0}>0</option>
          <option value={2}>2</option>
          <option value={3}>3</option>
        </select>
        <label>{t("settings.directory")}</label>
        <input
          type="text"
          aria-label={t("settings.directory")}
          value={settings.directory ?? DEFAULT_SETTINGS.directory}
          onChange={(e) => {
            setLocalSettings((prev) => ({ ...prev, directory: e.target.value }));
          }}
          placeholder={t("settings.rootDirectory")}
        />

        <label>{t("settings.fiscalYearStart")}</label>
        <select
          aria-label={t("settings.fiscalYearStart")}
          value={settings.fiscalYearStartMonth}
          onChange={(e) => {
            const v = Number(e.target.value);
            setLocalSettings((prev) => ({ ...prev, fiscalYearStartMonth: v }));
          }}
        >
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{monthNames.format(new Date(2024, m - 1, 1))}</option>
          ))}
        </select>
      </div>

      <div className="accounting-form-actions">
        <button className="accounting-btn accounting-btn-primary" onClick={handleSave}>
          {t("save")}
        </button>
        <button className="accounting-btn" onClick={handleReset}>
          {t("reset")}
        </button>
      </div>
    </div>
  );
}
