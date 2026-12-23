// The owner's page of whom they have invited, /invited. For everybody else there is no such page.
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { html } from "hono/html";
import { MOST_INVITED, type Invited, type InvitedList } from "./invited.ts";
import { Refused } from "./refused.ts";
import type { Sessions } from "./sessions.ts";
import { TICKET_SECONDS } from "./ticket.ts";
import { sessionToken, type whoAsks } from "./who.ts";

const dayText = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const line = ({ hash, name, added, works }: Invited) => html`<tr>
      <td class="text">${name}</td><td class="text">${dayText(added)}${works ? "" : ", no longer works: remove it and invite them again"}</td>
      <td><form method="post" action="/invited/remove"><input type="hidden" name="entry" value="${hash}"><button aria-label="Remove ${name}">Remove</button></form></td>
    </tr>`;

/** What was typed in, and why it wasn't taken. */
interface Typed { address: string; name: string; error: string }

const invitedPage = (all: readonly Invited[], { address, name, error }: Typed = { address: "", name: "", error: "" }) => html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Stock Desk · Invited people</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css">
</head>
<body class="help">
<main>
  <a class="brand" href="/"><img src="/logo.svg" alt="" width="24" height="24">Stock Desk</a>
  <h1>Invited people</h1>
  <p>Only you can open this page. Whoever is on the list can sign in with Google; nobody is told, so send them the link yourself.</p>
  ${all.length ? html`<table style="width: auto">
    <tr><th class="text">Name</th><th class="text">Invited</th><th></th></tr>
    ${all.map(line)}
  </table>` : html`<p>Nobody yet besides you.</p>`}
  <h2>Invite somebody</h2>
  ${error ? html`<p role="alert"><b>${error}</b></p>` : ""}
  <form method="post" action="/invited/add">
    <p><label>Address of their Google account<br><input name="address" type="email" required maxlength="254" autocomplete="off" value="${address}"></label></p>
    <p><label>Name, for you to know who it is<br><input name="name" required maxlength="40" autocomplete="off" value="${name}"></label></p>
    <p><button>Invite</button></p>
  </form>
  <p>The address itself isn't kept, so it can't be shown here: only the name you type, and a mark by which the address is known again when they sign in. ${MOST_INVITED} people at most.</p>
  <p>Removing somebody signs them out everywhere at once and ends the messages to their devices. Prices and charts can stay open to them for up to ${TICKET_SECONDS / 60} minutes more. What they kept, such as lists and notes, stays in the database, and is there again if you invite them again.</p>
</main>
</body>
</html>`;

/** What a form sent in this field; "" for a file or nothing. */
const field = (form: Record<string, unknown>, name: string) => (typeof form[name] === "string" ? form[name] : "");

export function invitedRoutes(list: InvitedList, sessions: Pick<Sessions, "find">, { byAddress }: Pick<ReturnType<typeof whoAsks>, "byAddress">) {
  const app = new Hono(), small = bodyLimit({ maxSize: 4096 });
  const show = async (c: Context, status: 200 | 400 = 200, typed?: Typed) => c.html(invitedPage(await list.all(), typed), status, { "cache-control": "no-store" });
  /** Asked from the database each time. */
  const isOwner = async (c: Context) => Boolean((await sessions.find(sessionToken(c)))?.isOwner);

  app.get("/invited", byAddress, async (c) => (await isOwner(c) ? show(c) : c.notFound()));
  app.post("/invited/add", byAddress, small, async (c) => {
    if (!await isOwner(c)) return c.notFound();
    const form = await c.req.parseBody(), address = field(form, "address"), name = field(form, "name");
    try {
      await list.add(address, name);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return show(c, 400, { address, name, error: error.message });
    }
    return c.redirect("/invited", 303);
  });
  app.post("/invited/remove", byAddress, small, async (c) => {
    if (!await isOwner(c)) return c.notFound();
    await list.remove(field(await c.req.parseBody(), "entry"));
    return c.redirect("/invited", 303);
  });
  return app;
}
