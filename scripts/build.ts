import { build } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/web/main.ts"],
  bundle: true,
  format: "esm",
  outfile: "dist/main.js",
  minify: true,
  sourcemap: true,
  logLevel: "warning",
});
for (const f of readdirSync("src/web")) if (/\.(html|css)$/.test(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);
