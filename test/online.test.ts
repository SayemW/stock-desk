import assert from "node:assert/strict";
import { test } from "node:test";
import { readOnline, ruleOf } from "../src/server/online.ts";

const ALL = { GOOGLE_CLIENT_ID: "the-id", GOOGLE_CLIENT_SECRET: "the-secret", ADDRESS: "https://desk.example.com", INVITED: "Ann@Example.com, ben@example.com" };

test("without any setting there is no signing in; with all of them there is", () => {
  assert.equal(readOnline({}), null);
  assert.equal(readOnline({ ADDRESS: " ", HOST: "0.0.0.0" }), null);
  const online = readOnline(ALL)!;
  assert.deepEqual([online.who, online.address, [...online.invited]], ["invited", "https://desk.example.com", ["ann@example.com", "ben@example.com"]]);
  assert.equal(readOnline({ ...ALL, WHO: "anyone", INVITED: "" })!.who, "anyone");
  assert.equal(readOnline({ ...ALL, ADDRESS: "https://localhost", GOOGLE_STAND_IN: "http://localhost:4700" })!.issuer, "http://localhost:4700");
});

test("settings that don't add up stop the app, and what it says holds no value", () => {
  const wrong: Record<string, string>[] = [
    { ...ALL, GOOGLE_CLIENT_ID: "" }, { ...ALL, GOOGLE_CLIENT_SECRET: "" }, { ...ALL, ADDRESS: "" },
    { WHO: "anyone" }, { INVITED: "ann@example.com" }, { ADDRESS: "https://desk.example.com" },
    { ...ALL, WHO: "everyone" }, { ...ALL, WHO: "Invited!" }, { ...ALL, INVITED: " , " },
    { ...ALL, ADDRESS: "http://desk.example.com" }, { ...ALL, ADDRESS: "desk.example.com" }, { ...ALL, ADDRESS: "https://desk.example.com/app" },
    { ...ALL, ADDRESS: "http://localhost:4600", GOOGLE_STAND_IN: "http://example.com" }, { ...ALL, GOOGLE_STAND_IN: "http://localhost:4700" },
  ];
  for (const env of wrong) {
    assert.throws(() => readOnline(env), (error: Error) => {
      for (const value of ["the-id", "the-secret", "@", "everyone"]) assert.ok(!error.message.includes(value), error.message);
      return true;
    }, JSON.stringify(env));
  }
});

test("the rule of who is invited changes with the list, not with its order or letters", () => {
  const rule = (change: Record<string, string>) => ruleOf(readOnline({ ...ALL, ...change })!);
  assert.equal(rule({ INVITED: "BEN@example.com,ann@example.com" }), rule({}));
  assert.notEqual(rule({ INVITED: "ann@example.com" }), rule({}));
  assert.notEqual(rule({ WHO: "anyone" }), rule({}));
  assert.notEqual(rule({ GOOGLE_CLIENT_SECRET: "another" }), rule({}));
});
