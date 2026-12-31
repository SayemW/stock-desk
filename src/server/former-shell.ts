// A blank check that has merged with a company goes on under its number at SEC. What it said of its shares before isn't that company's.
import type { ShareCount } from "../shared/types.ts";

interface Filings { form: string[]; items: string[]; filingDate: string[] }

/**
 * The day of the newest notice that a company is no longer a shell: item 5.06 of form 8-K, "Change in Shell Company Status", which
 * each has to file. See https://www.sec.gov/files/form8-k.pdf. An amendment comes later and says nothing new. Null without one.
 */
export const ceasedShell = ({ form, items, filingDate }: Filings): string | null =>
  filingDate.filter((_, i) => /^8-K(?:12B|12G3)?$/.test(form[i]!) && items[i]!.split(",").includes("5.06")).sort().at(-1) ?? null;

/** Without the numbers of shares from reports filed while it was a shell: none until its first report after that. */
export const sinceShell = (counts: readonly ShareCount[], ceased: string | null): ShareCount[] => counts.filter((c) => !ceased || c.from >= ceased);
