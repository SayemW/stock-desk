// What may be in the day's public files: every field by its name and kind. Anything else is a fault, so that nothing
// gets out because somebody put it beside the rest. A price, a volume or a count of shares of Yahoo's has no place here.

/** Says what is wrong with a value and where, and never the value itself: it may be what mustn't get out. */
type Check = (value: unknown, at: string) => string[];

const is = (kind: string, fits: (value: unknown) => boolean): Check => (value, at) => (fits(value) ? [] : [`${at} isn't ${kind}`]);
const text = (kind: string, form: RegExp) => is(kind, (v) => typeof v === "string" && form.test(v));
const maybe = (check: Check): Check => (value, at) => (value === null ? [] : check(value, at));
const list = (check: Check): Check => (value, at) => (Array.isArray(value) ? value.flatMap((v) => check(v, `${at}[]`)) : [`${at} isn't a list`]);
/** A list with something else at each place. */
const row = (...checks: Check[]): Check => (value, at) =>
  (Array.isArray(value) && value.length === checks.length ? checks.flatMap((check, i) => check(value[i], `${at}[${i}]`)) : [`${at} isn't a row of ${checks.length}`]);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** A field's name for the log, but only one that looks like one. */
const named = (key: string) => (/^[a-z]\w{0,30}$/i.test(key) ? key : "a field with an odd name");

/** Exactly these fields, and of `more` any. */
const fields = (must: Record<string, Check>, more: Record<string, Check> = {}): Check => (value, at) => {
  if (!isObject(value)) return [`${at} isn't an object`];
  const known = new Map(Object.entries({ ...must, ...more }));
  return [
    ...Object.keys(must).flatMap((key) => (Object.hasOwn(value, key) ? [] : [`${at} lacks ${key}`])),
    ...Object.entries(value).flatMap(([key, v]) => known.get(key)?.(v, `${at}.${key}`) ?? [`${at}.${named(key)} isn't on the list`]),
  ];
};
/** The same for each stock. */
const bySymbol = (check: Check): Check => (value, at) =>
  (isObject(value) ? Object.entries(value).flatMap(([symbol, v]) => (SYMBOL.test(symbol) ? check(v, `${at}.*`) : [`${at} has a key that isn't a symbol`])) : [`${at} isn't an object`]);

/** The same for some places in the columns beside it, by their numbers. */
const byPlace = (check: Check): Check => (value, at) =>
  (isObject(value) ? Object.entries(value).flatMap(([place, v]) => (/^\d{1,3}$/.test(place) ? check(v, `${at}.*`) : [`${at} has a key that isn't a place`])) : [`${at} isn't an object`]);

const DAY_OR_NOTHING = /^(\d{4}-\d\d-\d\d)?$/;
const SYMBOL = /^[A-Z][A-Z0-9.$-]{0,14}$/;
const symbol = text("a symbol", SYMBOL), day = text("a day", /^\d{4}-\d\d-\d\d$/), size = text("a checksum", /^[0-9a-f]{64}$/);
const number = is("a number", Number.isFinite), flag = is("yes or no", (v) => typeof v === "boolean"), yes = is("yes", (v) => v === true);
const count = is("a count", (v) => Number.isSafeInteger(v) && (v as number) >= 0), rating = is("a rating from 1 to 99", (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99);
/** Names of ours or SEC's: short, and so no sentence of a company's. */
const name = text("a short name", /^[\w &,.;:'/()*+-]{0,90}$/);
const filing = text("a filing's address at SEC", /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/[\w./-]{1,150}$/);

// ---- The ratings ----

const adjusted = list(row(day, day, number, maybe(number), filing));
const jump = { symbol, date: day, jump: number };

export const ratings = fields({
  day,
  prices: fields({
    date: day, ranked: count, counts: fields({ months3: count, months6: count, months12: count }),
    ratings: bySymbol(fields({ months3: maybe(rating), months6: maybe(rating), months12: maybe(rating) })),
    prior: list(fields({ date: maybe(day), ranks: bySymbol(maybe(rating)) })),
  }),
  grades: fields({
    // Which parts of the first rating are from adjusted earnings: by their names in `EARNINGS_WEIGHTS`.
    ranks: bySymbol(fields({ earnings: maybe(rating), business: maybe(text("a letter", /^[A-E]$/)) }, { adjusted: list(text("a part of the rating", /^(latest|before|earlier|years3)$/)) })),
    counts: fields({ earnings: count, business: count }), unrated: bySymbol(name),
    strength: fields({ date: day, industry: bySymbol(rating), combined: bySymbol(maybe(rating)), count }),
  }),
  // How many times one price is another, on the few days that look like a split.
  found: fields({ splits: list(fields({ ...jump, ratio: number })), open: list(fields({ ...jump, until: text("a day or nothing", DAY_OR_NOTHING) })) }),
  adjusted: bySymbol(fields({ asOf: day, splits: list(day), quarters: adjusted, older: adjusted, years: adjusted, growth: maybe(row(day, number, number)) })),
}, {
  groups: fields({ groups: list(fields({ name, rank: maybe(count), before: maybe(count) })), of: bySymbol(count) }),
});

// ---- A company's figures, as SEC has them ----

const period = fields({
  // Empty where only the end is known.
  start: text("a day or nothing", DAY_OR_NOTHING), end: day, eps: maybe(number), sales: maybe(number), epsChange: maybe(number), salesChange: maybe(number), epsDerived: flag, salesDerived: flag, announced: maybe(day),
}, { margin: maybe(number), common: number, epsFromLoss: yes, epsWorkedOut: yes, epsGiven: yes, beforeSplit: day });
const both = (check: Check) => fields({ eps: maybe(check), sales: maybe(check) });
const trailing = both(fields({ end: day, now: number, then: number, years: count }));

const company = fields({
  symbol, sic: text("a code", /^\d{0,4}$/), industry: name, quarters: list(period), years: list(period), shares: maybe(number),
  annual: fields({ netIncome: maybe(number), grossProfit: maybe(number), operatingIncome: maybe(number), equity: maybe(number), operatingCashFlow: maybe(number), longTermDebt: maybe(number) }),
}, {
  currency: text("a currency", /^[A-Z]{3}$/), trailing, trailing5: trailing, annuals: list(fields({ end: day, netIncome: maybe(number), equity: maybe(number) })),
  counts: list(fields({ from: day, shares: number })), ceasedShell: day, isPerShare: yes,
});

const numbers = list(maybe(number)), olderPeriods = fields({
  end: list(day), days: numbers, announced: numbers, eps: numbers, sales: numbers, epsChange: numbers, salesChange: numbers, margin: numbers, marks: list(count),
}, { workedOut: list(count), beforeSplit: byPlace(day) });
const older = fields({ quarters: olderPeriods, years: olderPeriods }, { missing: list(fields({ end: text("a day or nothing", DAY_OR_NOTHING), filed: day, form: text("a form", /^[\w/ -]{1,12}$/) })) });

/** A text in a column, by what it says. */
const written = (check: Check): Check => (value, at) => {
  try {
    return typeof value === "string" ? check(JSON.parse(value), at) : [`${at} isn't a text`];
  } catch {
    // The parser's own message quotes the text.
    return [`${at} can't be read`];
  }
};
/** What the stored figures were read from: the reader's number, the filing's (of a company abroad also that of its latest quarter), its day and the splits known. */
const basis = text("a mark of what was read", /^\d+ (?:[\d-]+(?:\+[\d-]+)?)? [\d-]* \[[\d.,:{}"a-z-]*\]( and older ones)?( and older covers)?$/);

/** A row of the table `companies`. */
export const companyRow = fields({
  symbol, outcome: text("an outcome", /^(ok|none|failed)$/), filed: maybe(basis), data: maybe(written(company)), older: maybe(written(older)), checked_at: count,
});

// ---- The manifest ----

export const manifest = fields({
  format: count, day, built: text("a time", /^\d{4}-\d\d-\d\dT[\d:.]+Z$/), counts: fields({ symbols: count, prices: count, companies: count }), failed: list(symbol),
  files: list(fields({ kind: text("a kind that may be published", /^(companies|ratings)$/), name: text("a file's name", /^(companies\.sqlite|ratings\.json)\.gz$/), size: count, sha256: size, rawSize: count, rawSha256: size })),
});
