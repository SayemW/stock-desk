// "Check for updates" in the desktop app: one look at a time, what it says of each outcome, and what the page may ask for.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeLook } from "../desktop/look.ts";
import { NotTaken, type Step } from "../desktop/updates.ts";
import type { AppUpdate } from "../src/shared/app-update.ts";
import { lineOf } from "../src/web/app-update.ts";

function made(looks = true) {
  let now = 0, asked = 0, end: { done(next: string | null): void; fail(error: Error): void }, step: Step;
  const look = makeLook({ version: "0.4.0", looks, now: () => now, take: (heard) => {
    asked++;
    step = heard;
    return new Promise((done, fail) => { end = { done, fail }; });
  } });
  return { look, asked: () => asked, later: (ms: number) => { now += ms; }, step: (...heard: Parameters<Step>) => step(...heard), end: () => end };
}

test("one look at a time, once a minute at most, and none once one is ready", async () => {
  const { look, asked, later, step, end } = made();
  assert.equal(look.howFar().what, "nothing yet");
  const first = look.look(), second = look.look();
  assert.equal(look.howFar().what, "looking");
  assert.equal(asked(), 1);
  end().done(null);
  await Promise.all([first, second]);
  assert.equal(look.howFar().what, "newest");
  await look.look();
  assert.equal(asked(), 1, "pressed again at once, it doesn't ask");
  later(60_000);
  const third = look.look();
  step("0.5.0", 40);
  assert.deepEqual(look.howFar(), { version: "0.4.0", looks: true, what: "getting", next: "0.5.0", percent: 40 });
  end().done("0.5.0");
  await third;
  assert.deepEqual(look.howFar(), { version: "0.4.0", looks: true, what: "ready", next: "0.5.0" });
  later(6 * 3_600_000);
  await look.look();
  assert.equal(asked(), 2);
});

test("why nothing was taken comes as one of the cases, never as an error's words", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [error, what] of [[new NotTaken("offline"), "offline"], [new NotTaken("no room"), "no room"], [new NotTaken("refused"), "refused"], [new Error("/home/someone/file"), "failed"]] as const) {
    const { look, end } = made(), going = look.look();
    end().fail(error);
    await going;
    assert.deepEqual(look.howFar(), { version: "0.4.0", looks: true, what });
  }
});

test("back on the network, 'Look again' doesn't wait for the minute to pass", async (t) => {
  t.mock.method(console, "error", () => {});
  const { look, asked, later, end } = made(), first = look.look();
  end().fail(new NotTaken("offline"));
  await first;
  await look.look();
  assert.equal(asked(), 1, "not at once either");
  later(5_000);
  const second = look.look();
  assert.equal(asked(), 2);
  end().fail(new Error("answered 500"));
  await second;
  later(5_000);
  await look.look();
  assert.equal(asked(), 2, "a server that answered isn't asked again so soon");
});

test("a package that doesn't look says its version and has no button", async () => {
  const { look, asked } = made(false);
  await look.look();
  assert.equal(asked(), 0);
  assert.deepEqual(lineOf(look.howFar()), { text: "Version 0.4.0" });
});

test("the words in the menu", () => {
  const say = (more: Partial<AppUpdate>) => { const { text, button } = lineOf({ version: "0.4.0", looks: true, what: "nothing yet", ...more }); return button ? `${text} · ${button}` : text; };
  assert.equal(say({}), "Version 0.4.0 · Check for updates");
  assert.equal(say({ what: "looking" }), "Looking for updates");
  assert.equal(say({ what: "newest" }), "Up to date, version 0.4.0");
  assert.equal(say({ what: "getting", next: "0.5.0", percent: 40 }), "Getting version 0.5.0, 40%");
  assert.equal(say({ what: "getting", next: "0.5.0", percent: 100 }), "Trying version 0.5.0");
  assert.equal(say({ what: "ready", next: "0.5.0" }), "Version 0.5.0 is ready · Restart now");
  assert.equal(say({ what: "ready" }), "A newer version is ready · Restart now");
  assert.equal(say({ what: "offline" }), "Couldn't look, no connection · Look again");
  assert.equal(say({ what: "refused", next: "0.5.0" }), "Version 0.5.0 doesn't start on this computer");
});

test("the page can say four words to the app, with nothing beside them, and hand over a bug report", () => {
  const code = readFileSync("desktop/preload.cjs", "utf8");
  assert.deepEqual([...code.matchAll(/(\w+): \(\) => ipcRenderer\.invoke\("([\w-]+)"\)/g)].map(([, name, word]) => [name, word]), [["look", "update-look"], ["restart", "update-restart"], ["howFar", "update-how-far"], ["reports", "report-open"]]);
  assert.match(code, /report: report => ipcRenderer\.invoke\("report-send", report\)/);
  assert.equal(code.match(/ipcRenderer/g)!.length, 6);
});
