declare const __KIOKUFLOW_DESKTOP__: boolean;

interface DesktopWorkspaceFiles {
  delete?(path: string): Promise<void>;
  writeChunks?(path: string, previous: string, chunks: AsyncIterable<Uint8Array>): Promise<void>;
  rename?(oldPath: string, newPath: string): Promise<void>;
  inventory(): Promise<Array<{ path: string; binary: boolean }>>;
  read(path: string): Promise<string>;
  create(path: string, content: string | ArrayBuffer): Promise<void>;
  update(path: string, content: string | ArrayBuffer): Promise<void>;
}

interface DesktopPluginAPI {
  workspaceFiles?: DesktopWorkspaceFiles;
  selectFile?(path: string): void;
  [key: string]: unknown;
}

function mimeType(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase();
  return ({ beancount: "text/plain", bean: "text/plain", ledger: "text/plain", csv: "text/csv" } as Record<string, string>)[extension ?? ""] ?? "text/plain";
}

/** Apply only the compatibility surface selected by the host-specific build. */
export function adaptPluginAPI<T>(input: T): T {
  if (!__KIOKUFLOW_DESKTOP__) return input;
  const api = input as T & DesktopPluginAPI;
  const files = api.workspaceFiles;
  if (!files) throw new Error("Accounting requires KiokuFlow Desktop 0.8.1 or newer.");
  const selectFile = api.selectFile?.bind(api);
  return Object.assign(api, {
    drive: {
      async readFile(path: string) { return files.read(path); },
      async listFiles(folder?: string) {
        const prefix = folder?.replace(/^\/+|\/+$/g, "");
        return (await files.inventory())
          .filter((file) => !prefix || file.path.startsWith(`${prefix}/`))
          .map((file) => ({ id: file.path, name: file.path, mimeType: mimeType(file.path) }));
      },
      async createFile(name: string, content: string | ArrayBuffer) {
        await files.create(name, content);
        return { id: name, name };
      },
      // An empty previous checksum requires a new file. This avoids repeatedly
      // hashing the entire Desktop workspace during a multi-file installation.
      createTextIfAbsent: files.writeChunks && (async (name: string, text: string) => {
        async function* chunks() {
          const data = new TextEncoder().encode(text);
          for (let start = 0; start < data.length; start += 65536) yield data.subarray(start, start + 65536);
        }
        await files.writeChunks!(name, "", chunks());
        return { id: name, name };
      }),
      async updateFile(path: string, content: string | ArrayBuffer) { await files.update(path, content); },
      deleteFile: files.delete?.bind(files),
      moveFile: files.rename && (async (id: string, from: string, to: string) => {
        const inventory = await files.inventory();
        if (id !== from || !inventory.some(f => f.path === from) || inventory.some(f => f.path === to)) {
          throw new Error("The workspace file changed.");
        }
        await files.rename!(from, to);
        return { id: to };
      }),
      async rebuildTree() { /* local Workspace tree updates immediately */ },
    },
    selectFile(path: string) { selectFile?.(path); },
  });
}

export const accountingMainViewLocation: "sidebar" | "main" = __KIOKUFLOW_DESKTOP__ ? "sidebar" : "main";
