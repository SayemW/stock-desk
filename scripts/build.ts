import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { isCopied, isPart, PAGE, PUSH, SIGN_IN, STYLES } from "./page.ts";

/** What the page needs to open, by address. */
function pageFiles() {
  const names = readdirSync("dist").filter((f) => (isPart(f) && !f.endsWith(".map")) || ["index.html", "main.js", "page.css", "style.css", "logo.svg", "favicon.svg", "app.webmanifest"].includes(f));
  return Object.fromEntries(names.map((f) => [f === "index.html" ? "/" : `/${f}`, createHash("sha256").update(readFileSync(`dist/${f}`)).digest("base64")]));
}

mkdirSync("dist", { recursive: true });
// Those of the build before would stay for good.
for (const f of readdirSync("dist")) if (isPart(f)) rmSync(`dist/${f}`);
await Promise.all([build(PAGE), build(SIGN_IN), build(STYLES)]);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);
// Last, as it has the checksums of the others in it.
await build({ ...PUSH, define: { PAGE_FILES: JSON.stringify(pageFiles()) } });
