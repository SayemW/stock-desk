// The stock being looked at: its name, chart, header, ratings, fiscal years and side panel.
import { withPrice, withToday, type LiveAnswer, type LiveQuote, type Today } from "../shared/live.ts";
import type { Rated } from "../shared/strength.ts";
import type { StockValues } from "../shared/measure-types.ts";
import { withOlder } from "../shared/older.ts";
import type { Outside } from "../shared/outside-hours.ts";
import { percentChange } from "../shared/series.ts";
import type { Trade } from "../shared/trades.ts";
import { joined, onDailyShares, withTrades, type Every, type Intraday } from "../shared/intraday.ts";
import type { Bar, Financials, History } from "../shared/types.ts";
import { api } from "./api.ts";
import type { Frame } from "./arrangement.ts";
import type { makeChart } from "./chart.ts";
import { loadLater } from "./build.ts";
import { dayText } from "./format.ts";
import { $ } from "./dom.ts";
import { makeHeader } from "./header.ts";
import { fromFiles } from "./files.ts";
import { enc, forget, forgetValues, get, getHistory, getIndex, getValues, getWhole, infoOf } from "./kept.ts";
import { INDEX } from "./live.ts";
import type { makePanels } from "./panels.ts";
import { keepOutside } from "./outside.ts";
import { addressOf, pastDay } from "./past.ts";
import { NONE, type Rankings } from "./rankings.ts";
import { withoutFar } from "../shared/far-eps.ts";
import { ratingsMessage, showRatings, showYears } from "./ratings.ts";
import { makeToday } from "./today.ts";

interface Parts {
  chart: ReturnType<typeof makeChart>;
  panels: ReturnType<typeof makePanels>;
  timeframe(): Frame;
  /** Another stock was chosen. */
  chosen(symbol: string): void;
  /** Its prices are here. */
  priced(history: History): void;
  /** The same stock's price has moved. */
  moved(history: History): void;
}

const isIndex = (symbol: string) => symbol.startsWith("^");

interface Current {
  history: History;
  figures: Financials | null;
  /** Prices within the day, while that is the chart. */
  within?: Intraday;
  /** The S&P 500 over as many years, once older prices were asked for. */
  index?: History | null;
  asking?: true;
}

const intradayPath = (symbol: string, every: Every) => `intraday/${enc(symbol)}?every=${every}`;

/** How often newer bars within the day are asked for, in ms. */
const MINUTES = 20_000;

/** How long trades are held for the minutes, whose answers can be a minute old, in ms. */
const RECENT = 120_000;
/** An answer about the minutes may miss the last trades before it was fetched, by so many ms. */
const BEHIND = 10_000;

/** Whether nothing has traded since. An opening price that isn't known in both is the same. */
const same = (a: Bar | undefined, b: Bar | undefined) => !!a && !!b && a.time === b.time && Object.is(a.open, b.open) && a.close === b.close && a.volume === b.volume && a.high === b.high && a.low === b.low && a.partial === b.partial;

export class StockView {
  symbol = "";
  #parts: Parts;
  #header = makeHeader($("#masthead"));
  #current: Current | null = null;
  #values: StockValues | string | null = null;
  #rankings = NONE;
  /** What came of today's prices, which may be here before a stock's others. */
  #days = makeToday();
  /** Goes up with each opening: what an earlier one still brings, or that it failed, says nothing any more. */
  #opened = 0;
  /** Why there is no earnings rating, once that was asked for. */
  #unrated: string | null = null;

  constructor(parts: Parts) {
    this.#parts = parts;
    parts.chart.whenAtStart(() => void this.#reachBack());
  }

  /** The same stock, for when the page shows another day. */
  async again() {
    // The figures of the other day go first, as they'd stay until this day's are here.
    this.#parts.chart.setFigures(this.symbol, { quarters: [], years: [], note: null });
    this.#parts.chart.setNews(this.symbol, []);
    await this.#open(this.symbol);
  }

  /** A new night's figures are there: they take the place of the others without anything going blank. */
  async renew() {
    // It couldn't be opened from the night before, or that is still being tried: that is made up for now.
    if (!this.#current) return this.symbol ? this.#open(this.symbol) : undefined;
    const current = this.#current, history = await getHistory(this.symbol).catch(() => null);
    if (!history || current !== this.#current) return;
    current.history = history;
    this.#showPrices(history);
    await Promise.all([this.redraw(), this.#loadFigures(history)]);
  }

  async select(next: string) {
    location.hash = addressOf(next);
    await this.#open(next);
  }

  async #open(next: string) {
    const opened = ++this.#opened;
    this.symbol = next;
    // The chart is still another stock's or day's. Where the prices can't be had, it stays so.
    $("#chartside").classList.add("waiting");
    this.#parts.chosen(next);
    this.#clear();
    this.#current = null;
    const found = await getHistory(next).catch((error: Error) => error.message);
    if (opened !== this.#opened) return;
    if (typeof found === "string") return this.#fail(found);
    const today = pastDay() ? null : this.#days.since(found);
    const history = (today && withToday(found, this.onto(today))) || found;
    this.#current = { history, figures: null };
    this.#showPrices(history);
    // Prices show at once; the rest follows as it comes.
    await Promise.all([this.redraw(), this.#loadTitle(history), this.#loadRanks(), this.#loadFigures(history)]);
  }

  /** The S&P 500 at its latest price, or the strength line would end a day before the bars. */
  #withIndex = (index: History | null) => (index && this.#index && !pastDay() && withPrice(index, this.#index)) || index;

  async redraw() {
    const asked = this.#current;
    const every = this.#parts.timeframe();
    if (asked && typeof every === "number") return this.#drawIntraday(asked, every);
    const index = asked?.index ?? await getIndex();
    const timeframe = this.#parts.timeframe();
    // Another stock or timeframe may have come meanwhile, and draws itself.
    if (!asked || asked !== this.#current || typeof timeframe === "number") return;
    $("#chartside").classList.remove("waiting");
    this.#parts.chart.show(asked.history, this.#withIndex(index), asked.figures, timeframe);
    // Two years are few weeks and hardly any months.
    if (timeframe !== "D") void this.#reachBack();
  }

  /** Puts the older prices before those there are. The view counts from the latest bar, so nothing moves. */
  async #reachBack() {
    const asked = this.#current;
    if (!asked?.history.older || asked.asking) return;
    asked.asking = true;
    const [whole, index] = await Promise.all([getWhole(asked.history.symbol).catch(() => null), getWhole(INDEX).catch(() => null)]);
    if (asked !== this.#current) return;
    const longer = whole && withOlder(asked.history, whole);
    // Not to be had, or not of the same shares: the recent ones stay by themselves.
    if (!longer || longer.bars.length === asked.history.bars.length) return void ($("#status").textContent = "Older prices can't be had now");
    asked.history = longer;
    const recent = await getIndex();
    asked.index = index && recent ? withOlder(recent, index) : recent;
    if (asked === this.#current && typeof this.#parts.timeframe() !== "number") await this.redraw();
  }

  async #drawIntraday(asked: Current, every: Every) {
    const { symbol } = asked.history, now = Date.now();
    const [found, later] = await Promise.all([get<Intraday>(intradayPath(symbol, every)).catch((error: Error) => error.message), loadLater().catch(() => null)]);
    if (asked !== this.#current || every !== this.#parts.timeframe()) return;
    if (!later) setTimeout(() => void (asked === this.#current && this.#drawIntraday(asked, every)), 10_000);
    if (!later) return void ($("#status").textContent = "The chart by minutes can't be had now");
    const none = { symbol, every, previousClose: null, bars: [], fetchedAt: "" };
    $("#status").textContent = typeof found === "string" ? found : "";
    asked.within = typeof found === "string" ? none : onDailyShares(found, asked.history.bars);
    // Just fetched, they needn't be asked for again with the next price. Those kept from an earlier look are, and where there are none.
    if (asked.within.bars.length) this.#minutesAsked = Math.min(now, Date.parse(asked.within.fetchedAt));
    $("#chartside").classList.remove("waiting");
    this.#parts.chart.showIntraday(later.IntradayChart, this.#withRecent(asked.within), asked.history.bars);
  }

  /** The bars since the last one held, which was still trading. On another day all of them, as a split may have come. */
  async #moveIntraday(asked: Current, held: Intraday) {
    // The minutes come from their source once a minute, whatever the price does meanwhile.
    if (Date.now() - this.#minutesAsked < MINUTES) return;
    this.#minutesAsked = Date.now();
    // The first request failed, or found nothing: it's made again, which also clears its message.
    if (!held.bars.length) return this.#drawIntraday(asked, held.every);
    const path = intradayPath(held.symbol, held.every);
    const { anotherDay, IntradayChart } = await loadLater();
    let newer = await api<Intraday>(`${path}&since=${held.bars.at(-1)!.at}`).catch(() => null);
    const whole = anotherDay(held.bars, newer?.bars ?? []);
    if (whole) newer = await api<Intraday>(path).catch(() => null);
    if (!newer?.bars.length || asked !== this.#current || asked.within !== held || held.every !== this.#parts.timeframe()) return;
    asked.within = onDailyShares(whole ? newer : { ...newer, previousClose: held.previousClose, bars: joined(held.bars, newer.bars) }, asked.history.bars);
    const shown = this.#withRecent(asked.within);
    if (whole) this.#parts.chart.showIntraday(IntradayChart, shown, asked.history.bars);
    else this.#parts.chart.updateIntraday(shown, asked.history.bars);
  }

  /** A price outside regular trading, or none to have the band look again at those there are. */
  outside = (next?: Outside) => this.#header.outside(next);

  /** Today's bar so far, for the chart, which keeps its scroll, the header and the date. `asked`: the stock whose bar the question was about, null for an answer about the rows. */
  update({ today: next, quotes, outside, outsides }: LiveAnswer, asked: string | null) {
    outsides?.forEach(keepOutside);
    if (asked) this.#header.outside(outside);
    const index = quotes[INDEX], indexMoved = !!index && index.price !== this.#index?.price;
    this.#index = index ?? this.#index;
    // Where the open stock has traded since, the row's price is that trade: taken for the server's, the highs and lows before it would be lost.
    const { [this.symbol]: mine, ...others } = quotes;
    this.#days.hear({ today: next, quotes: mine && !this.quote()[this.symbol] ? quotes : others });
    const { today } = this;
    if (this.#current?.history.symbol !== this.symbol || !today) return;
    // The row's price may have come after the stock was opened, and moves the day until the stock's own answer is there.
    if (next?.symbol === this.symbol || this.#days.isRows(this.#current.history)) this.#join(this.#current, this.onto(today), indexMoved);
    // Only beside today's bar: the strength line would else end on the index's price of now over the stock's of before.
    else if (indexMoved) void this.#moveChart(this.#index);
  }

  hear(quotes: Record<string, LiveQuote>) {
    this.#days.hear({ today: null, quotes });
  }

  /** Puts the trades heard since on top of what the server said. There are none until the page is connected to the stream. */
  onto = (today: Today) => today;

  get today() {
    return this.#days.of(this.symbol);
  }

  /** The bars within the day with the trades of just now, which the server's answer may not have yet. */
  #withRecent(prices: Intraday): Intraday {
    const from = Date.parse(prices.fetchedAt) - BEHIND;
    return { ...prices, bars: withTrades(prices.bars, prices.every, this.#recent.filter(({ symbol, at }) => symbol === prices.symbol && at > from)) };
  }

  /** The open stock has traded: only its latest bar is drawn, as this comes a few times a second. False where there's no bar of today to put it on. */
  traded(trades: readonly Trade[]): boolean {
    const current = this.#current, { today } = this;
    this.#recent = [...this.#recent, ...trades].filter(({ at }) => at > Date.now() - RECENT);
    // Its prices are on their way, and get the trades with them.
    if (current?.history.symbol !== this.symbol) return true;
    if (!today || today.bar.time !== trades.at(-1)?.day) return false;
    const joined = withToday(current.history, this.onto(today));
    if (!joined) return false;
    current.history = joined;
    this.#showLatest(joined);
    this.#parts.moved(joined);
    this.#parts.chart.traded(joined, trades);
    return true;
  }

  /** The open stock's latest trade as the table has prices; nothing where the server's answer is the latest. */
  quote(): Record<string, LiveQuote> {
    const said = this.today, now = said && this.onto(said);
    if (!now || now === said) return {};
    const { bar: { close: price, high, low, volume }, previousClose, at } = now;
    return { [now.symbol]: { price, change: previousClose ? percentChange(price, previousClose) : null, at, traded: true, soFar: { high, low, volume } } };
  }

  #join(current: Current, today: Today, indexMoved: boolean) {
    const joined = withToday(current.history, today);
    if (!joined) return void this.#reload(today);
    if (same(joined.bars.at(-1), current.history.bars.at(-1))) {
      // Nothing to draw, but minutes that couldn't be had are asked for again.
      if (current.within || indexMoved) void this.#moveChart(this.#index);
      return;
    }
    // Changed in place: a drawing still waiting for the S&P 500 then takes the newer prices.
    current.history = joined;
    this.#showLatest(joined);
    this.#parts.moved(joined);
    void this.#moveChart(this.#index);
  }

  /** The index moves with the stock, or the strength line would end on a price of now over one of before. */
  async #moveChart(quote: LiveQuote | undefined) {
    const asked = this.#current;
    if (asked?.within && asked.within.every === this.#parts.timeframe()) return this.#moveIntraday(asked, asked.within);
    const index = asked?.index ?? await getIndex();
    if (asked && asked === this.#current) this.#parts.chart.update(asked.history, index && quote ? withPrice(index, quote) : null);
  }

  /** Another day has begun since these prices were loaded, so the days between are fetched and drawn. */
  async #reload(today: Today) {
    const current = this.#current;
    const history = await getHistory(this.symbol).catch(() => null);
    const joined = history && withToday(history, today);
    // Without the days between still, the next answer tries again.
    if (!joined || !current || current !== this.#current) return;
    current.history = joined;
    // These are the recent prices again.
    delete current.asking;
    this.#showPrices(joined);
    await this.redraw();
  }

  setRankings(next: Rankings) {
    this.#rankings = next;
    forgetValues();
    this.#showRanks();
    if (this.#current?.history.symbol !== this.symbol) return;
    void this.#loadRanks();
    if (this.#current.figures?.coming) void this.#lookAgain(this.#current);
  }

  /** At the very first start the companies' figures arrive after the page, which asks how far everything is anyway. */
  async #lookAgain(asked: Current) {
    await this.#loadFigures(asked.history);
    if (asked !== this.#current || asked.figures?.coming) return;
    // What else was answered without them.
    forget();
    for (const id of ["numbers", "industry"]) this.#parts.panels.refresh(id);
  }

  /** The S&P 500's latest price: it comes with the rows' answers. */
  #index: LiveQuote | undefined;

  #recent: Trade[] = [];

  /** When the bars within the day were last asked for. */
  #minutesAsked = 0;

  #clear() {
    this.#values = null;
    this.#showRanks();
    this.#header.show(this.symbol, null);
    $("#status").textContent = "";
    showYears($("#years"), "Getting the company's figures…");
    this.#parts.panels.show({ symbol: this.symbol, history: null });
  }

  #fail(message: string) {
    $("#status").textContent = message;
    showYears($("#years"), "");
    this.#parts.panels.show({ symbol: this.symbol, history: null, error: message });
  }

  #showLatest(history: History) {
    const latest = history.bars.at(-1)?.time;
    $("#today").textContent = latest ? dayText(latest) : "";
    this.#header.show(history.symbol, history);
  }

  #showPrices(history: History) {
    this.#showLatest(history);
    this.#parts.panels.show({ symbol: history.symbol, history });
    this.#parts.priced(history);
  }

  #showRanks() {
    const { prices, scores } = this.#rankings;
    const values = this.#values;
    const measured = typeof values === "object" ? values?.values : undefined;
    this.#parts.chart.setStrength(this.symbol, scores(this.symbol).strength);
    const day = (value: unknown) => (typeof value === "string" ? value : null);
    this.#parts.chart.setResults(this.symbol, day(measured?.expected), measured?.resultsFiled === false ? day(measured.reported) : null);
    const waiting = prices && !prices.complete && typeof values !== "string" && measured?.strength12 == null;
    showRatings($("#ratings"), values, waiting ? ratingsMessage(prices) : "", this.#unrated ?? undefined);
    this.#header.measured(typeof values === "object" ? values : null);
  }

  /** The ratings are ranked on the server; a stock it hasn't reached is measured there now. */
  async #loadRanks() {
    const asked = this.symbol;
    const found = isIndex(asked)
      ? "An index has no ratings."
      : await getValues(asked).catch((error: Error) => error.message);
    if (this.symbol !== asked) return;
    this.#values = found;
    this.#unrated = null;
    this.#showRanks();
    if (typeof found === "string" || found.values.earnings != null) return;
    const rated = await api<Rated>(`rated/${enc(asked)}`).catch(() => null);
    if (this.symbol !== asked || this.#values !== found || !rated?.unrated) return;
    this.#unrated = rated.unrated;
    this.#showRanks();
  }

  async #loadTitle({ symbol, firstTradeDate }: History) {
    const info = await infoOf(symbol);
    if (this.symbol === symbol) this.#header.named({ name: info?.name, exchange: info?.exchange, firstTrade: firstTradeDate });
  }

  async #loadFigures(history: History) {
    const { symbol } = history;
    if (isIndex(symbol)) return showYears($("#years"), "An index has no company figures.");
    const asked = get<Financials>(`financials/${enc(symbol)}`).catch((error: Error) => error.message);
    // Where the older ones aren't in the file, the server may take seconds: meanwhile those there are.
    const day = pastDay(), recent = this.#current?.figures ? null : await fromFiles<Financials>(`recent-financials/${enc(symbol)}`, undefined, day).catch(() => null);
    if (day !== pastDay()) return;
    if (recent) this.#showFigures(symbol, withoutFar(recent.answer, history.splits));
    const figures = await asked;
    if (!recent || typeof figures !== "string") this.#showFigures(symbol, withoutFar(figures, history.splits));
  }

  #showFigures(symbol: string, figures: Financials | string) {
    if (this.symbol !== symbol) return;
    showYears($("#years"), figures);
    if (typeof figures === "string") return;
    // Where the prices are still to be drawn, that takes the figures along.
    if (this.#current) this.#current.figures = figures;
    this.#parts.chart.setFigures(symbol, figures);
  }
}
