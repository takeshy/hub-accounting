import { localDate } from "./format";
import { unzipSync } from "fflate";
import type { RuleHost, WorkspaceFile } from "./ontology";
import { validateOntology } from "onto-ts";
import { JP_TAX_PREFIX, taxFolder, taxNotePaths, taxTopics } from "./core/rule-entry";
import { subjectConcepts } from "./core/rule-check";

const repo = "takeshy/jp-tax-okf";
const assetName = "jp-tax-okf-ontology.zip";
const folder = "jp-tax-okf";
export const ontology = folder + "/ontology.md";
const definitions = new Set(Object.values(taxNotePaths));
const required = [
  "index.md", "log.md", "LICENSE", "concepts/index.md", "computations/index.md", "sources/index.md",
  "references/data/taiyo-nensu.json", "references/data/teigaku-shokyakuritsu.json",
].map(name => taxFolder + "/" + name);

function allowedFile(path: string) {
  if (definitions.has(path) || required.includes(path)) return true;
  if (!path.startsWith(taxFolder + "/")) return false;
  const relative = path.slice(taxFolder.length + 1);
  return /^(?:sources|concepts(?:\/(?:aoiro|genka-shokyaku))?|computations)\/[a-z0-9-]+\.md$/.test(relative)
    && !/\/(?:con|prn|aux|nul|com\d|lpt\d)\.md$/.test(relative);
}
const maxZip = 4 * 1024 * 1024;
const maxText = 12 * 1024 * 1024;
const releaseTag = /^ontology-v\d{1,8}\.\d{1,8}\.\d{1,8}$/;

// Only remember checksums of distributed files. No note content is stored in preferences.
export interface JpTaxInstallation {
  tag: string;
  digest: string;
  checkedAt?: string;
  hashes: Record<string, string>;
}

async function sha256(data: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

function checkTopics(texts: Map<string, string>) {
  if (!required.every(name => texts.has(name))) {
    throw new Error("jp-tax-okf の配布ファイルが不足しています。");
  }
  const index = taxFolder + "/sources/index.md";
  const referenced = new Set<string>([index]);
  for (const [, name] of texts.get(index)!.matchAll(/\]\(([a-z0-9-]+\.md)\)/g)) {
    const path = taxFolder + "/sources/" + name;
    if (!texts.has(path)) throw new Error(`出典の目次にある「${path}」がありません。`);
    referenced.add(path);
  }
  for (const subject of taxTopics) {
    const path = taxNotePaths[subject];
    const result = validateOntology(texts.get(path) ?? "", { lang: "ja" });
    const subjects = result.ok ? subjectConcepts(result.schema) : [];
    if (!result.ok || result.schema.prefix !== JP_TAX_PREFIX || !result.schema.sources.size
        || subjects.length !== 1 || subjects[0] !== subject) {
      throw new Error(`配布 ZIP の「${path}」が見つからないか、定義が不正です。`);
    }
    for (const { resource } of result.schema.sources.values()) {
      if (!resource || resource === index || !referenced.has(resource)) {
        throw new Error(`「${path}」に必要な出典がありません。`);
      }
    }
  }
  for (const path of texts.keys()) {
    if (path.startsWith(taxFolder + "/sources/") && !referenced.has(path))
      throw new Error("配布 ZIP に未参照の出典があります。");
  }
  return texts;
}

function unpack(bytes: ArrayBuffer) {
  const seen = new Set<string>();
  let total = 0;
  const files = unzipSync(new Uint8Array(bytes), {
    filter({ name, originalSize }) {
      total += originalSize;
      if ((!allowedFile(name) && !/^jp-tax-okf\/(?:(?:index|log|ontology)\.md|LICENSE|sources\/[a-z0-9-]+\.md)$/.test(name))
          || seen.has(name) || seen.size >= 256 || !originalSize || total > maxText) {
        throw new Error("配布 ZIP に想定外のファイルがあります。");
      }
      seen.add(name);
      return true;
    },
  });
  const decode = new TextDecoder("utf-8", { fatal: true });
  const texts = new Map(Object.entries(files).map(([path, data]) => [path, decode.decode(data)]));
  const bundled = [...texts.keys()].filter(name => name.startsWith(taxFolder + "/"));
  if (bundled.length === texts.size) return checkTopics(texts);
  if (bundled.length) throw new Error("配布 ZIP に想定外のファイルがあります。");
  const result = validateOntology(texts.get(ontology) ?? "", { lang: "ja" });
  if (!result.ok || result.schema.prefix !== JP_TAX_PREFIX || !subjectConcepts(result.schema).length
      || !result.schema.sources.size || !["index.md", "log.md", "LICENSE"].every(name => texts.has(folder + "/" + name))) {
    throw new Error("jp-tax-okf の定義または配布ファイルが不正です。");
  }
  for (const { resource } of result.schema.sources.values()) {
    if (!resource?.startsWith("/sources/") || !texts.has(folder + resource)) {
      throw new Error("配布 ZIP に必要な出典がありません。");
    }
  }
  return texts;
}

export const archiveUrl = `https://github.com/${repo}/releases/latest/download/${assetName}`;

async function latestRelease(installed?: string) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { credentials: "omit" }).catch(() => {
    throw new Error("GitHub に接続できません。通信環境を確認してください。");
  });
  if (response.status !== 200) throw new Error(`GitHub から取得できません（HTTP ${response.status}）。`);
  const release = await response.json() as {
    tag_name: string; draft: boolean; prerelease: boolean;
    assets: { name: string; size: number; digest: string }[];
  };
  const tag = release.tag_name;
  const asset = release.assets?.find(a => a.name === assetName);
  if (release.draft || release.prerelease || typeof tag !== "string" || !releaseTag.test(tag) || !asset ||
      !(asset.size > 0 && asset.size <= maxZip) || !/^sha256:[0-9a-f]{64}$/.test(asset.digest)) {
    throw new Error("GitHub の最新リリースに対応する配布 ZIP が見つかりません。");
  }
  if (installed && tag.localeCompare(installed, "en", { numeric: true }) < 0) {
    throw new Error("取得した版が導入済みの版より古いため、更新を中止しました。");
  }
  return { tag, asset };
}

class ArchiveError extends Error {}

// Hosts cache manifest assets. A user-selected ZIP must pass the same release checks.
async function download(api: RuleHost, asset: { size: number; digest: string }, archive?: File) {
  if (archive && archive.size !== asset.size) throw new ArchiveError("配布 ZIP のサイズが一致しません。");
  const data = archive ? await archive.arrayBuffer() : await api.assets?.fetch(assetName).catch(() => {
    throw new ArchiveError("配布 ZIP を取得できません。下のリンクから最新版をダウンロードして選択してください。");
  });
  if (!data || data.byteLength !== asset.size || "sha256:" + await sha256(data) !== asset.digest) {
    throw new ArchiveError("配布 ZIP が最新版と一致しません。下のリンクから最新版をダウンロードして選択してください。");
  }
  return unpack(data);
}

function conflict(path: string) {
  return new Error(`「${path}」の内容が配布版と異なります。上書きせずに中止しました。編集したファイルを別の場所に移してから再試行してください。`);
}

interface Change {
  path: string;
  text: string;
  existing?: { file: WorkspaceFile; before: string };
}

async function inventory({ drive }: RuleHost) {
  return drive.searchFiles ? drive.searchFiles(folder + "/") : drive.listFiles();
}

function destination(files: WorkspaceFile[], path: string) {
  const matches = files.filter(f => f.name.toLowerCase() === path.toLowerCase());
  if (matches.length > 1 || (matches.length && matches[0].name !== path)) throw conflict(path);
  return matches[0];
}

/** Validate every destination before writing. Publish the definition after its sources. */
async function install(api: RuleHost, archive?: File) {
  const { drive, storage } = api;
  const previous = await storage.get("jpTax") as JpTaxInstallation | undefined;
  const { tag, asset } = await latestRelease(previous?.tag);
  const files = await inventory(api);
  const hashes: Record<string, string> = {};
  const changes: Change[] = [];
  const digest = (text: string) => sha256(new TextEncoder().encode(text.replace(/\r\n/g, "\n")).buffer);
  // After a manual ZIP update the host may still be serving an older archive.
  // Check a complete installation directly when the published digest is unchanged.
  if (!archive && previous?.tag === tag && previous.digest === asset.digest && (previous.hashes?.[ontology] || previous.hashes?.[taxNotePaths.Asset])) {
    const installed = Object.keys(previous.hashes).map(path => destination(files, path));
    if (installed.every(file => !!file)) {
      for (const file of installed) {
        if (await digest(await drive.readFile(file.id)) !== previous.hashes[file.name]) throw conflict(file.name);
      }
      const record = { ...previous, checkedAt: localDate() };
      if (record.checkedAt !== previous.checkedAt) await storage.set("jpTax", record);
      return { record, changed: false };
    }
  }
  const texts = await download(api, asset, archive);
  for (const [path, text] of texts) {
    hashes[path] = await digest(text);
    const file = destination(files, path);
    if (!file) {
      changes.push({ path, text });
      continue;
    }
    const before = await drive.readFile(file.id);
    if (before.length > maxText) throw conflict(path);
    const actual = await digest(before);
    if (actual === hashes[path]) continue;
    if (actual !== previous?.hashes?.[path]) throw conflict(path);
    changes.push({ path, text, existing: { file, before } });
  }
  const record = { tag, digest: asset.digest, hashes, checkedAt: localDate() };
  const changed = !!changes.length || previous?.tag !== tag || previous.digest !== record.digest;
  const undo: (() => Promise<void>)[] = [];
  const verify = async (file: WorkspaceFile, text: string) => {
    if ((drive.searchFiles && destination(await inventory(api), file.name)?.id !== file.id) ||
        await drive.readFile(file.id) !== text) {
      throw conflict(file.name);
    }
  };
  try {
    changes.sort((a, b) => Number(a.path === ontology || definitions.has(a.path)) - Number(b.path === ontology || definitions.has(b.path)));
    for (const { path, text, existing } of changes) {
      if (existing) {
        const { file, before } = existing;
        await verify(file, before);
        await drive.updateFile(file.id, text);
        undo.push(async () => {
          await verify(file, text);
          await drive.updateFile(file.id, before);
        });
      } else {
        if (!drive.createTextIfAbsent && destination(await inventory(api), path)) throw conflict(path);
        const file = drive.createTextIfAbsent ? await drive.createTextIfAbsent(path, text) : await drive.createFile(path, text);
        undo.push(async () => {
          if (!drive.deleteFile) throw new Error("このホストでは削除できません。");
          await verify(file, text);
          await drive.deleteFile(file.id);
        });
      }
    }
    if (changed || previous?.checkedAt !== record.checkedAt) await storage.set("jpTax", record);
  } catch (error) {
    let failed = false;
    for (const restore of undo.reverse()) {
      try { await restore(); } catch { failed = true; }
    }
    if (failed) throw new Error("更新を中止しました。復元できなかったファイルがあるため、jp-tax-okf フォルダを確認してください。 " + String(error));
    throw error;
  }
  if (changes.length) void drive.rebuildTree?.().catch(() => {});
  return { record, changed };
}

interface InstallState {
  installed?: boolean;
  record?: JpTaxInstallation;
  pending?: boolean;
  message?: string;
  error?: boolean;
  chooseArchive?: boolean;
}

/** Settings and the sidebar share one install, even if one panel closes. */
export class JpTaxInstaller {
  constructor(private api: RuleHost) {}
  private listeners = new Set<() => void>();
  private state: InstallState = {};
  private pending?: Promise<void>;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => { this.listeners.delete(callback); };
  };
  snapshot = () => this.state;
  private publish(state: InstallState) {
    this.state = state;
    this.listeners.forEach(listener => listener());
  }

  async refresh() {
    const state = this.state;
    if (state.pending) return;
    try {
      const files = await inventory(this.api);
      const file = destination(files, taxNotePaths.Asset) ?? destination(files, ontology);
      const record = file ? await this.api.storage.get("jpTax") as JpTaxInstallation : undefined;
      if (this.state === state) this.publish({ ...state, installed: !!file, record });
    } catch (error) {
      if (this.state === state) this.publish({ error: true, message: String(error) });
    }
  }

  update(archive?: File) {
    if (this.pending) return this.pending;
    this.pending = install(this.api, archive).then(({ record, changed }) => {
      const version = record.tag.replace(/^ontology-/, "");
      this.publish({ installed: true, record, message: changed ? `${version} を取り込みました。` : `${version} は最新です。` });
    }, (error: unknown) => {
      this.publish({ ...this.state, pending: false, error: true, chooseArchive: error instanceof ArchiveError,
        message: error instanceof Error ? error.message : String(error) });
    }).finally(() => { this.pending = undefined; });
    this.publish({ ...this.state, pending: true, error: false, message: undefined });
    return this.pending;
  }
}

const installers = new WeakMap<RuleHost["drive"], JpTaxInstaller>();
export function taxInstaller(api: RuleHost) {
  let installer = installers.get(api.drive);
  if (!installer) {
    installer = new JpTaxInstaller(api);
    installers.set(api.drive, installer);
  }
  return installer;
}
