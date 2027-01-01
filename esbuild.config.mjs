import esbuild from "esbuild";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import process from "node:process";

const prod = process.argv[2] === "production";
const licenses = await Promise.all(["obsidian-ontology-form/LICENSE", "preact/LICENSE", "big.js/LICENCE.md", "fflate/LICENSE", "onto-ts/LICENSE", "onto-ts/NOTICE"]
  .map(async path => path + "\n" + (await readFile(new URL("./node_modules/" + path, import.meta.url), "utf8")).trim()));
const common = {
  footer: { js: `/*!\n${licenses.join("\n\n")}\n*/` },
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "browser",
  external: ["react", "react-dom", "react-dom/client"],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  treeShaking: true,
  jsxFactory: "React.createElement",
  jsxFragment: "React.Fragment",
  loader: { ".ts": "ts", ".tsx": "tsx", ".png": "dataurl" },
};

if (!prod) {
  const context = await esbuild.context({ ...common, define: { __KIOKUFLOW_DESKTOP__: "false" }, sourcemap: "inline", outfile: "main.js" });
  await context.watch();
} else {
  await mkdir(".build", { recursive: true });
  await esbuild.build({ ...common, define: { __KIOKUFLOW_DESKTOP__: "false" }, outfile: "main.js" });
  await esbuild.build({ ...common, define: { __KIOKUFLOW_DESKTOP__: "true" }, outfile: ".build/main.kiokuflow-desktop.js" });
  const diff = spawnSync("git", ["diff", "--no-index", "--no-ext-diff", "--no-color", "--no-prefix", "--", "main.js", ".build/main.kiokuflow-desktop.js"], { encoding: "utf8" });
  // The host accepts a unified patch for main.js. Git also works on Windows without GNU diff.
  const patch = diff.stdout?.replace(/^[\s\S]*?(?=^@@ )/m, "--- a/main.js\n+++ b/main.js\n");
  if (diff.status !== 1 || !patch?.startsWith("--- a/main.js\n+++ b/main.js\n@@ ")) {
    throw new Error(diff.stderr || "Could not generate the KiokuFlow Desktop host patch.");
  }
  await mkdir("patches", { recursive: true });
  await writeFile("patches/kiokuflow-desktop.patch", patch);
  await rm(".build", { recursive: true, force: true });
}
