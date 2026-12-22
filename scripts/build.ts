import { build } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { isCopied, PAGE } from "./page.ts";

mkdirSync("dist", { recursive: true });
await build(PAGE);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);
