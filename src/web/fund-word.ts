// What a panel says where a fund has nothing for it.
import { infoOf } from "./kept.ts";

export const aFund = async (symbol: string) => {
  const kind = (await infoOf(symbol))?.fund;
  return kind && `An ${kind}`;
};

/** The one line in place of a fund's `what`, or else why it couldn't be had. */
export const noneOf = async (symbol: string, what: string, error: unknown) => {
  const fund = await aFund(symbol);
  return fund ? `${fund} has no ${what}.` : (error as Error).message;
};
