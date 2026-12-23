// Whose app it is: who may be marked, and when.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetOwner, markOwner } from "../src/functions/owner.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { readOnline } from "../src/server/online.ts";
import { testD1 } from "./d1.ts";

const NEEDED = { GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: "https://desk.example.com" };

/** One database over all changes of the settings, as at the host. */
function open() {
  const { d1, sqlite } = testD1();
  const sessions = (settings: { WHO?: string; INVITED?: string }) => sessionsIn(d1, "", { arriving: [markOwner(readOnline({ ...NEEDED, ...settings })!)], forgetting: [forgetOwner] });
  const idOf = (google: string) => String(sqlite.prepare("SELECT id FROM people WHERE google = ?").get(google)!.id);
  return { sessions, idOf, owners: () => sqlite.prepare("SELECT person FROM owner").all().map((r) => String(r.person)) };
}
const ANN = { google: "1", name: "Ann" }, BEN = { google: "2", name: "Ben" };

test("who signs in while alone invited is the owner, and stays it when others come", async () => {
  const { sessions, idOf, owners } = open();
  await sessions({ INVITED: "ann@example.com" }).begin(ANN, "");
  await sessions({ INVITED: "ann@example.com" }).begin(ANN, "");
  assert.deepEqual(owners(), [idOf("1")]);
  for (const settings of [{ INVITED: "ann@example.com,ben@example.com" }, { INVITED: "ben@example.com" }, { WHO: "anyone" }]) {
    await sessions(settings).begin(BEN, "");
    assert.deepEqual(owners(), [idOf("1")]);
  }
});

test("with several invited, or anyone, nobody becomes the owner; an account from then does once it's alone", async () => {
  const { sessions, idOf, owners } = open();
  for (const settings of [{ INVITED: "ann@example.com,ben@example.com" }, { WHO: "anyone" }, { WHO: "anyone", INVITED: "ann@example.com" }]) await sessions(settings).begin(ANN, "");
  assert.deepEqual(owners(), []);
  await sessions({ INVITED: "ann@example.com" }).begin(ANN, "");
  assert.deepEqual(owners(), [idOf("1")]);
});

test("the mark goes with the owner's account, and not with another's", async () => {
  const { sessions, idOf, owners } = open(), alone = sessions({ INVITED: "ann@example.com" });
  await alone.begin(ANN, "");
  await alone.begin(BEN, "");
  await alone.forget(idOf("2"));
  assert.deepEqual(owners(), [idOf("1")]);
  await alone.forget(idOf("1"));
  assert.deepEqual(owners(), []);
});
