// A bug report: only the text and the details shown in this dialog go out, on an explicit click. The website and the
// Mac and Windows apps send it, without an account; elsewhere, and where that fails, GitHub's own form takes it.
import type { Frame } from "./arrangement.ts";
import type { AppBridge } from "../shared/app-update.ts";
import { faultOf, LABEL, type Report } from "../shared/report.ts";
import { el } from "./format.ts";

/** What came of sending it: null once GitHub has taken it, else why not. */
type Send = (report: Report) => Promise<string | null>;

export interface View {
  symbol: string;
  frame: Frame;
  day: string | null;
  online: boolean;
  error: unknown;
}

/** The page before signing in has none of it. */
type Place = View | "sign-in";

// Never use a stack, URL, message or even a custom error name.
function category(error: unknown) {
  if (error === undefined) return "";
  if (error instanceof TypeError) return "TypeError";
  if (error instanceof RangeError) return "RangeError";
  if (error instanceof SyntaxError) return "SyntaxError";
  if (error instanceof ReferenceError) return "ReferenceError";
  return "Page error";
}

function browser() {
  const ua = navigator.userAgent;
  const match = /(?:Edg|Firefox|FxiOS)\/\d+/.exec(ua) ?? /(?:Chrome|CriOS)\/\d+/.exec(ua);
  if (match) return match[0];
  return ua.includes("Safari/") ? "Safari" : "Other browser";
}

function describe(view: Place, app: string | null) {
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;
  const revision = meta("revision");
  const build = revision ? "Commit " + revision : "Build " + (meta("build") || "unknown");
  const size = innerWidth + " × " + innerHeight;
  if (view === "sign-in") return ["Sign-in page", browser(), size].join(" · ");
  const { symbol, frame, day, online } = view;
  const mode = app ?? (matchMedia("(display-mode: standalone)").matches ? "App" : online ? "Online" : "Home");
  const period = typeof frame === "number" ? frame + " min" : { D: "Days", W: "Weeks", M: "Months" }[frame];
  const stock = /^\^?[A-Z0-9.-]{1,15}$/.test(symbol) ? symbol : "No stock";
  return [stock, period, "Data " + (day || "unknown")].join(" · ") + "\n" +
    [mode, browser(), size].join(" · ") + "\n" + build;
}

const form = "https://github.com/SayemW/stock-desk/issues/new?template=bug.yml";
const LIST = "https://github.com/SayemW/stock-desk/issues?q=" + encodeURIComponent(`label:"${LABEL}"`);
const MAX = 7500;

export function bugLink(observed: string, expected: string, details: string, error: unknown) {
  const title = observed.trim().split("\n")[0]!.slice(0, 80);
  const link = (environment: string) => form + "&" + new URLSearchParams({ title, observed, expected, environment });
  const kind = category(error);
  const full = kind ? details + "\nLast error: " + kind : details;
  const shown = link(full).length <= MAX ? full : details;
  const url = link(shown);
  // For longer reports leave the entire draft available for copying, never send a partial report.
  return { shown, url: url.length <= MAX ? url : null };
}

const DIDNT = "Your text is still here.";

/** To the website's own host. */
const toHost: Send = async (report) => {
  try {
    const response = await fetch("/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report), signal: AbortSignal.timeout(30_000) });
    if (response.ok) return null;
    const { error } = await response.json().catch(() => ({})) as { error?: string };
    return error ?? "That didn't work. Please try again.";
  } catch {
    return "No answer. Is there a connection?";
  }
};

/** How a report is sent from here, and what the app calls itself; no `send` where only GitHub's form is left. */
async function wayOut(view: Place): Promise<{ send: Send | null; app: string | null }> {
  const app = (window as { stockDeskApp?: AppBridge }).stockDeskApp;
  if (!app) return { send: view === "sign-in" || view.online ? toHost : null, app: null };
  const about = await app.reports();
  return { send: about.open ? app.report : null, app: about.name };
}

function field(parent: HTMLElement, label: string, rows: number) {
  const box = el("label", label);
  const area = el("textarea", "", { rows: String(rows) });
  box.append(area);
  parent.append(box);
  return area;
}

function makeDialog() {
  const dialog = el("dialog", "", { id: "bug-dialog", "aria-labelledby": "bug-heading" });
  // Load the dialog styles only when the reporter is first opened.
  document.head.append(el("style", `
#bug-dialog { width: min(430px, 96vw); border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); }
#bug-dialog::backdrop { background: #151d243d; }
#bug-dialog h2 { margin: 0; font-size: 17px; }
#bug-dialog label { display: block; font-weight: 600; margin-top: 12px; }
#bug-dialog textarea { display: block; box-sizing: border-box; width: 100%; margin-top: 4px; padding: 6px; resize: vertical; font: inherit; font-weight: 400; color: inherit; background: var(--bg); border: 1px solid var(--line); }
#bug-dialog small { display: block; white-space: pre-line; color: var(--dim); margin-top: 12px; font-size: 12px; }
#bug-dialog footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
#bug-dialog footer > a { margin-right: auto; font-size: 12px; color: var(--dim); }
#bug-dialog .review, #bug-dialog .send { padding: 4px 10px; border-radius: 4px; color: white; background: var(--accent); text-decoration: none; }
#bug-dialog .send:disabled { opacity: .6; }
#bug-dialog [hidden] { display: none; }
`));
  const intro = el("p");
  dialog.append(el("h2", "Report a bug", { id: "bug-heading" }), intro);
  const observed = field(dialog, "What went wrong?", 3);
  observed.required = true;
  const expected = field(dialog, "What did you expect?", 2);
  const details = el("small"), notice = el("p", "", { role: "status" });
  const footer = el("footer"), close = el("button", "Close"), clear = el("button", "Clear");
  const next = el("button", "Review on GitHub ↗", { class: "review" }), send = el("button", "Send", { class: "send" });
  const instead = el("a", "Open it on GitHub instead", { href: form, target: "_blank", rel: "noopener noreferrer" });
  footer.append(instead, clear, close, next, send);
  dialog.append(details, notice, footer);
  document.body.append(dialog);
  close.onclick = () => dialog.close();
  clear.onclick = () => {
    observed.value = expected.value = "";
    observed.focus();
    dialog.dispatchEvent(new Event("input"));
  };
  return { dialog, intro, observed, expected, details, notice, next, send, instead, clear };
}

type Dialog = ReturnType<typeof makeDialog>;

/** The button "Send". While it's under way nothing can be changed, and the text goes only once it has arrived. */
function sending({ dialog, observed, expected, notice, send, clear }: Dialog, go: () => Promise<string | null>) {
  return async () => {
    const parts = [observed, expected, send, clear], busy = (is: boolean) => { for (const part of parts) part.disabled = is; };
    busy(true);
    notice.textContent = "Sending";
    const failed = await go().catch(() => "That didn't work. Please try again.");
    busy(false);
    if (failed === null) {
      observed.value = expected.value = "";
      dialog.dispatchEvent(new Event("input"));
      notice.replaceChildren("Sent, thank you. It will be read, and shows up in a few minutes among ", el("a", "the reports on GitHub", { href: LIST, target: "_blank", rel: "noopener noreferrer" }), ".");
    } else {
      notice.textContent = `${failed} ${DIDNT}`;
      send.textContent = "Try again";
    }
  };
}

const PUBLIC = "Reports are public. Omit names, addresses, links and private data.";

function show(made: Dialog, view: Place, { send, app }: Awaited<ReturnType<typeof wayOut>>) {
  const { dialog, observed, expected, details, notice, next, instead } = made;
  made.intro.textContent = send ? `${PUBLIC} What you write and the details below go to GitHub, for everybody to read. You need no account.`
    : `${PUBLIC} GitHub receives the text when you open the form. Review it there before submitting.`;
  next.hidden = send !== null;
  made.send.hidden = instead.hidden = send === null;
  const refresh = () => {
    const wrong = faultOf({ observed: observed.value, expected: expected.value }, location.hostname), empty = !observed.value.trim();
    const { shown, url } = bugLink(observed.value, expected.value, describe(view, app), view === "sign-in" ? undefined : view.error);
    details.textContent = "Included with your report\n" + shown;
    observed.setCustomValidity(empty ? "Describe what went wrong." : "");
    made.send.textContent = "Send";
    const long = "Too long for a link. Copy both answers and the details into the blank GitHub form.";
    const about = send ? "" : url ? "GitHub account required. Draft stays here until cleared or the page reloads." : long;
    notice.textContent = (!empty && wrong) || about;
    // Only the explicit click hands anything out.
    const may = () => observed.reportValidity() && !wrong;
    next.onclick = () => { if (may()) window.open(url ?? form, "_blank", "noopener,noreferrer"); };
    instead.href = !wrong && url ? url : form;
    const go = sending(made, () => send!({ observed: observed.value, expected: expected.value, details: shown }));
    made.send.onclick = () => { if (may()) void go(); };
  };
  dialog.oninput = refresh;
  refresh();
  dialog.showModal();
  observed.focus();
}

// Reuse the dialog so closing it or returning from GitHub keeps both answers in this page.
let made: Dialog | undefined;
export async function reportBug(view: Place) {
  const way = await wayOut(view);
  if (!made?.dialog.open) show((made ??= makeDialog()), view, way);
}
