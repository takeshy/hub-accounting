/**
 * Judge an item (an asset, a taxpayer, ...) against the rules of an OKF bundle's ontology.
 *
 * The ontology may be JSON-LD or a legacy onto-schema/1 document. The questions come from its properties,
 * the judgements from its defined concepts, and every judgement cites the bundle's sources.
 */
import {
  axiomToJSON,
  evaluateFacts,
  extractOntologyJSON,
  validateOntology,
  type Citation,
  type FactNeed,
  type FillerJSON,
  type Schema,
} from "onto-ts";

export type FieldType = "integer" | "string" | "boolean" | "date";

/** One question about the item, or about something it refers to (`group`). */
export interface RuleField {
  /** The property the answer is stored under. */
  property: string;
  label: string;
  type: FieldType;
  /** For a field about a related individual: the object property that leads to it. */
  group?: string;
}

/** A related individual the item refers to through an object property (e.g. its owner). */
export interface RuleGroup {
  property: string;
  label: string;
  /** Only an explicit range is known in advance. A rule's target still needs to be proved. */
  concept?: string;
  conceptLabel?: string;
}

export interface RuleForm {
  concept: string;
  conceptLabel: string;
  fields: RuleField[];
  groups: RuleGroup[];
}

export type Answer = number | string | boolean;
/** Answers keyed by property; related individuals' answers under their object property. */
export interface RuleAnswers {
  values: Record<string, Answer | undefined>;
  related: Record<string, Record<string, Answer | undefined>>;
}

export interface Judgement {
  concept: string;
  label: string;
  status: "entailed" | "refuted" | "unknown";
  explanation: string;
  citations: readonly Citation[];
  /** Fields whose answers would decide an unknown judgement. Keys are `group/property` or `property`. */
  missing: string[];
  /** Missing facts the form cannot ask (relations, closures, memberships). */
  otherNeeds: string[];
}

export class RuleBookError extends Error {
  constructor(message: string, readonly issues: readonly { path: string; message: string }[] = []) {
    super(issues.length > 0 ? `${message}\n${issues.map(i => `${i.path}: ${i.message}`).join("\n")}` : message);
    this.name = "RuleBookError";
  }
}

const SUBJECT = "item";

/** The current reader extracts JSON-LD only. Skip test facts when looking for a legacy definition. */
function legacyDefinition(markdown: string): string | null {
  const fences = /^(```+|~~~+)[ \t]*json[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*\r?$/gim;
  for (const [, , body] of markdown.matchAll(fences)) {
    if (/"format"\s*:\s*"onto-schema\/1"/.test(body)) return body;
  }
  return null;
}

/** Read a standalone definition or an OKF note. Never use the note's test answers as input. */
export function loadRuleBook(markdown: string, lang = "en"): Schema {
  const json = markdown.trimStart().startsWith("{") ? markdown : extractOntologyJSON(markdown) ?? legacyDefinition(markdown);
  if (json === null) throw new RuleBookError(lang.startsWith("ja")
    ? "JSON-LD または onto-schema/1 の定義が見つかりません。"
    : "No JSON-LD or onto-schema/1 definition found.");
  const result = validateOntology(json, { draft: true, lang });
  if (!result.ok) throw new RuleBookError(lang.startsWith("ja") ? "オントロジーが無効です。" : "The ontology is invalid.", result.issues);
  return result.schema;
}

export function conceptLabel(schema: Schema, name: string, lang: string): string {
  const meta = schema.conceptMeta(name);
  return meta.label(lang) ?? meta.label() ?? name;
}

function dataField(schema: Schema, property: string, group?: string): RuleField | null {
  const spec = schema.properties.get(property);
  if (!spec || spec.isObject() || spec.isTerm()) return null;
  const field: RuleField = { property, label: spec.label ?? property, type: spec.type as FieldType };
  if (group) field.group = group;
  return field;
}

/** Collect inputs at one level. Conditions on a related individual belong in its own group. */
function inputsOf(schema: Schema, rules: FillerJSON[]): Map<string, FillerJSON[]> {
  const inputs = new Map<string, FillerJSON[]>();
  const visited = new Set<string>();
  function visit(rule: FillerJSON): void {
    if (typeof rule === "string") {
      if (visited.has(rule)) return;
      visited.add(rule);
      const meta = schema.conceptMeta(rule);
      for (const key of meta.properties) if (!inputs.has(key)) inputs.set(key, []);
      meta.parents.forEach(visit);
      for (const axiom of [...meta.axioms, ...meta.restrictions]) visit(axiomToJSON(axiom));
    } else if (rule.op === "not") {
      visit(rule.of);
    } else if (rule.op === "intersection" || rule.op === "union") {
      rule.of.forEach(visit);
    } else {
      const targets = inputs.get(rule.property) ?? [];
      if ("isA" in rule && rule.isA) targets.push(rule.isA);
      if ("notA" in rule) targets.push(rule.notA);
      inputs.set(rule.property, targets);
    }
  }
  rules.forEach(visit);
  return inputs;
}

/** Group judgements under their declared subjects. Standalone rules get their own forms. */
export function subjectConcepts(schema: Schema): string[] {
  const names = [...schema.concepts.keys()];
  const subjects = names.filter(name => !schema.conceptMeta(name).axioms.length && judgementsOf(schema, name).length > 0);
  const grouped = new Set(subjects.flatMap(name => judgementsOf(schema, name)));
  const standalone = names.filter(name => schema.conceptMeta(name).axioms.length && !grouped.has(name));
  return [...subjects, ...standalone].filter(name => ruleForm(schema, name).fields.length > 0);
}

/** A standalone rule is itself the judgement, never an assumed fact. */
export function judgementsOf(schema: Schema, concept: string): string[] {
  if (schema.conceptMeta(concept).axioms.length) return [concept];
  return schema.descendantsOf(concept).filter(name => schema.conceptMeta(name).axioms.length > 0);
}

/** The questions to ask about an individual of `concept`, and about the individuals it refers to. */
export function ruleForm(schema: Schema, concept: string, lang = "en"): RuleForm {
  const fields: RuleField[] = [];
  const groups: RuleGroup[] = [];
  for (const [property, targets] of inputsOf(schema, [concept, ...judgementsOf(schema, concept)])) {
    const spec = schema.properties.get(property);
    if (!spec) continue;
    if (spec.isObject()) {
      const group: RuleGroup = { property, label: spec.label ?? property };
      if (spec.range) {
        group.concept = spec.range;
        group.conceptLabel = conceptLabel(schema, spec.range, lang);
        targets.unshift(spec.range);
      }
      const related: RuleField[] = [];
      for (const inner of inputsOf(schema, targets).keys()) {
        const field = dataField(schema, inner, property);
        if (field) related.push(field);
      }
      if (related.length) {
        groups.push(group);
        fields.push(...related);
      }
      continue;
    }
    const field = dataField(schema, property);
    if (field) fields.push(field);
  }
  return { concept, conceptLabel: conceptLabel(schema, concept, lang), fields, groups };
}

function present(values: Record<string, Answer | undefined>): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") out[key] = value;
  }
  return out;
}

// Missing facts are about the item itself; a relation need points at a related individual's fields.
function collectNeeds(needs: readonly FactNeed[], form: RuleForm, missing: Set<string>, other: Set<string>): void {
  for (const need of needs) {
    if (need.kind === "relation" && need.property && form.groups.some(g => g.property === need.property)) {
      // The related individual exists once its group is answered; what it still needs comes from its own concept.
      for (const field of form.fields.filter(f => f.group === need.property)) missing.add(`${need.property}/${field.property}`);
      continue;
    }
    if (need.kind === "value" && need.property) {
      missing.add(need.property);
      continue;
    }
    if (need.needs) collectNeeds(need.needs, form, missing, other);
    if (need.options) for (const option of need.options) collectNeeds(option, form, missing, other);
    if (need.alternatives) collectNeeds(need.alternatives, form, missing, other);
    if (!need.needs && !need.options && !need.alternatives && need.kind !== "value") other.add(need.message);
  }
}

/** Judge the answers against every defined concept below the form's concept. */
export function checkRules(schema: Schema, form: RuleForm, answers: RuleAnswers, lang = "en"): Judgement[] {
  const individuals: Record<string, { types: string[]; values: Record<string, Answer> }> = {};
  const values = present(answers.values);
  for (const group of form.groups) {
    const related = present(answers.related[group.property] ?? {});
    if (Object.keys(related).length === 0) continue;
    const id = `${SUBJECT}_${group.property}`;
    individuals[id] = { types: group.concept ? [group.concept] : [], values: related };
    values[group.property] = id;
  }
  const standalone = schema.conceptMeta(form.concept).axioms.length > 0;
  individuals[SUBJECT] = { types: standalone ? [] : [form.concept], values };
  const concepts = judgementsOf(schema, form.concept);
  const result = evaluateFacts(schema, { individuals }, { individuals: [SUBJECT], concepts, evidence: false, lang });
  if (result.status === "invalid_facts") throw new RuleBookError(lang.startsWith("ja") ? "入力内容がオントロジーに合いません。" : "Some answers do not fit the ontology.", result.issues);
  if (result.status === "inconsistent") {
    throw new RuleBookError(result.conflicts.map(c => c.explanation).join("\n\n"));
  }
  return result.individuals[0].concepts.map(entry => {
    const missing = new Set<string>();
    const other = new Set<string>();
    if (entry.missing) collectNeeds(entry.missing, form, missing, other);
    const answered = (key: string): boolean => {
      const [group, property] = key.includes("/") ? key.split("/") : [undefined, key];
      const value = group ? answers.related[group]?.[property] : answers.values[property];
      return value !== undefined && value !== "";
    };
    return {
      concept: entry.concept,
      label: entry.label ?? entry.concept,
      status: entry.status,
      explanation: entry.explanation,
      citations: entry.citations,
      missing: [...missing].filter(key => !answered(key)),
      otherNeeds: [...other],
    };
  });
}
