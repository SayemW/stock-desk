import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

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
for (const f of ["index.html", "help.html", "style.css", "print.css"]) copyFileSync(`src/web/${f}`, `dist/${f}`);
