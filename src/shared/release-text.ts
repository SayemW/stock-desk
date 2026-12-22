// Some releases are pictures of pages with their text behind them, and no tables. A row of figures can
// still be read from that text, if the official earnings per share in it show which figure is of when.
import { rowKind } from "./release-periods.ts";

interface Row {
  label: string;
  values: number[];
}
interface Known {
  now: number | null;
  before: number | null;
}

const AMOUNT = /^\$?(\()?\$?(\d{1,3}\.\d\d)\)?$/;
/** What stands between the figures of a row: whole numbers, percentages, dashes and marks. */
const BETWEEN = /^(?:[$%*()—–-]+|n\/?m|\(?\d[\d,.]*\)?%?\)?|\(?\d+\)?(?:bps|x))$/i;
/** Of those, the ones that belong to a label and don't end it: a dash, and the mark of a footnote. */
const IN_LABEL = /^(?:[()*—–-]+|\(\d\))$/;
/** The longest label, in words. */
const WORDS = 18;

const wordsIn = (text: string) => text.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").split(/\s+/);

/** The labels in a text with the figures that follow each. Any figure ends a label, so that a row of whole numbers isn't part of the next. */
function rowsOf(text: string): Row[] {
  const rows: Row[] = [];
  let words: string[] = [], values: number[] = [], ended = false;
  for (const word of [...wordsIn(text), "end"]) {
    const amount = AMOUNT.exec(word);
    if (amount) values.push(Number(amount[2]) * (amount[1] ? -1 : 1));
    if (amount || BETWEEN.test(word)) {
      ended ||= !IN_LABEL.test(word);
      continue;
    }
    if (ended) {
      if (values.length) rows.push({ label: words.slice(-WORDS).join(" "), values });
      words = [];
      values = [];
      ended = false;
    }
    words.push(word);
  }
  return rows;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;

/** Where a figure stands in a row, if it's there just once: else nothing tells which place is meant. */
const placeOf = (values: readonly number[], figure: number) => (values.filter((v) => same(v, figure)).length === 1 ? values.findIndex((v) => same(v, figure)) : -1);

/** The adjusted pair in the same places of its row as `known` has in the official one's; null unless there's just one. */
export function pairInText(text: string, known: Known): { pair: { now: number; before: number }; label: string } | null {
  const { now, before } = known;
  if (now === null || before === null || same(now, before)) return null;
  const rows = rowsOf(text).flatMap((row) => { const kind = rowKind(row.label); return kind && kind.diluted !== false ? [{ ...row, kind }] : []; });
  const places = rows.flatMap(({ values }) => {
    const at = placeOf(values, now), then = placeOf(values, before);
    return at >= 0 && then >= 0 ? [{ at, then, of: values.length }] : [];
  });
  const found = rows.filter((r) => r.kind.basis === "adjusted" && !r.kind.narrower).flatMap(({ label, values }) => places.flatMap(({ at, then, of }) =>
    values.length === of && !(same(values[at]!, now) && same(values[then]!, before)) ? [{ pair: { now: values[at]!, before: values[then]! }, label }] : []));
  const pairs = new Set(found.map(({ pair }) => `${pair.now} ${pair.before}`));
  return pairs.size === 1 ? found[0]! : null;
}
