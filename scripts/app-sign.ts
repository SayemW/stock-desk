// Signs the short texts that were shown, and does nothing else:
//   APP_KEY=... APP_SPARE=... node scripts/app-sign.ts TEXTS SIGNED SHOWN VERSION
// APP_SPARE is there only for the one version that brings new keys, and signs that one alone.
// The step that runs this has the key and no right to anything at GitHub. It opens no package and asks nobody.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readKey, readTexts, signedOf, signTexts, sourceNow, systems } from "./app-release.ts";

const [texts, folder, shown, version] = process.argv.slice(2), source = sourceNow();
const secret = (source?.rescuedBy ? process.env.APP_SPARE : process.env.APP_KEY) ?? "";
if (!secret) throw new Error("There is no key here");
const signed = signTexts(readTexts(texts), shown, version, readKey(secret, source));
mkdirSync(folder, { recursive: true });
signed.forEach((one, i) => writeFileSync(join(folder, signedOf(systems[i])), JSON.stringify(one)));
console.log(`Signed: ${systems.join(", ")}`);
