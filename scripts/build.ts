import { build } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { isCopied, PAGE, PUSH, SIGN_IN, STYLES } from "./page.ts";

mkdirSync("dist", { recursive: true });
await Promise.all([build(PAGE), build(SIGN_IN), build(PUSH), build(STYLES)]);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);
