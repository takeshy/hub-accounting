/** Shared utilities: number formatting, currency, and ID generation. */

/** Generate a simple unique id */
export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Show every digit of a validated amount while reviewing the original receipt. */
export function formatReceiptTotal(value: string): string {
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? grouped + "." + fraction : grouped;
}

export function formatNum(n: number, decimals: number): string {
  if (decimals === 0 && Number.isInteger(n)) {
    return n.toLocaleString("en-US");
  }
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  JPY: "円",
  USD: "$",
  EUR: "€",
  GBP: "£",
};

/** Display label for a currency code (e.g. "JPY" → "円") */
export function currencyLabel(code: string): string {
  return CURRENCY_SYMBOLS[code] || code;
}

export function localDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
