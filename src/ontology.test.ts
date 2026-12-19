import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { extractOntologyJSON } from "onto-ts";
import { checkRules, ruleForm } from "./core/rule-check";
import { findOntologyDocuments, ontologyCandidates, readRuleBook, sourceFile } from "./ontology";

const example = readFileSync(new URL("../docs/examples/purchase-approval-ja.md", import.meta.url), "utf8");

function fixture() {
  const texts: Record<string, string> = {
    "notes/request.md": example.replace("type: Ontology", "type: 'Ontology'\nstale_after: \"2027-01-01\"").replace(/\r?\n/g, "\r\n"),
    "notes/unrelated.md": "# Title\n\ntype: Ontology",
    "notes/unreadable.md": "",
    "rules/ontology.md": example,
    "rules/sources/policy.md": "Policy",
    "sources/policy.md": "Other policy",
    "rules/custom.ontology.json": "{}",
    "nested/book.jsonld": Buffer.from(extractOntologyJSON(example)!).toString("base64"),
    "Ontologies/extra.md": example,
    "Secrets/keys.md": example, ".settings/config.json": "{}", "settings.json": "{}", "ledger.bean": "ignored",
  };
  const files = Object.keys(texts).map((name, index) => ({ id: String(index), name }));
  const readFile = vi.fn(async (id: string) => {
    const text = texts[files[Number(id)].name];
    if (!text) throw Error("unreadable");
    return text;
  });
  return {
    listFiles: vi.fn(async () => files), readFile, createFile: vi.fn(), updateFile: vi.fn(),
    searchFiles: vi.fn(async (query: string) => files.filter(f => f.name.includes(query))),
  };
}

it("uses nested web search or desktop inventory, scanning only on request", async () => {
  const drive = fixture();
  const candidates = await ontologyCandidates(drive);
  expect(drive.searchFiles).toHaveBeenCalledWith("");
  expect(drive.listFiles).not.toHaveBeenCalled();
  expect(await ontologyCandidates({ ...drive, searchFiles: undefined })).toEqual(candidates);
  expect(drive.readFile).not.toHaveBeenCalled();
  expect(candidates).toHaveLength(9);
  const controller = new AbortController();
  const results = await findOntologyDocuments(drive, candidates, controller.signal);
  expect(results.map(f => f.name).sort()).toEqual([
    "Ontologies/extra.md", "nested/book.jsonld", "notes/request.md", "rules/custom.ontology.json", "rules/ontology.md",
  ]);
  expect(drive.readFile).toHaveBeenCalledTimes(5);
  controller.abort();
  expect(await findOntologyDocuments(drive, candidates, controller.signal)).toEqual([]);
  expect(drive.readFile).toHaveBeenCalledTimes(5);
});

it("reads notes and base64 JSON-LD, ignoring example facts and respecting the policy threshold", async () => {
  const drive = fixture();
  for (const name of ["notes/request.md", "nested/book.jsonld"]) {
    const file = (await drive.searchFiles(name))[0];
    const { schema, subjects, review } = await readRuleBook(drive, file, "ja");
    expect(review).toBe(name.endsWith(".md") ? "2027-01-01" : undefined);
    expect(subjects).toEqual(["FastTrack"]);
    const form = ruleForm(schema, subjects[0], "ja");
    const judge = (amount: number, within_budget?: boolean) =>
      checkRules(schema, form, { values: { amount, within_budget }, related: {} }, "ja")[0];
    expect(judge(29800)).toMatchObject({ status: "unknown", missing: ["within_budget"] });
    expect(judge(29800, true).status).toBe("entailed");
    expect(judge(30000, true).status).toBe("refuted");
  }
  expect(drive.createFile).not.toHaveBeenCalled();
  expect(drive.updateFile).not.toHaveBeenCalled();
});

it("resolves OKF citations relative to their bundle and plain paths from the workspace", async () => {
  const drive = fixture();
  const file = (path: string) => sourceFile(drive, "rules/ontology.md", path);
  expect(await file("/sources/policy.md")).toEqual({ id: "4", name: "rules/sources/policy.md" });
  expect(await file("sources/policy.md")).toEqual({ id: "5", name: "sources/policy.md" });
  expect(await file("ontology.md")).toEqual({ id: "3", name: "rules/ontology.md" });
  for (const path of ["../request.md", "https://example.org", "//example.org", "/.settings/config.json", "Secrets/keys.md", "/missing.md"]) {
    expect(await file(path)).toBeUndefined();
  }
});
