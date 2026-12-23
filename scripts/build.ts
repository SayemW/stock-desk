import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { BUILD, isCopied, isPart, marked, PAGE, PUSH, SIGN_IN, STYLES } from "./page.ts";

mkdirSync("dist", { recursive: true });
// Those of the build before would stay for good.
for (const f of readdirSync("dist")) if (isPart(f)) rmSync(`dist/${f}`);
await Promise.all([build(PAGE), build(SIGN_IN), build(PUSH), build(STYLES)]);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);

// The page knows by this mark which build it is, and by the file which one is there now (src/web/build.ts).
const all = createHash("sha256");
for (const f of ["index.html", "main.js", "page.css", ...readdirSync("dist").filter((f) => isPart(f) && f.endsWith(".js")).sort()]) all.update(readFileSync(`dist/${f}`));
const mark = all.digest("hex").slice(0, 16);
writeFileSync("dist/index.html", marked(readFileSync("dist/index.html", "utf8"), mark));
writeFileSync(`dist/${BUILD}`, JSON.stringify({ build: mark }));
