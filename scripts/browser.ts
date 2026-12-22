// Just enough of the browser's debugging protocol to drive a page, so that measuring needs no package.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Answer {
  id?: number;
  method?: string;
  params?: { encodedDataLength?: number; exceptionDetails?: { exception?: { description?: string }; text: string } };
  result?: { metrics?: { name: string; value: number }[]; result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string }; text: string } };
  error?: { message: string };
}

export interface Page {
  open(url: string): Promise<void>;
  /** Runs a function's body in the page, which may await, and returns its answer. */
  run<T>(body: string): Promise<T>;
  /** Milliseconds of processor time the page's main thread has used, which a busy computer barely changes. */
  worked(): Promise<number>;
  /** From here on, a line of so many megabits a second with that delay, and a processor so many times slower. */
  slow(line: { megabits: number; delay: number; processor: number }): Promise<void>;
  /** Empties the browser's cache, and starts counting anew what `fetched` tells. */
  forget(): Promise<void>;
  /** Requests answered since then, and their bytes as they came over the line. */
  fetched(): { requests: number; bytes: number };
  /** Errors nothing in the page caught. */
  errors: string[];
  close(): Promise<void>;
}

/** Where the browser says it listens, on its error output. */
function listening(browser: ReturnType<typeof spawn>): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    browser.stderr!.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      const found = /DevTools listening on ws:\/\/([^/]+)/.exec(text);
      if (found) resolve(found[1]!);
    });
    browser.once("error", reject);
    browser.once("exit", () => reject(new Error(`The browser stopped: ${text.slice(-500)}`)));
  });
}

async function connect(host: string) {
  const targets = (await (await fetch(`http://${host}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Couldn't connect to the browser"));
  });
  const waiting = new Map<number, (answer: Answer) => void>();
  const errors: string[] = [];
  const fetched = { requests: 0, bytes: 0 };
  let last = 0;
  socket.onmessage = ({ data }) => {
    const answer = JSON.parse(String(data)) as Answer;
    if (answer.id) waiting.get(answer.id)?.(answer);
    const thrown = answer.method === "Runtime.exceptionThrown" ? answer.params?.exceptionDetails : undefined;
    if (thrown) errors.push(thrown.exception?.description ?? thrown.text);
    if (answer.method === "Network.loadingFinished") {
      fetched.requests++;
      fetched.bytes += answer.params?.encodedDataLength ?? 0;
    }
  };
  const send = (method: string, params = {}) =>
    new Promise<NonNullable<Answer["result"]>>((resolve, reject) => {
      const id = ++last;
      waiting.set(id, (answer) => {
        waiting.delete(id);
        if (answer.error) reject(new Error(`${method}: ${answer.error.message}`));
        else resolve(answer.result!);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, errors, fetched };
}

export async function openBrowser(program: string, width: number, height: number): Promise<Page> {
  const profile = mkdtempSync(join(tmpdir(), "stock-desk-speed-"));
  const browser = spawn(program, ["--headless=new", "--no-sandbox", "--no-first-run", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const { send, errors, fetched } = await connect(await listening(browser));
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Performance.enable", { timeDomain: "threadTicks" });
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    errors,
    fetched: () => ({ ...fetched }),
    async slow({ megabits, delay, processor }) {
      const bytes = (megabits * 1_000_000) / 8;
      await send("Network.emulateNetworkConditions", { offline: false, latency: delay, downloadThroughput: bytes, uploadThroughput: bytes });
      await send("Emulation.setCPUThrottlingRate", { rate: processor });
    },
    async forget() {
      await send("Network.clearBrowserCache");
      Object.assign(fetched, { requests: 0, bytes: 0 });
    },
    async open(url) {
      await send("Page.navigate", { url });
    },
    async run<T>(body: string) {
      const answer = await send("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
      return answer.result?.value as T;
    },
    async worked() {
      const { metrics } = await send("Performance.getMetrics");
      return 1000 * (metrics?.find((m) => m.name === "TaskDuration")?.value ?? NaN);
    },
    async close() {
      const gone = new Promise((resolve) => browser.once("exit", resolve));
      browser.kill();
      await gone;
      // Its helper processes may still be writing there for a moment. A folder left behind is no reason to fail.
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        .catch((error: Error) => console.error(`Left ${profile} behind: ${error.message}`));
    },
  };
}
