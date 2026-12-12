import * as React from "react";
import { getLanguage, setLanguage, subscribeLanguage } from "../i18n";

/** The host can mount the report, sidebar and settings in separate React roots. */
export function useLanguage(language?: string) {
  const current = React.useSyncExternalStore(subscribeLanguage, getLanguage);
  React.useLayoutEffect(() => {
    if (language) setLanguage(language);
  }, [language]);
  return current;
}
