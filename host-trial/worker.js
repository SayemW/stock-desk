// A trial of the gate: a signed ticket in a cookie, checked without a database.
const bytes = (t) => new TextEncoder().encode(t);
const fromB64 = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
let key;
async function person(request, env) {
  const [who, until, mark] = (/(?:^|; )ticket=([^;]*)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "").split(".");
  if (!mark || Number(until) < Date.now()) return null;
  key ??= await crypto.subtle.importKey("raw", bytes(env.KEY), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  try { return (await crypto.subtle.verify("HMAC", key, fromB64(mark), bytes(`${who}.${until}`))) ? who : null; } catch { return null; }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return env.ASSETS.fetch(new URL("/app/index.html", url));
    if (!(await person(request, env))) return new Response("Please sign in.", { status: 401, headers: { "cache-control": "no-store" } });
    const file = await env.ASSETS.fetch(request);
    if (file.status !== 200) return new Response("Not there", { status: file.status === 304 ? 304 : 404 });
    const headers = { "cache-control": "private, max-age=31536000, immutable", etag: file.headers.get("etag") ?? "" };
    if (!url.pathname.endsWith(".gz")) return new Response(file.body, { headers: { ...headers, "content-type": "application/json" } });
    // Zipped the night before, and handed on unread.
    return new Response(file.body, { encodeBody: "manual", headers: { ...headers, "content-type": "application/json", "content-encoding": "gzip" } });
  },
};
