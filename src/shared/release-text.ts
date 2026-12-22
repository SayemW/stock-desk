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
/** The longest label, in words. */
const WORDS = 18;

/** The labels in a text with the figures that follow each. */
function rowsOf(text: string): Row[] {
  const rows: Row[] = [];
  let words: string[] = [], values: number[] = [];
  for (const word of [...text.split(/\s+/), "end"]) {
    const amount = AMOUNT.exec(word);
    if (amount) values.push(Number(amount[2]) * (amount[1] ? -1 : 1));
    else if (!BETWEEN.test(word)) {
      if (values.length) {
        rows.push({ label: words.slice(-WORDS).join(" "), values });
        words = [];
        values = [];
      }
      words.push(word);
    }
  }
  return rows;
}

const same = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.0051;

/** The adjusted pair in the same places of its row as `known` has in the official one's; null unless there's just one. */
export function pairInText(text: string, known: Known): { pair: { now: number; before: number }; label: string } | null {
  const { now, before } = known;
  if (now === null || before === null || same(now, before)) return null;
  const rows = rowsOf(text).flatMap((row) => { const kind = rowKind(row.label); return kind && kind.diluted !== false ? [{ ...row, kind }] : []; });
  const places = rows.flatMap(({ values }) => {
    const at = values.findIndex((v) => same(v, now)), then = values.findIndex((v) => same(v, before));
    return at >= 0 && then >= 0 ? [{ at, then, of: values.length }] : [];
  });
  const found = rows.filter((r) => r.kind.basis === "adjusted" && !r.kind.narrower).flatMap(({ label, values }) => places.flatMap(({ at, then, of }) =>
    values.length === of && !(same(values[at], now) && same(values[then], before)) ? [{ pair: { now: values[at]!, before: values[then]! }, label }] : []));
  const pairs = new Set(found.map(({ pair }) => `${pair.now} ${pair.before}`));
  return pairs.size === 1 ? found[0]! : null;
}
