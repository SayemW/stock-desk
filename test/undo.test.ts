import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { say } from "../src/web/undo.ts";

interface Fake { children: Fake[]; text: string; onclick?: () => void }

/** Just enough of a page for one line. */
function page(t: TestContext) {
  const make = (text = ""): Fake & Record<string, unknown> => {
    const one: Fake & Record<string, unknown> = { children: [], text, setAttribute() {}, append: (...more: Fake[]) => void one.children.push(...more), replaceChildren: (...all: Fake[]) => void (one.children = all) };
    Object.defineProperty(one, "textContent", { set: (given: string) => { one.text = given; } });
    return one;
  };
  const line = make(), had = globalThis.document;
  globalThis.document = { querySelector: () => line, createElement: () => make() } as never;
  t.after(() => { globalThis.document = had; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return line;
}

test("it can be undone for a while; after that, or when something else is done, it's settled", (t) => {
  const line = page(t), did: string[] = [];
  const doing = (name: string) => say(name, () => did.push(`undo ${name}`), () => did.push(`settled ${name}`));
  doing("one");
  assert.deepEqual(line.children.map((c) => c.text), ["one", "Undo"]);
  line.children[1]!.onclick!();
  t.mock.timers.tick(60_000);
  assert.deepEqual([did.splice(0), line.children.length], [["undo one"], 0]);
  doing("two");
  doing("three");
  assert.deepEqual(did.splice(0), ["settled two"]);
  t.mock.timers.tick(19_000);
  assert.equal(line.children.length, 2);
  t.mock.timers.tick(2000);
  assert.deepEqual([did, line.children.length], [["settled three"], 0]);
});
