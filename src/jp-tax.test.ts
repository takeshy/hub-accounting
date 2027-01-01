import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { ontologyDocument } from "onto-ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { JP_TAX_PREFIX, taxTopics, taxNotePaths, type TaxSubject } from "./core/rule-entry";
import { taxInstaller, type JpTaxInstallation } from "./jp-tax";
import type { RuleHost } from "./ontology";

const request = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", request.mockReset()); });
afterEach(() => vi.unstubAllGlobals());

const note = "jp-tax-okf/ontology.md";
const source = "jp-tax-okf/sources/rule.md";
const definition = ontologyDocument({
  format: "onto-schema/1",
  prefix: JP_TAX_PREFIX,
  sources: { rule: { title: "例", resource: "/sources/rule.md" } },
  properties: { yen: { type: "integer", functional: true } },
  concepts: {
    Example: { equivalentTo: [{ op: "dataSome", property: "yen", range: { gt: 0 } }], sources: ["rule"] },
  },
});
const original: Record<string, string> = {
  [note]: definition, [source]: "出典\n", "jp-tax-okf/log.md": "log",
  "jp-tax-okf/LICENSE": "CC", "jp-tax-okf/index.md": "index",
};
const revised = { ...original, [note]: definition + "\n更新", [source]: "新しい出典" };

function release(files = original, version = "1.0.0", invalidDigest = false) {
  const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
    { mtime: new Date(2026, 0, 1) });
  const digest = createHash("sha256").update(bytes).digest("hex");
  request.mockResolvedValueOnce({ status: 200, json: async () => ({
    tag_name: "ontology-v" + version, draft: false, prerelease: false, assets: [{
      name: "jp-tax-okf-ontology.zip", size: bytes.length, digest: "sha256:" + (invalidDigest ? "0".repeat(64) : digest),
    }],
  }) });
  return bytes.slice().buffer;
}

function fixture() {
  const files = new Map<string, string>();
  const list = async () => [...files.keys()].map(name => ({ id: "id-" + name, name }));
  const create = vi.fn(async (path: string, text: string | ArrayBuffer) => {
    if (files.has(path) || typeof text !== "string") throw Error("bad create");
    files.set(path, text);
    return { id: "id-" + path, name: path };
  });
  const update = vi.fn(async (id: string, text: string) => { files.set(id.slice(3), text); });
  const asset = vi.fn<() => Promise<ArrayBuffer>>();
  let record: JpTaxInstallation | undefined;
  const remember = vi.fn(async (_key: string, value: unknown) => { record = value as JpTaxInstallation; });
  const api: RuleHost = {
    drive: {
      listFiles: list, searchFiles: list, createFile: create, updateFile: update,
      readFile: async id => files.get(id.slice(3))!,
      deleteFile: async id => { files.delete(id.slice(3)); },
    },
    assets: { fetch: asset }, storage: { get: async () => record, set: remember },
  };
  const installer = taxInstaller(api);
  return { api, installer, files, create, update, remember, asset };
}

it("installs on demand, publishes the definition last and shares one in-flight download", async () => {
  const { api, installer, files, create, asset } = fixture();
  await installer.refresh();
  expect(request).not.toHaveBeenCalled();
  expect(installer.snapshot().installed).toBe(false);
  asset.mockResolvedValueOnce(release());
  const pending = installer.update();
  expect(taxInstaller(api).update()).toBe(pending);
  await pending;
  expect(request).toHaveBeenCalledWith("https://api.github.com/repos/takeshy/jp-tax-okf/releases/latest", { credentials: "omit" });
  expect(asset).toHaveBeenCalledExactlyOnceWith("jp-tax-okf-ontology.zip");
  expect(files.get(source)).toBe(original[source]);
  expect(create.mock.calls.at(-1)?.[0]).toBe(note);
  expect(installer.snapshot().record?.hashes[note]).toMatch(/^[a-f0-9]{64}$/);
  expect(installer.snapshot().record?.tag).toBe("ontology-v1.0.0");
});

it("adopts a matching manual install, updates across restarts and repairs missing files", async () => {
  const { api, installer, files, create, update, remember, asset } = fixture();
  for (const [path, text] of Object.entries(original)) files.set(path, text.replace(/\n/g, "\r\n"));
  files.set("jp-tax-okf/my-note.md", "keep");
  asset.mockResolvedValueOnce(release());
  await installer.update();
  expect(create).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  const next = taxInstaller({ ...api, drive: { ...api.drive } });
  await next.refresh();
  expect(next.snapshot().record).toEqual(installer.snapshot().record);
  release();
  await next.update();
  expect(next.snapshot().message).toContain("最新");
  expect(remember).toHaveBeenCalledTimes(1);
  asset.mockResolvedValueOnce(release(revised, "1.10.0"));
  await next.update();
  expect(files.get(source)).toBe(revised[source]);
  expect(files.get("jp-tax-okf/my-note.md")).toBe("keep");
  expect(update).toHaveBeenCalledTimes(2);
  files.delete(source);
  asset.mockResolvedValueOnce(release(revised, "1.10.0"));
  await next.update();
  expect(files.has(source)).toBe(true);
  release(original, "1.9.0");
  await next.update();
  expect(next.snapshot().message).toContain("古い");
});

it("detects an older host cache and verifies a selected ZIP against the latest digest", async () => {
  const { installer, files, asset } = fixture();
  asset.mockResolvedValueOnce(release());
  await installer.update();
  const latest = release(revised, "1.1.0");
  asset.mockResolvedValueOnce(new ArrayBuffer(1));
  await installer.update();
  expect(installer.snapshot().error).toBe(true);
  expect(files.get(source)).toBe(original[source]);
  release(revised, "1.1.0");
  await installer.update(new File([latest], "rules.zip"));
  expect(installer.snapshot().error).toBeFalsy();
  expect(files.get(source)).toBe(revised[source]);
  release(revised, "1.1.0");
  await installer.update();
  expect(installer.snapshot().message).toContain("最新");
  expect(asset).toHaveBeenCalledTimes(2);
});

it("refuses to overwrite an unrelated file or a local edit before writing", async () => {
  const { installer, files, create, update, asset } = fixture();
  files.set(note, "自分の定義");
  asset.mockResolvedValueOnce(release());
  await installer.update();
  expect(installer.snapshot().message).toContain(note);
  expect(create).not.toHaveBeenCalled();
  files.clear();
  asset.mockResolvedValueOnce(release());
  await installer.update();
  files.set(source, "手元の編集");
  asset.mockResolvedValueOnce(release(revised, "2.0.0"));
  await installer.update();
  expect(installer.snapshot().message).toContain(source);
  expect(update).not.toHaveBeenCalled();
  expect(files.get(note)).toBe(definition);
  expect(installer.snapshot().record?.tag).toBe("ontology-v1.0.0");
});

it("restores prior sources if the definition changes mid-update", async () => {
  const { installer, files, update, asset } = fixture();
  asset.mockResolvedValueOnce(release());
  await installer.update();
  update.mockImplementationOnce(async (id, text) => {
    files.set(note, "同時編集");
    files.set(id.slice(3), text);
  });
  asset.mockResolvedValueOnce(release(revised, "1.1.0"));
  await installer.update();
  expect(installer.snapshot().message).toContain(note);
  expect(files.get(source)).toBe(original[source]);
  expect(files.get(note)).toBe("同時編集");
});

it.each([true, false])("recovers from a failed install with delete support = %s", async canDelete => {
  const { installer, api, files, remember, asset } = fixture();
  if (!canDelete) delete api.drive.deleteFile;
  files.set(source, original[source]);
  remember.mockRejectedValueOnce(new Error("save failed"));
  asset.mockResolvedValueOnce(release());
  await installer.update();
  expect(installer.snapshot().message).toContain("save failed");
  if (canDelete) expect([...files.keys()]).toEqual([source]);
  else expect(installer.snapshot().message).toContain("復元");
  asset.mockResolvedValueOnce(release());
  await installer.update();
  expect(installer.snapshot().record?.tag).toBe("ontology-v1.0.0");
});

it("leaves the workspace untouched on HTTP or checksum failure", async () => {
  const { installer, files, asset } = fixture();
  request.mockResolvedValueOnce({ status: 403 });
  await installer.update();
  expect(installer.snapshot().message).toContain("403");
  asset.mockResolvedValueOnce(release(original, "1.0.0", true));
  await installer.update();
  expect(installer.snapshot().message).toContain("一致しません");
  expect(files.size).toBe(0);
});

it.each([
  ["out-of-folder", { ...original, "other/x.md": "x" }],
  ["unrelated file", { ...original, "jp-tax-okf/data.js": "x" }],
  ["invalid ontology", { ...original, [note]: "broken" }],
  ["unrelated ontology", { ...original, [note]: definition.split(JP_TAX_PREFIX).join("https://example.org/other#") }],
  ["missing source", Object.fromEntries(Object.entries(original).filter(([name]) => name !== source))],
] as const)("rejects %s before creating files", async (_name, files) => {
  const { installer, files: workspace, asset } = fixture();
  asset.mockResolvedValueOnce(release(files));
  await installer.update();
  expect(installer.snapshot().error).toBe(true);
  expect(workspace.size).toBe(0);
});


it("installs four decision notes with their shared source index and rejects missing topics", async () => {
  const note = taxNotePaths.Asset;
  const source = "Knowledge/jp-tax-okf/sources/rule.md";
  function rule(subject: TaxSubject) {
    return ontologyDocument({
      format: "onto-schema/1",
      prefix: JP_TAX_PREFIX,
      sources: { rule: { title: "例", resource: source } },
      properties: { yen: { type: "integer", functional: true } },
      concepts: {
        [subject]: { properties: ["yen"] },
        Example: { subClassOf: [subject], equivalentTo: [subject, { op: "dataSome", property: "yen", range: { gt: 0 } }], sources: ["rule"] },
      },
    });
  }
  const definition = rule("Asset");
  const original: Record<string, string> = {
    ...Object.fromEntries(taxTopics.map(subject => [taxNotePaths[subject], rule(subject)])),
    "Knowledge/jp-tax-okf/concepts/index.md": "concepts",
    "Knowledge/jp-tax-okf/computations/index.md": "computations",
    "Knowledge/jp-tax-okf/references/data/taiyo-nensu.json": "[]",
    "Knowledge/jp-tax-okf/references/data/teigaku-shokyakuritsu.json": "[]",
    "Knowledge/jp-tax-okf/sources/index.md": "[出典](rule.md)\n[補足](guide.md)",
    "Knowledge/jp-tax-okf/sources/guide.md": "判定外の参考資料",
    [source]: "出典\n", "Knowledge/jp-tax-okf/log.md": "log",
    "Knowledge/jp-tax-okf/LICENSE": "CC", "Knowledge/jp-tax-okf/index.md": "index",
  };

  const { installer, files, asset } = fixture();
  asset.mockResolvedValue(release(original));
  await installer.update();
  expect(installer.snapshot().error).toBeFalsy();
  for (const topic of taxTopics) expect(files.has(taxNotePaths[topic])).toBe(true);
  delete original[note];
  asset.mockResolvedValue(release(original, "1.0.1"));
  await installer.update();
  expect(installer.snapshot().error).toBe(true);
  expect(files.get(note)).toBe(definition);
});
