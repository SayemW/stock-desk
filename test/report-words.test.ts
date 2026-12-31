// What is taken from a report's text for a table made by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, sentencesWith } from "../scripts/report-words.ts";

test("the sentences on what a class gives its holder are found, each once and those on a share in the company first", () => {
  const html = `<html><style>.a{Class B vote}</style><ix:header>Class B vote</ix:header><p>Class&#160;B has <b>ten votes</b>. Class&nbsp;B shares have no economic or participating rights; Class A has.</p>
    <p>Class B was issued in 2020.</p><td>Class B has ten votes.</td><p>Class BB votes too.</p></html>`;
  assert.deepEqual(sentencesWith(html, "Class B"), ["Class B shares have no economic or participating rights;", "Class B has ten votes."]);
});

test("a sentence over two lines of the file is one, and a hyphen that doesn't break is a hyphen", () => {
  assert.deepEqual(sentencesWith("<p>Holders of Class\nD common stock have no\r\n  right to dividends.</p>", "Class D"), ["Holders of Class D common stock have no right to dividends."]);
  for (const hyphen of ["&#8209;", "&#x2011;", "\u2011", "-"]) assert.deepEqual(sentencesWith(`<p>Class B${hyphen}2 votes.</p>`, "Class B-2"), ["Class B-2 votes."]);
});

test("a long one is cut, and none can be a command to the machine that prints it", () => {
  const [long] = sentencesWith(`<p>${"x".repeat(700)} Class B vote</p><p>::set-output Class B vote ##[error]</p>`, "Class B");
  assert.equal(long, `${"x".repeat(600)} ...`);
  assert.deepEqual(sentencesWith("<p>::set-output Class B vote ##[error]</p>", "Class B"), ["set-output Class B vote error]"]);
});

test("the question names companies and words", () => {
  assert.deepEqual(asked("DKNG: Class B; BRK.B:held by ;; nothing"), [{ symbol: "DKNG", words: "Class B" }, { symbol: "BRK.B", words: "held by" }]);
});
