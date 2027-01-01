import process from "node:process";
// Run from the repository root. The desktop reuses the ordinary web build verbatim.
import { build } from "esbuild";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { basename, join } from "node:path";

import { orderOf } from "./description.ts";
import { readTo } from "./report.ts";
import { BUILD, isCopied, isPart, SIGN_IN, STREAM, PUSH, STYLES } from "../scripts/page.ts";

const out = "desktop/dist/app";
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
execFileSync(process.execPath, ["scripts/build.ts"], { stdio: "inherit" });
const files = ["main.js", BUILD, ...[SIGN_IN, STREAM, PUSH, STYLES].map(item => basename(item.outfile))];
files.push(...(await readdir("src/web")).filter(isCopied));
files.push(...(await readdir("dist")).filter(name => isPart(name) && name.endsWith(".js")));
for (const name of files) await cp(join("dist", name), join(out, "dist", name));
for (const file of ["icon.png", "preload.cjs"]) await cp(join("desktop", file), join(out, file));
// Where updates come from and the keys that sign them. With null in it, it never looks for any. Others, and a version of another name, are for trials.
const reportTo = readTo(await readFile("desktop/report-to.json", "utf8"));
const { DESKTOP_UPDATES = await readFile("desktop/source.json", "utf8"), DESKTOP_VERSION } = process.env;
const source = JSON.parse(DESKTOP_UPDATES), about = JSON.parse(await readFile("desktop/package.json", "utf8")), version = DESKTOP_VERSION ?? about.version;
await writeFile(join(out, "package.json"), JSON.stringify({ ...about, version }, null, 2));
await build({
  entryPoints: ["desktop/main.mjs"], bundle: true, platform: "node", format: "esm", external: ["electron"], outfile: join(out, "main.mjs"),
  define: { REPORT_TO: JSON.stringify(reportTo), UPDATES: JSON.stringify(source), SEQUENCE: String(orderOf(version, source?.generation ?? 1)) },
});
await build({
  entryPoints: ["desktop/start.mjs"], bundle: true, platform: "node", format: "esm",
  outfile: join(out, "src/server/start.mjs"),
  banner: { js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);' },
});
