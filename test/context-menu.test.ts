import assert from "node:assert/strict";
import { test } from "node:test";
import { menuPlace } from "../src/web/menu.ts";

test("a menu at the pointer stays within the window", () => {
  const at = (x: number, y: number) => menuPlace({ left: x, right: x, top: y, bottom: y }, { width: 200, height: 120 }, { width: 1000, height: 700 });
  assert.deepEqual(at(300, 200), { left: 300, top: 200 });
  assert.deepEqual(at(950, 200), { left: 750, top: 200 }, "to the left of the pointer at the right edge");
  assert.deepEqual(at(300, 650), { left: 300, top: 530 }, "over it at the bottom");
});
