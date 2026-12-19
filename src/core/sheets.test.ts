import { expect, it, vi } from "vitest";
import { parse } from "./parser";
import { exportToGoogleSheets, type SheetsAPI } from "./sheets";

it("sends exact journal decimals as text and keeps regular amounts numeric", async () => {
  const ledger = parse([
    '2026-01-01 * "Precise"', "  Assets:Cash 0.123456789012345678 USD", "  Income:Sales",
    '2026-01-02 * "Simple"', "  Assets:Cash 1.25 USD", "  Income:Sales",
  ].join("\n"));
  const batchWriteSheet = vi.fn<SheetsAPI["batchWriteSheet"]>(async () => {});
  const createSpreadsheet = async () => ({ spreadsheetId: "id", url: "spreadsheet" });
  await exportToGoogleSheets({ createSpreadsheet, batchWriteSheet }, ledger, 2026, "", "9999-12-31", "USD", key => key);
  const { data } = batchWriteSheet.mock.calls[0][0];
  expect(data).toHaveLength(5);
  const [, precise, simple] = data[0].values;
  for (const i of [4, 8]) {
    expect(precise[i]).toBe("0.123456789012345678");
    expect(simple[i]).toBe(1.25);
  }
});
