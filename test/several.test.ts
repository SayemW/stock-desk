import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { MOST_STOCKS } from "../src/functions/limits.ts";
import { joinFiles, MOST_AT_ONCE, readFiles, readSeveral } from "../src/shared/several.ts";

const zip = (text: string) => new Uint8Array(gzipSync(text));

test("several files come back each by itself, and one that isn't there leaves the others", async () => {
  const joined = joinFiles([{ symbol: "AAA", file: zip('{"a":1}') }, { symbol: "GONE", file: null }, { symbol: "BRK.B", file: zip('{"name":"Zürich\\n"}') }]);
  assert.deepEqual([...await readFiles(joined)], [["AAA", '{"a":1}'], ["GONE", null], ["BRK.B", '{"name":"Zürich\\n"}']]);
  await assert.rejects(readFiles(joined.slice(0, -1)), /didn't arrive/);
});

test("a list is up to 25 stocks, each once, and nothing else", () => {
  assert.deepEqual(readSeveral("AAPL,BRK.B,AAPL"), ["AAPL", "BRK.B"]);
  assert.equal(MOST_AT_ONCE, MOST_STOCKS, "the host counts as many in one request");
  const many = Array.from({ length: MOST_AT_ONCE + 1 }, (_, i) => `S${i}`);
  assert.equal(readSeveral(many.slice(1).join())!.length, MOST_AT_ONCE);
  for (const list of [many.join(), "", "AAPL,", "../first", "^GSPC", "aapl", "AAPL/MSFT"]) assert.equal(readSeveral(list), null, list);
});
