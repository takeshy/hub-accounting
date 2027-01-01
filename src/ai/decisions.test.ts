import { expect, it, vi } from "vitest";
import { decisionClient, type DecisionsAPI } from "./decisions";
import { createEmptyLedger } from "../core/ledger";

const model = { id: "jev-latest", label: "JEV (TypeSafe)" };
const food = createEmptyLedger("JPY", "household", "2026-01-01").accounts.find(a => a.name === "Expenses:Food")!;
const context = { accounts: [food], currency: "JPY", household: true };
const line = { date: "2026-03-17", kind: "Expenses" as const, payee: "Store", description: "Bread", extra: "Private" };

it("sends only the needed fields for eligible items, and drops uncertain choices", async () => {
  const requestDecisions = vi.fn<DecisionsAPI["requestDecisions"]>(async () => ({ answers: {
    r0: { type: "choice", choice: "c2", confidence: 0.95 },
    r1: { type: "choice", choice: "c0", confidence: 0.3 },
  } }));
  const api = { listModels: async () => [model], requestDecisions };
  expect(decisionClient(api)).toBeUndefined();
  const client = decisionClient(api, model)!;
  const results = await client.classify(context, [line, line, { ...line, date: "2025-12-31" }], new AbortController().signal);
  expect(results).toEqual([{ account: food.name, tag: expect.any(String) }, undefined, undefined]);
  const [request] = requestDecisions.mock.calls[0];
  expect(JSON.stringify(request)).not.toMatch(/Private|2026|2025|r2/);
  expect(request.input).toContain("Bread");
  expect(request.modelId).toBe(model.id);
  expect(request.questions.r0.type).toBe("choice");
});

it("rejects unlisted categories and ignores a late response after cancellation", async () => {
  const requestDecisions = vi.fn(async () => ({ answers: { r0: { type: "choice", choice: "Expenses:Unknown" } } }));
  const client = decisionClient({ listModels: async () => [model], requestDecisions }, model)!;
  const controller = new AbortController();
  await expect(client.classify(context, [line], controller.signal)).rejects.toThrow();
  requestDecisions.mockResolvedValueOnce({ answers: { r0: { type: "choice", choice: "c0" } } });
  const call = client.classify(context, [line], controller.signal);
  controller.abort();
  await expect(call).rejects.toThrow();
});
