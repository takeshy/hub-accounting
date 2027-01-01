import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { compileDecisionTable, extractOntologyJSON, ontologyDocument, schemaFromJSON, schemaToJSON } from "onto-ts";
import { checkRules, evaluateRules, judgementsOf, loadRuleBook, RuleBookError, ruleForm, subjectConcepts } from "./rule-check";

const json = readFileSync(new URL("./fixtures/shori-kubun.json", import.meta.url), "utf8");
const markdown = `---\ntype: Ontology\ntitle: 処理区分\n---\n\n\`\`\`json\n${json}\n\`\`\`\n`;

describe("rule check", () => {
  const schema = loadRuleBook(markdown);

  it("derives subjects, questions and judgements from the ontology", () => {
    expect(subjectConcepts(schema).sort()).toEqual(["Asset", "Taxpayer"]);
    expect(judgementsOf(schema, "Asset")).toEqual(expect.arrayContaining(["ShogakuAsset", "IkkatsuOption", "ChushoTokureiOption"]));
    const form = ruleForm(schema, "Asset");
    expect(form.fields).toContainEqual(expect.objectContaining({ property: "acquired_on", label: "取得日", type: "date" }));
    expect(form.groups).toMatchObject([{ property: "owner", label: "所有者", concept: "Taxpayer", multiple: false }]);
    expect(form.fields).toContainEqual(expect.objectContaining({ key: "owner/employees", property: "employees", label: "常時使用する従業員の数", type: "integer", group: "owner" }));
  });

  it("judges an asset and cites the provisions", () => {
    const form = ruleForm(schema, "Asset");
    const results = checkRules(schema, form, {
      values: { acquisition_cost: 150000, acquired_on: "2026-06-01", lease_asset: false, lent_not_main: false, short_life: false },
      related: { owner: { blue_return: true, employees: 1 } },
    });
    const byConcept = Object.fromEntries(results.map(r => [r.concept, r]));
    expect(byConcept.ShogakuAsset.status).toBe("refuted");
    expect(byConcept.IkkatsuOption.status).toBe("entailed");
    expect(byConcept.ChushoTokureiOption.status).toBe("entailed");
    expect(byConcept.ChushoTokureiOption.citations.map(c => c.id)).toContain("sochi-28-2");
  });

  it("points at the unanswered questions that would decide a judgement", () => {
    const form = ruleForm(schema, "Asset");
    const results = checkRules(schema, form, { values: { acquisition_cost: 150000 }, related: { owner: { blue_return: true } } });
    const chusho = results.find(r => r.concept === "ChushoTokureiOption")!;
    expect(chusho.status).toBe("unknown");
    expect(chusho.missing).toEqual(expect.arrayContaining(["lease_asset", "lent_not_main", "acquired_on", "owner/employees"]));
    expect(chusho.missing).not.toContain("owner/blue_return");
    expect(chusho.missing).not.toContain("acquisition_cost");
  });

  it("explains broken ontologies and answers", () => {
    expect(() => loadRuleBook("# nothing")).toThrow(RuleBookError);
    const form = ruleForm(schema, "Asset");
    expect(() => checkRules(schema, form, { values: { acquired_on: "2026-02-30" }, related: {} })).toThrow(/acquired_on/);
  });

  it("keeps typed subjects and related fields when the legacy schema is saved as JSON-LD", () => {
    const converted = loadRuleBook(ontologyDocument(loadRuleBook(json)));
    expect(subjectConcepts(converted).sort()).toEqual(["Asset", "Taxpayer"]);
    expect(ruleForm(converted, "Asset").toJSON()).toEqual(ruleForm(schema, "Asset").toJSON());
  });
});

describe("JSON-LD rules without declared subjects", () => {
  const note = ontologyDocument({
    format: "onto-schema/1",
    prefix: "https://example.org/orders#",
    sources: { policy: { title: "Policy", resource: "Ontologies/Orders.md" } },
    properties: {
      total: { type: "integer", functional: true, label: "商品合計" },
      buyer: { functional: true, label: "購入者" },
      active: { type: "boolean", functional: true },
      purchases: { type: "integer", functional: true },
    },
    concepts: {
      Shipping: {
        equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }],
        sources: ["policy"],
      },
      Member: {
        equivalentTo: [
          { op: "hasValue", property: "active", value: true },
          { op: "dataSome", property: "purchases", range: { gte: 5 } },
        ],
      },
      Discount: {
        equivalentTo: ["Shipping", { op: "some", property: "buyer", isA: "Member" }],
      },
    },
  }, { facts: { individuals: { item: { values: { total: 5000 } } } } });
  const schema = loadRuleBook(note, "ja");

  it("reads a standalone file or a fenced definition and skips test facts", () => {
    const raw = extractOntologyJSON(note)!;
    for (const source of [raw, note, note.replace("jsonld", "json-ld").replace(/\n/g, "\r\n")]) {
      const book = loadRuleBook(source);
      expect(subjectConcepts(book).sort()).toEqual(["Discount", "Member", "Shipping"]);
      const form = ruleForm(book, "Shipping");
      expect(form.fields).toMatchObject([{ property: "total", label: "商品合計", type: "integer" }]);
      const judge = (total?: number) => checkRules(book, form, { values: { total }, related: {} })[0];
      expect(judge()).toMatchObject({ status: "unknown", missing: ["total"] });
      expect(judge(4999).status).toBe("refuted");
      expect(judge(5000)).toMatchObject({ status: "entailed", citations: [{ resource: "Ontologies/Orders.md" }] });
    }
  });

  it("derives a buyer form from the relation without assuming membership", () => {
    const form = ruleForm(schema, "Discount");
    expect(form.groups).toMatchObject([{ property: "buyer", label: "購入者", concept: null }]);
    expect(form.fields.map(f => [f.group, f.property])).toEqual([
      [undefined, "total"], ["buyer", "active"], ["buyer", "purchases"],
    ]);
    const judge = (purchases?: number) => checkRules(schema, form, {
      values: { total: 5000 }, related: { buyer: { active: true, purchases } },
    }, "ja")[0];
    expect(judge()).toMatchObject({ status: "unknown", missing: ["buyer/purchases"] });
    expect(judge(5).status).toBe("entailed");
    expect(judge(4).status).not.toBe("entailed");
  });

  it("rejects test data alone and surfaces invalid definitions", () => {
    expect(() => loadRuleBook('```json\n{"individuals":{}}\n```')).toThrow(RuleBookError);
    expect(() => loadRuleBook('```jsonld\n{bad}\n```', "ja")).toThrow(/オントロジーが無効/);
  });
});

describe("onto-ts decision forms", () => {
  const example = (name: string) => readFileSync(new URL("../../node_modules/onto-ts/examples/" + name, import.meta.url), "utf8");

  it("keeps repeated line items separate and waits for an explicit complete list", () => {
    const schema = loadRuleBook(example("order-lines.md"));
    const form = ruleForm(schema, "Order");
    const related = { "lines/product": { price: 1 }, "lines[1]/product": { price: 5000 } };
    expect(form.layout({}, ["lines[1]"]).byKey.has("lines[1]/product/price")).toBe(true);
    const judge = (closed?: boolean) => evaluateRules(form, { values: { "@closed/lines": closed }, related });
    expect(judge().results.find(r => r.concept === "Pair")).toMatchObject({ status: "unknown", missing: ["@closed/lines"] });
    expect(judge(true).results.map(r => r.status)).toEqual(["entailed", "entailed"]);
    expect(judge(true).markdown()).toContain("Decision report");
    expect(judge(true).markdown()).not.toContain('"price": 5000');
  });

  it("resolves priority and exclusion, including when the note has compiled predicates", () => {
    const base = loadRuleBook(ontologyDocument(schemaFromJSON({
      format: "onto-schema/1", prefix: "https://example.org/request#",
      properties: { personal: { type: "boolean", functional: true } },
      concepts: { Request: { properties: ["personal"] } },
    })));
    const table = { subject: "Request", rows: [
      { id: "Excluded", priority: 10, when: { personal: true }, outcome: null },
      { id: "Default", priority: 1, when: {}, outcome: "accept" },
    ] } as const;
    const policy = compileDecisionTable(base, table);
    const compiled = ontologyDocument(policy.schema);
    const block = "\n```decision-table\n" + JSON.stringify(table) + "\n```";
    const legacy = "```json\n" + JSON.stringify(schemaToJSON(base)) + "\n```";
    for (const doc of [compiled, ontologyDocument(base) + block, legacy + block]) {
      const schema = loadRuleBook(doc);
      expect(subjectConcepts(schema)).toEqual(["Request"]);
      const judge = (personal?: boolean) => evaluateRules(ruleForm(schema, "Request"), { values: { personal }, related: {} });
      expect(judge().decision).toMatchObject({ status: "unknown", outcome: null });
      expect(judge(true).decision).toMatchObject({ status: "notApplicable", selected: ["Excluded"] });
      expect(judge(false).decision).toMatchObject({ status: "decided", outcome: "accept" });
      expect(judge(false).markdown()).toContain("accept");
    }
    expect(() => loadRuleBook(compiled + "\n```decision-table\n{}\n```")).toThrow(RuleBookError);
  });
});
