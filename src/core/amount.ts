import Big from "big.js";

// Reports use numbers. Keep a decimal override when conversion would lose digits.
export function amountFields(value: Big | string): { amount: number; exactAmount?: string } {
  const decimal = typeof value === "string" ? new Big(value.replace(/,/g, "").replace(/^\+/, "")) : value;
  const amount = decimal.toNumber();
  return Number.isFinite(amount) && decimal.eq(amount)
    ? { amount }
    : { amount, exactAmount: decimal.toFixed() };
}

export function decimalAmount(value: { amount: number | null; exactAmount?: string }): Big {
  return new Big(value.exactAmount ?? value.amount ?? 0);
}
