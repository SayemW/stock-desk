// A stand-in for Google, for tests and for trying the app with signing in on one's own machine. It
// asks for no password: whoever opens its page picks one of three made-up people.
//   node test/google.ts [PORT]        then start the app with GOOGLE_STAND_IN=http://localhost:PORT,
//   GOOGLE_CLIENT_ID=trial GOOGLE_CLIENT_SECRET=trial ADDRESS=http://localhost:4600 INVITED=ann@example.com
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const PEOPLE: Record<string, Record<string, unknown>> = {
  ann: { sub: "1001", name: "Ann", email: "Ann@Example.com", email_verified: true },
  ben: { sub: "1002", name: "Ben", email: "ben@example.com", email_verified: true },
  // Says he is Ann, but Google hasn't checked it.
  carl: { sub: "1003", name: "Carl", email: "ann@example.com", email_verified: false },
};

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function idToken(claims: Record<string, unknown>) {
  const text = `${encode({ alg: "RS256", kid: "one" })}.${encode(claims)}`;
  return `${text}.${sign("sha256", Buffer.from(text), privateKey).toString("base64url")}`;
}

async function form(req: IncomingMessage) {
  let text = "";
  for await (const chunk of req.setEncoding("utf8")) text += chunk;
  return new URLSearchParams(text);
}

/** `change` alters what a token says of someone, to try what the app does with a wrong one. */
export function fakeGoogle({ secret = "trial", change = (claims: Record<string, unknown>) => claims } = {}): Server {
  const codes = new Map<string, { person: string; asked: URLSearchParams }>();

  function allow(asked: URLSearchParams) {
    const code = randomUUID(), back = new URL(asked.get("redirect_uri")!);
    codes.set(code, { person: asked.get("person")!, asked });
    back.search = String(new URLSearchParams({ code, state: asked.get("state")! }));
    return back.href;
  }

  async function token(req: IncomingMessage, issuer: string) {
    const sent = await form(req), found = codes.get(sent.get("code") ?? "");
    codes.delete(sent.get("code") ?? "");
    const challenge = createHash("sha256").update(sent.get("code_verifier") ?? "").digest("base64url");
    if (!found || sent.get("client_secret") !== secret || challenge !== found.asked.get("code_challenge") || sent.get("redirect_uri") !== found.asked.get("redirect_uri")) return null;
    const now = Math.floor(Date.now() / 1000);
    const claims = change({ iss: issuer, aud: found.asked.get("client_id"), iat: now, exp: now + 300, nonce: found.asked.get("nonce"), ...PEOPLE[found.person] });
    return { access_token: "unused", token_type: "Bearer", expires_in: 300, id_token: idToken(claims) };
  }

  return createServer((req, res) => {
    const issuer = `http://${req.headers.host}`, url = new URL(req.url!, issuer);
    const json = (value: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (url.pathname === "/.well-known/openid-configuration") {
      json({ issuer, authorization_endpoint: `${issuer}/pick`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`, response_types_supported: ["code"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"], code_challenge_methods_supported: ["S256"] });
    } else if (url.pathname === "/keys") json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "one", alg: "RS256", use: "sig" }] });
    else if (url.pathname === "/pick") {
      const links = Object.keys(PEOPLE).map((person) => `<p><a href="/allow${url.search.replaceAll('"', "")}&person=${person}">${person}</a></p>`);
      res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>A stand-in for Google</title><h1>Who are you?</h1>${links.join("")}`);
    } else if (url.pathname === "/allow") res.writeHead(303, { location: allow(url.searchParams) }).end();
    else if (url.pathname === "/token") void token(req, issuer).then((given) => (given ? json(given) : json({ error: "invalid_grant" }, 400)));
    else json({ error: "not found" }, 404);
  });
}

/** Starts a server and gives its address. */
export async function listen(server: Server, port = 0): Promise<string> {
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

if (import.meta.main) console.log(`A stand-in for Google is at ${await listen(fakeGoogle(), Number(process.argv[2] ?? 4700))}`);
