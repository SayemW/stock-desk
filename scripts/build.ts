import { build } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { isCopied, isPart, PAGE, PUSH, SIGN_IN, STYLES } from "./page.ts";

mkdirSync("dist", { recursive: true });
// Those of the build before would stay for good.
for (const f of readdirSync("dist")) if (isPart(f)) rmSync(`dist/${f}`);
await Promise.all([build(PAGE), build(SIGN_IN), build(PUSH), build(STYLES)]);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);
