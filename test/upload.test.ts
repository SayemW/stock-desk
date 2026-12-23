// What the upload to the host says in the public log, in which order it goes, and what its workflow may do.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { steps, told } from "../scripts/upload.ts";

const workflow = (file: string) => readFileSync(`.github/workflows/${file}`, "utf8");

test("the log says how much was sent, and nothing of the account, the people or the prices", () => {
  assert.equal(told("\u001b[32mTotal Upload: 236.05 KiB / gzip: 61.96 KiB\u001b[39m"), "Total Upload: 236.05 KiB / gzip: 61.96 KiB");
  assert.equal(told("A request to the host's API (/accounts/0123abcd/d1/database/x) failed. me@example.com [code: 7403]"), "[code: 7403]");
  assert.equal(told("somebody.workers.dev: Uploaded 3 of 9 assets for me@example.com"), "Uploaded 3 of 9 assets");
  for (const line of [
    "  https://stock-desk.somebody.workers.dev", "INSERT INTO past_days VALUES ('2026-12-01', 0, 1, 'abc');", "+ /n/2026-12-22-2230/stock/AAPL",
    "Error: near 'x': syntax error at INSERT INTO people", "", "https://dash.cloudflare.com/0123abcd/workers/subdomain",
  ]) assert.equal(told(line), null, line);
});

test("the tables come before the code, and past days only where there are any", () => {
  assert.deepEqual(steps("/night", true).map(({ args }) => args.slice(0, 3).join(" ")), ["d1 migrations apply", "d1 migrations apply", "d1 execute PAST", "deploy --autoconfig=false"]);
  assert.equal(steps("/night", false).length, 3);
  assert.ok(steps("/night", true).filter(({ args }) => args[0] === "d1").every(({ args }) => args.includes("--remote")));
});

test("only one workflow gets the host's key: by hand, on main, behind the environment, in one step", () => {
  const having = readdirSync(".github/workflows").filter((file) => /CLOUDFLARE|environment: host/.test(workflow(file)));
  assert.deepEqual(having, ["upload.yml"]);
  const text = workflow("upload.yml"), [head, ...rest] = text.split("\n      - ");
  assert.match(head!, /\non:\n {2}workflow_dispatch:\n(?: {4,}.*\n)*permissions:\n {2}contents: read\n/);
  assert.match(head!, /\n {4}if: github\.ref == 'refs\/heads\/main'\n[^]*\n {4}environment: host\n/);
  assert.deepEqual(rest.filter((step) => step.includes("secrets.")).map((step) => step.split("\n")[0]), ["name: Send"]);
  assert.equal(rest.at(-1)!.split("\n")[0], "name: Send");
  assert.doesNotMatch(text, /artifact@|actions\/cache|cache:|SEC_CONTACT/);
  assert.ok([...text.matchAll(/uses: (\S+)/g)].every(([, used]) => /@[\da-f]{40}$/.test(used!)), "a version's name can be given to other code");
  assert.ok(rest.filter((step) => /npm (ci|i)/.test(step)).every((step) => step.includes("--ignore-scripts")));
});
