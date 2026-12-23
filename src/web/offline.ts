// Keeps the page itself in the browser of someone signed in, so that it also opens without the network;
// the night's files are kept by the page (files.ts). It is part of the worker (push.ts), as there can only be one.
import { PAGE_STORE as STORE } from "./place.ts";

/** Every file of the page, "/" being the page itself, with its checksum. The build puts them in. */
declare const PAGE_FILES: Record<string, string>;

/** Not in the page's own set of types. */
export interface Fetching { request: Request; preloadResponse: Promise<Response | undefined>; respondWith(answer: Promise<Response>): void; }

const sum = async (body: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", body))));

const mark = JSON.stringify(PAGE_FILES);
/** Holds which build the store has. It's written last, and without it nothing of the store is used. */
const MARK = "/kept-page";
const markOf = async (store: Cache) => (await (await store.match(MARK))?.text()) ?? null;

/** One file, or an error where it isn't the one of this build: another may be there by now, or the page for signing in. */
async function load(path: string, checksum: string): Promise<[string, Response]> {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const body = await response.arrayBuffer();
  if (await sum(body) !== checksum) throw new Error(`${path} is of another build`);
  // The rules for what the page may load and do hold without the network as well. It's kept unpacked.
  const headers = new Headers(response.headers);
  for (const name of ["content-encoding", "content-length"]) headers.delete(name);
  return [path, new Response(body, { headers })];
}

/** All files or none: a page put together from two builds may not work. */
export async function keepPage(): Promise<void> {
  if (await caches.has(STORE) && await markOf(await caches.open(STORE)) === mark) return;
  const files = await Promise.all(Object.entries(PAGE_FILES).map(([path, checksum]) => load(path, checksum)));
  await caches.delete(STORE);
  const store = await caches.open(STORE);
  await Promise.all(files.map(([path, file]) => store.put(path, file)));
  await store.put(MARK, new Response(mark));
}

async function keptFile(path: string): Promise<Response | undefined> {
  if (!await caches.has(STORE)) return undefined;
  const store = await caches.open(STORE);
  return await markOf(store) === null ? undefined : store.match(path);
}

/** The network's answer always counts, as it knows who is signed in. Only without one, the kept file does. */
export function answerWithout(event: Fetching) {
  const { request } = event, { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== location.origin || !Object.hasOwn(PAGE_FILES, pathname)) return;
  // The browser has asked for the page itself already, while it started the worker.
  const asked = event.preloadResponse.then((early) => early ?? fetch(request));
  event.respondWith(asked.catch(async (error: unknown) => {
    const file = await keptFile(pathname);
    if (file) return file;
    throw error;
  }));
}
