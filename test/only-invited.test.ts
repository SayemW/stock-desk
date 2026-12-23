// The list of the invited is the only lock on who gets in at the host: Google lets anybody with an
// account through. So here is everybody who has to stay outside, with WHO left unset as it is there.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { makeApp, type Env } from "../src/functions/app.ts";
import { testD1 } from "./d1.ts";
import { fakeGoogle, listen } from "./google.ts";

const DESK = "http://localhost:4600";
let person: Record<string, unknown> = {};
const google = fakeGoogle({ change: (given) => ({ ...given, ...person }) });
after(() => { google.closeAllConnections(); google.close(); });
const issuer = await listen(google);

function open(settings: Partial<Env> = {}) {
  const { d1, sqlite } = testD1();
  const page = (address: string | URL) => new Response(new URL(address).pathname === "/index.html" ? "the app" : "please sign in");
  const { app, bySession, byTicket } = makeApp({ DB: d1, PAST: testD1({ folder: "migrations-past" }).d1, ASSETS: { fetch: async (address) => page(address) }, NIGHT: { fetch: async () => new Response("prices") }, GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: DESK, GOOGLE_STAND_IN: issuer, INVITED: "ann.lee@example.com", ...settings });
  app.get("/file", byTicket, (c) => c.text("prices"));
  app.get("/mine", bySession, (c) => c.text("lists"));
  const kept = () => ["people", "sessions"].map((t) => Number(sqlite.prepare(`SELECT count(*) n FROM ${t}`).get()!.n));

  /** Signs in as somebody Google says this of; where it leads, and what the browser may see after it. */
  async function signIn(claims: Record<string, unknown>) {
    person = { sub: "2001", name: "Somebody", email_verified: true, ...claims };
    const jar = new Map<string, string>();
    const ask = async (path: string) => {
      const res = await app.request(new URL(path, DESK).href, { headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
      for (const line of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
        jar.set(name!, value!);
      }
      return res;
    };
    const pick = (await ask("/auth/start")).headers.get("location")!;
    const back = await fetch(`${pick.replace("/pick?", "/allow?")}&person=ann`, { redirect: "manual" });
    const to = (await ask(back.headers.get("location")!)).headers.get("location");
    return { to, start: await (await ask("/")).text(), file: (await ask("/file")).status, mine: (await ask("/mine")).status };
  }
  return { signIn, kept };
}

const OUTSIDE = { to: "/?sign-in=notInvited", start: "please sign in", file: 401, mine: 401 };
const INSIDE = { to: "/", start: "the app", file: 200, mine: 200 };

test("with WHO unset, only the invited address gets in, and of others nothing is kept", async () => {
  const { signIn, kept } = open();
  const others: Record<string, unknown>[] = [
    { email: "ben@example.com" },
    // Addresses that look like the invited one, and are other accounts wherever dots or a tag count.
    ...["annlee@example.com", "a.nn.lee@example.com", "ann.lee+desk@example.com", "ann.lee@example.com.", "ann.lee@example.co", "ann.lee@sub.example.com", "xann.lee@example.com", "ann.lee@example.com,ben@example.com", "аnn.lee@example.com"].map((email) => ({ email })),
    // The right address, but Google doesn't say that it's theirs.
    ...[false, "true", 1, null, undefined].map((email_verified) => ({ email: "ann.lee@example.com", email_verified })),
    { email: undefined }, { email: "" }, { email: null }, { email: ["ann.lee@example.com"] },
    // The address anywhere else than in its place.
    { email: "ben@example.com", name: "ann.lee@example.com", preferred_username: "ann.lee@example.com" },
  ];
  for (const claims of others) assert.deepEqual(await signIn(claims), OUTSIDE, JSON.stringify(claims));
  assert.deepEqual(kept(), [0, 0]);
  assert.deepEqual(await signIn({ email: "ann.lee@example.com" }), INSIDE);
  assert.deepEqual(kept(), [1, 1]);
});

test("capitals make no second address: it's the same account at Google", async () => {
  assert.deepEqual(await open().signIn({ email: "Ann.Lee@Example.com" }), INSIDE);
  assert.deepEqual(await open({ INVITED: " ANN.LEE@example.com " }).signIn({ email: "ann.lee@example.com" }), INSIDE);
  assert.deepEqual(await open().signIn({ email: "ANNLEE@example.com" }), OUTSIDE);
});

test("a WHO that is empty is the same as none, and without a list nothing starts", async () => {
  for (const WHO of ["", " ", "invited"]) assert.deepEqual(await open({ WHO }).signIn({ email: "ben@example.com" }), OUTSIDE, JSON.stringify(WHO));
  for (const INVITED of [undefined, "", " , "]) assert.throws(() => open({ INVITED }), /INVITED is empty/);
  for (const WHO of ["Anyone", "all", "true"]) assert.throws(() => open({ WHO }), /WHO has to be/);
});
