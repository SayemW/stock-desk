import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { BUILD, isCopied, isPart, marked, PAGE, PUSH, SIGN_IN, STREAM, STYLES } from "./page.ts";

/** What the page needs to open, by address. */
function pageFiles() {
  const names = readdirSync("dist").filter((f) => (isPart(f) && !f.endsWith(".map")) || ["index.html", "main.js", "page.css", "style.css", "logo.svg", "favicon.svg", "app.webmanifest"].includes(f));
  return Object.fromEntries(names.map((f) => [f === "index.html" ? "/" : `/${f}`, createHash("sha256").update(readFileSync(`dist/${f}`)).digest("base64")]));
}

mkdirSync("dist", { recursive: true });
// Those of the build before would stay for good.
for (const f of readdirSync("dist")) if (isPart(f)) rmSync(`dist/${f}`);
await Promise.all([build(PAGE), build(SIGN_IN), build(STREAM), build(STYLES)]);
for (const f of readdirSync("src/web")) if (isCopied(f)) copyFileSync(`src/web/${f}`, `dist/${f}`);

// The page knows by this mark which build it is, and by the file which one is there now (src/web/build.ts).
const all = createHash("sha256");
for (const f of ["index.html", "main.js", "page.css", ...readdirSync("dist").filter((f) => isPart(f) && f.endsWith(".js")).sort()]) all.update(readFileSync(`dist/${f}`));
const mark = all.digest("hex").slice(0, 16);

// Record the revision after hashing so documentation-only changes never trigger a reload.
// Source archives may have no Git checkout. Keep the content mark as a fallback.
const revision = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).stdout?.trim();
let html = readFileSync("dist/index.html", "utf8");
if (revision && /^[a-f0-9]{12,40}$/.test(revision)) {
  html = html.replace("</head>", `  <meta name="revision" content="${revision}">\n</head>`);
}
writeFileSync("dist/index.html", marked(html, mark));
writeFileSync(`dist/${BUILD}`, JSON.stringify({ build: mark }));

// Last, as it has the checksums of the others in it, that of the marked page too.
await build({ ...PUSH, define: { PAGE_FILES: JSON.stringify(pageFiles()) } });
