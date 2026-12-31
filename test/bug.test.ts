import assert from "node:assert/strict";
import test from "node:test";
import { bugLink } from "../src/web/bug.ts";

test("the issue form gets only the supplied answers and the displayed diagnostics", () => {
  const error = new TypeError("private account at https://private.example/notes");
  error.name = "personal name";
  const observed = "Chart & labels\nA+B #2", expected = "50% → 60%";
  const { url, shown } = bugLink(observed, expected, "Stock", error);
  const link = new URL(url!);
  assert.equal(link.origin + link.pathname, "https://github.com/SayemW/stock-desk/issues/new");
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    template: "bug.yml", title: "Chart & labels", observed, expected, environment: shown,
  });
  assert.equal(shown, "Stock\nLast error: TypeError");
  assert.doesNotMatch(url!, /private|personal/);
});

test("drop the error first and never truncate either answer", () => {
  const words = "w".repeat(7290), expected = "12345";
  const { url, shown } = bugLink(words, expected, "Stock", new Error("ignored"));
  assert.ok(url);
  assert.equal(shown, "Stock");
  assert.equal(new URL(url).searchParams.get("observed"), words);
  assert.equal(new URL(url).searchParams.get("expected"), expected);
  assert.equal(bugLink(words + words, expected, "Stock", undefined).url, null);
});
