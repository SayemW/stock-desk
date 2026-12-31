import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { test } from "node:test";

// Ignore indentation and blank lines so a moved block is still noticed.
function blocks(file: string) {
  const lines = readFileSync(file, "utf8").split("\n").map(s => s.trim()).filter(Boolean);
  if (lines.length < 12) return [lines.join("\n")];
  return lines.slice(11).map((_, i) => lines.slice(i, i + 12).join("\n"));
}

function sources(folder: string) {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter(name => !name.split(sep).some(part => part === "dist" || part === "node_modules"))
    .filter(name => /\.(?:[cm]?[jt]s|html|css)$/.test(name))
    .map(name => join(folder, name));
}

test("desktop code does not copy blocks from the page or shared code", () => {
  const page = new Set([...sources("src/web"), ...sources("src/shared")].flatMap(blocks));
  for (const file of sources("desktop")) {
    for (const block of blocks(file)) assert.ok(!page.has(block), "Copied page code in " + file);
  }
});

test("the desktop package contains the same compiled page and no second Node", () => {
  execFileSync(process.execPath, ["desktop/build.mjs"]);
  const app = "desktop/dist/app";
  assert.deepEqual(readdirSync(app).sort(), ["dist", "icon.png", "main.mjs", "package.json", "preload.cjs", "src"]);
  const files = readdirSync(join(app, "dist"));
  for (const name of ["index.html", "main.js", "page.css", "build.json"]) assert.ok(files.includes(name));
  for (const name of files) assert.deepEqual(readFileSync(join(app, "dist", name)), readFileSync(join("dist", name)));
});
