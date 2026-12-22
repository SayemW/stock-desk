// Puts everything a server needs to run the app into one folder: the server as a single file, the
// page as built, and what copies the personal tables. It needs Node there, and nothing is installed or
// built. Run `npm run build` first.
import { build } from "esbuild";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2] || (existsSync(out) && readdirSync(out).length)) throw new Error("Say which folder to fill: a new or an empty one");
if (!existsSync("dist/index.html")) throw new Error("The page isn't built: npm run build");

await build({
  // As deep as in the repository, as the server looks for the page two folders up.
  entryPoints: ["src/server/main.ts", "scripts/own.ts"],
  outbase: ".",
  outdir: out,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: "linked",
  sourcesContent: false,
  legalComments: "eof",
  logLevel: "warning",
});
cpSync("dist", join(out, "dist"), { recursive: true });
cpSync("deploy", join(out, "deploy"), { recursive: true });
cpSync("LICENSE", join(out, "LICENSE"));
const { name, version, type, license, engines } = JSON.parse(readFileSync("package.json", "utf8"));
writeFileSync(join(out, "package.json"), `${JSON.stringify({ name, version, type, license, engines }, null, 2)}\n`);
// Which commit it is, for whoever asks what runs on the server.
writeFileSync(join(out, "VERSION"), `${process.env.GITHUB_SHA ?? "local"}\n`);
