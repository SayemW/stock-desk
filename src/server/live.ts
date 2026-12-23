// Prices as they move, on the server.
import { yahooNow } from "./patient.ts";
import { makeLive } from "../shared/live-prices.ts";

export { FRESH, makeLive, parseSpark, readRequest, type DayAnswer } from "../shared/live-prices.ts";

export const live = makeLive(yahooNow);
