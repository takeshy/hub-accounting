import { extractOntologyJSON, ontologyDocument, validateOntology, type DecisionForm, type FormAnswers, type PropertyValue, type Schema } from "onto-ts";
import { documentPolicy, evaluateForm, ruleForm, type Judgement } from "obsidian-ontology-form";
export { ruleForm, judgementsOf, subjectConcepts } from "obsidian-ontology-form";

export interface RuleAnswers {
  values: Record<string, PropertyValue | undefined>;
  related: Record<string, Record<string, PropertyValue | undefined>>;
}

export class RuleBookError extends Error {
  constructor(message: string, readonly issues: readonly { path: string; message: string }[] = []) {
    super(issues.length > 0 ? `${message}\n${issues.map(i => `${i.path}: ${i.message}`).join("\n")}` : message);
    this.name = "RuleBookError";
  }
}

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
  const read = (input: string) => {
    const result = validateOntology(input, { draft: true, lang });
    if (!result.ok) throw new RuleBookError(lang.startsWith("ja") ? "オントロジーが無効です。" : "The ontology is invalid.", result.issues);
    return result.schema;
  };
  if (/^\s*[[{]/.test(markdown)) return read(markdown);
  if (!extractOntologyJSON(markdown)) {
    const legacy = legacyDefinition(markdown);
    if (legacy === null) throw new RuleBookError(lang.startsWith("ja")
      ? "JSON-LD または onto-schema/1 の定義が見つかりません。"
      : "No JSON-LD or onto-schema/1 definition found.");
    const base = read(legacy);
    if (!/^(?:```+|~~~+)[ \t]*decision-table/im.test(markdown)) return base;
    // Validate the whole note with a JSON-LD definition so a table is never silently dropped.
    markdown = ontologyDocument(base) + "\n" + markdown;
  }
  const schema = read(markdown);
  const policy = documentPolicy(markdown, schema);
  return policy?.schema ?? schema;
}

/** Keep the profile and journal defaults separate from the library's path-based input. */
export function formAnswers(answers: RuleAnswers): FormAnswers {
  const entries = Object.entries(answers.values);
  for (const [path, values] of Object.entries(answers.related)) {
    for (const [property, value] of Object.entries(values)) entries.push([path + "/" + property, value]);
  }
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined && value !== ""));
}

export function evaluateRules(form: DecisionForm, answers: RuleAnswers, emptyRows: readonly string[] = []) {
  return evaluateForm(form, formAnswers(answers), emptyRows);
}

export function checkRules(schema: Schema, form: DecisionForm, answers: RuleAnswers, lang = form.lang): Judgement[] {
  return evaluateRules(form.lang === lang && schema === form.schema ? form : ruleForm(schema, form.concept, lang), answers).results;
}
