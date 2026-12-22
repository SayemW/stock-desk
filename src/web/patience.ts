// What the page does while the server asks it to wait: it says so in a line, and asks again by itself.

/** Nobody waits longer than this for an answer; then the server's own words are shown. */
const LONGEST = 60_000;
const FIRST = 1000;

/** When the server may be asked again. All of the page's questions wait for it, not just the refused one. */
let resume = 0;
let waiting = 0;
let tell: (waiting: boolean) => void = () => {};
/** `say` hears when the page begins to wait, and when it has all its answers. */
export function onWaiting(say: (waiting: boolean) => void) { tell = say; }

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The seconds to wait that a refusal names; 0 for every other answer. */
const askedToWait = ({ status, headers }: Response) => (status === 429 || status === 503 ? Number(headers.get("retry-after")) || 0 : 0);

/** The answer to `send`, which is asked again as long as the server is busy. It has done nothing for a refused one. */
export async function patiently(send: () => Promise<Response>): Promise<Response> {
  const until = Date.now() + LONGEST;
  let pause = FIRST, waits = false;
  const wait = () => { if (!waits) { waits = true; if (++waiting === 1) tell(true); } };
  try {
    for (;;) {
      while (Date.now() < resume) {
        wait();
        await sleep(resume - Date.now());
      }
      const response = await send(), ms = Math.max(1000 * askedToWait(response), pause);
      if (!askedToWait(response) || Date.now() + ms > until) return response;
      wait();
      resume = Math.max(resume, Date.now() + ms);
      pause *= 2;
    }
  } finally {
    if (waits && --waiting === 0) tell(false);
  }
}
