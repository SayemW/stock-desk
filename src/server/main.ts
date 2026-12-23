// Starts the server and what goes on beside it: the daily download and the rankings.
import { BULK, HOST, ONLINE, PORT, SEC, SEC_CONTACT } from "./config.ts";
import { rank, refresh, waitForCounts } from "./refresh.ts";
import { makeServer } from "./server.ts";
import { allSymbols } from "./symbols.ts";

/** The desktop app reads the port from it. */
export const server = makeServer(ONLINE, HOST).listen(PORT, HOST, () => {
  console.log(`Stock Desk is at ${ONLINE?.address ?? `http://localhost:${PORT}`}`);
  if (SEC && !SEC_CONTACT) console.log("Tip: set SEC_CONTACT to your email address if company figures are missing (see docs/settings.md).");
  if (BULK) waitForCounts();
  // From what was kept last time, so that the page doesn't wait for the download.
  void rank().catch((error) => console.error("Couldn't work out the rankings:", error.message));
  if (BULK) {
    void refresh();
    setInterval(() => void refresh(), 3_600_000).unref();
  }
  allSymbols().then(
    (s) => console.log(`${s.length} US stocks to search.`),
    (e) => console.error("Couldn't get the symbol list:", e.message),
  );
});
