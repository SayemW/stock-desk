import assert from "node:assert/strict";
import { test } from "node:test";
import { heights, shareOf, STRIP, topRoom } from "../src/web/chart-heights.ts";

const usual = { strip: true, share: 0.2, others: [] };
const there = (total: number, asked = usual) => {
  const { prices, volume, strip } = heights(total, asked);
  return { prices: Math.round(prices), volume: volume > 1, strip: strip > 1 };
};

test("on a low chart the figures go first, then the volume, and the prices keep the room", () => {
  assert.deepEqual(there(562), { prices: 400, volume: true, strip: true });
  assert.deepEqual(there(280), { prices: 224, volume: true, strip: false });
  assert.deepEqual(there(200), { prices: 200, volume: false, strip: false });
  assert.deepEqual(there(90), { prices: 90, volume: false, strip: false });
});

test("lowering the chart never makes the prices lower than what goes", () => {
  for (let total = 700; total > 20; total -= 5) {
    const { prices, volume, strip } = there(total);
    assert.ok(prices >= Math.min(190, total - 1), `${prices} of ${total}`);
    assert.ok(volume || !strip, "the volume never goes before the figures");
  }
});

test("everything together is as high as the chart, with indicators too", () => {
  const all = heights(900, { strip: true, share: 0.3, others: [0.2, 0.4] });
  assert.equal(Math.round(all.prices + all.volume + all.strip + all.others[0]! + all.others[1]!), 900);
  assert.equal(all.strip, STRIP);
  assert.ok(Math.abs(all.volume / (all.prices + all.volume) - 0.3) < 1e-9);
});

test("a kept part of the volume is used, and the usual one where it isn't right", () => {
  assert.equal(shareOf("0.35"), 0.35);
  for (const wrong of [null, "", "x", "0", "2"]) assert.equal(shareOf(wrong), 0.2);
});

test("the bars stay clear of the tools over them, however low the chart", () => {
  for (const height of [130, 190, 300, 414, 700]) {
    assert.ok(topRoom(height, 32).bars * height >= 45.9, String(height));
    assert.ok(topRoom(height, 32).index * height >= 31.9, String(height));
  }
});
