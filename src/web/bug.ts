// GitHub receives only the text and the details shown in this dialog, on an explicit click.
import type { Frame } from "./arrangement.ts";
import { el } from "./format.ts";

interface View {
  symbol: string;
  frame: Frame;
  day: string | null;
  online: boolean;
  error: unknown;
}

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

function describe({ symbol, frame, day, online }: View) {
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;
  const revision = meta("revision");
  const build = revision ? "Commit " + revision : "Build " + (meta("build") || "unknown");
  const mode = matchMedia("(display-mode: standalone)").matches ? "App" : online ? "Online" : "Home";
  const period = typeof frame === "number" ? frame + " min" : { D: "Days", W: "Weeks", M: "Months" }[frame];
  const stock = /^\^?[A-Z0-9.-]{1,15}$/.test(symbol) ? symbol : "No stock";
  return [stock, period, "Data " + (day || "unknown")].join(" · ") + "\n" +
    [mode, browser(), innerWidth + " × " + innerHeight].join(" · ") + "\n" + build;
}

const form = "https://github.com/SayemW/stock-desk/issues/new?template=bug.yml";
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
#bug-dialog textarea { display: block; width: 100%; margin-top: 4px; padding: 6px; resize: vertical; font: inherit; font-weight: 400; color: inherit; background: var(--bg); border: 1px solid var(--line); }
#bug-dialog small { display: block; white-space: pre-line; color: var(--dim); margin-top: 12px; font-size: 12px; }
#bug-dialog footer { display: flex; justify-content: flex-end; gap: 8px; }
#bug-dialog .review { padding: 4px 10px; border-radius: 4px; color: white; background: var(--accent); text-decoration: none; }
`));
  dialog.append(el("h2", "Report a bug", { id: "bug-heading" }),
    el("p", "Reports are public. Omit names, addresses, links and private data. GitHub receives the text when you open the form. Review it there before submitting."));
  const observed = field(dialog, "What went wrong?", 3);
  observed.required = true;
  const expected = field(dialog, "What did you expect?", 2);
  const details = el("small"), notice = el("p", "", { role: "status" });
  const footer = el("footer"), close = el("button", "Close"), clear = el("button", "Clear");
  const next = el("button", "Review on GitHub ↗", { class: "review" });
  footer.append(clear, close, next);
  dialog.append(details, notice, footer);
  document.body.append(dialog);
  close.onclick = () => dialog.close();
  clear.onclick = () => {
    observed.value = expected.value = "";
    observed.focus();
    dialog.dispatchEvent(new Event("input"));
  };
  return (view: View) => {
    const refresh = () => {
      const text = observed.value + "\n" + expected.value;
      const blocked = /https?:\/\/|\S+@\S+/i.test(text) || text.toLowerCase().includes(location.hostname.toLowerCase());
      const { shown, url } = bugLink(observed.value, expected.value, describe(view), view.error);
      details.textContent = "Included with your report\n" + shown;
      notice.textContent = blocked ? "Remove addresses and links before continuing." :
        url ? "GitHub account required. Draft stays here until cleared or the page reloads." : "Too long for a link. Copy both answers and the details into the blank GitHub form.";
      observed.setCustomValidity(observed.value.trim() ? "" : "Describe what went wrong.");
      // Only the explicit button click hands the URL to the browser.
      next.onclick = () => {
        if (observed.reportValidity() && !blocked) window.open(url ?? form, "_blank", "noopener,noreferrer");
      };
    };
    dialog.oninput = refresh;
    refresh();
    dialog.showModal();
    observed.focus();
  };
}

// Reuse the dialog so closing it or returning from GitHub keeps both answers in this page.
let show: ReturnType<typeof makeDialog> | undefined;
export function reportBug(view: View) {
  (show ??= makeDialog())(view);
}
