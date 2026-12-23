// What the browser lets the page and its one frame do, as the content-security-policy that goes with their files.

export const PAGE_RULES = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** The frame that is connected to Yahoo (web/stream-frame.ts). It may do that and nothing else, and only our page may hold it. */
export const STREAM_PAGE = "/stream.html";
/** "sandbox" makes it a stranger to the page, so that Yahoo isn't told which site it belongs to. */
export const STREAM_RULES = "default-src 'none'; script-src 'self'; connect-src wss://streamer.finance.yahoo.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts";
