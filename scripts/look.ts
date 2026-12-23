// Looks at the app from outside, as a stranger. The public log never gets the app's address, which has the
// account's public name in it, nor an error's own text, which can quote it.
export type What = "code" | "night";
/** Each a Worker of its own, so that neither has to be sent with the other. */
export const WORKERS = { code: { name: "stock-desk", config: "wrangler.jsonc" }, night: { name: "stock-desk-night", config: "night/wrangler.jsonc" } } as const;

const API = process.env.CLOUDFLARE_API_BASE_URL ?? "https://api.cloudflare.com/client/v4";
const WAIT = 5_000, TRIES = 24;

async function ask<T>(path: string): Promise<T | null> {
  const answer = await fetch(`${API}/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/workers/${path}`, {
    headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (answer?.status === 404) return null;
  if (!answer?.ok) throw new Error(`The host's interface answered ${answer?.status ?? "nothing"}`);
  return ((await answer.json()) as { result: T }).result;
}

/** The version that is online; null where there is none yet. */
export async function versionOf(worker: string): Promise<string | null> {
  const found = await ask<{ deployments: { created_on: string; versions: { version_id: string; percentage: number }[] }[] }>(`scripts/${worker}/deployments`);
  const latest = [...found?.deployments ?? []].sort((a, b) => b.created_on.localeCompare(a.created_on))[0];
  return latest?.versions.find((v) => v.percentage === 100)?.version_id ?? null;
}

/** The name of the night that is online: its upload carries it as a message. Null where there is none. */
export async function nightOnline(worker: string): Promise<string | null> {
  const version = await versionOf(worker);
  const found = version && await ask<{ annotations?: Record<string, string> }>(`scripts/${worker}/versions/${version}`);
  return (found && found.annotations?.["workers/message"]) || null;
}

export interface Addresses { app: string; night: string }

/** GitHub leaves out of the log what it is told here; the line itself doesn't show. */
export async function addressesOf(): Promise<Addresses> {
  const name = (await ask<{ subdomain: string }>("subdomain"))?.subdomain;
  if (!name) throw new Error("The account has no address yet");
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${name}`);
  return { app: `https://stock-desk.${name}.workers.dev`, night: `https://stock-desk-night.${name}.workers.dev` };
}

type Get = (url: string) => Promise<{ status: number; location: string; text: string } | null>;
/** Null where nothing answers. */
const get: Get = async (url) => {
  try {
    const answer = await fetch(url, { redirect: "manual", headers: { "sec-fetch-site": "same-origin" }, signal: AbortSignal.timeout(20_000) });
    return { status: answer.status, location: answer.headers.get("location") ?? "", text: await answer.text() };
  } catch {
    return null;
  }
};

/** Signing in begins here, and Google has to send people back to this very app. */
async function leadsToGoogle(app: string, from: Get): Promise<boolean> {
  const start = await from(`${app}/auth/start`), google = start && URL.parse(start.location);
  return google?.origin === "https://accounts.google.com" && google.searchParams.get("redirect_uri") === `${app}/auth/back`;
}

/** Null where a stranger is refused at each of these. */
async function openTo(app: string, from: Get): Promise<string | null> {
  for (const path of ["/n/current", "/api/own", "/api/history/AAPL"]) {
    const status = (await from(app + path))?.status ?? "no answer";
    if (status !== 401) return `a stranger isn't refused at ${path} (${status})`;
  }
  return null;
}

/** The first thing that isn't as it should be; null where all is well. `script` is the page's own, if this upload brought it. */
export async function lookOnce({ app, night }: Addresses, script: string | undefined, from: Get = get): Promise<string | null> {
  // First, as it's the worst: this one has everybody's prices, and nobody may reach it but the app.
  for (const path of ["/", "/n/current"]) if ((await from(night + path))?.status === 200) return "the night's files are open to everybody";
  const page = await from(`${app}/`);
  if (page?.status !== 200 || !page.text.includes("sign-in.js")) return `a stranger gets no page for signing in (${page?.status ?? "no answer"})`;
  if (script !== undefined && (await from(`${app}/main.js`))?.text !== script) return "the new page isn't there";
  if (!await leadsToGoogle(app, from)) return "signing in doesn't lead to Google and back";
  return openTo(app, from);
}

/** An upload takes some seconds to be everywhere, so what is wrong is looked at again for two minutes. */
export async function faultOf(at: Addresses, script?: string, { from = get, wait = WAIT }: { from?: Get; wait?: number } = {}): Promise<string | null> {
  let fault: string | null = null;
  for (let i = 0; i < TRIES; i++) {
    fault = await lookOnce(at, script, from);
    if (!fault) return null;
    await new Promise((r) => setTimeout(r, wait));
  }
  return fault;
}
