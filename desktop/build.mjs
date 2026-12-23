import process from "node:process";
// Run from the repository root. The desktop reuses the ordinary web build verbatim.
import { build } from "esbuild";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { basename, join } from "node:path";

import { BUILD, isCopied, isPart, SIGN_IN, STREAM, PUSH, STYLES } from "../scripts/page.ts";

const out = "desktop/dist/app";
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
execFileSync(process.execPath, ["scripts/build.ts"], { stdio: "inherit" });
const files = ["main.js", BUILD, ...[SIGN_IN, STREAM, PUSH, STYLES].map(item => basename(item.outfile))];
files.push(...(await readdir("src/web")).filter(isCopied));
files.push(...(await readdir("dist")).filter(name => isPart(name) && name.endsWith(".js")));
for (const name of files) await cp(join("dist", name), join(out, "dist", name));
for (const file of ["main.mjs", "package.json", "icon.png"]) await cp(join("desktop", file), join(out, file));
await build({
  entryPoints: ["desktop/start.mjs"], bundle: true, platform: "node", format: "esm",
  outfile: join(out, "src/server/start.mjs"),
  banner: { js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);' },
});
