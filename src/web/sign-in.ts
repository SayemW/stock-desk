// The page before signing in: why someone is here, if there's a reason, and the way to Google.
import { MESSAGES } from "../shared/sign-in-messages.ts";
import { reportBug } from "./bug.ts";
import { ENDED, forgetFiles, goSignIn } from "./place.ts";

const url = new URL(location.href), why = url.searchParams.get("sign-in");
const said = document.querySelector("[role=status]")!;
if (why !== null) {
  if (Object.hasOwn(MESSAGES, why)) said.textContent = MESSAGES[why as keyof typeof MESSAGES];
  // A reload shouldn't say it again.
  url.searchParams.delete("sign-in");
  history.replaceState(null, "", url);
} else if (sessionStorage.getItem(ENDED)) said.textContent = "You're no longer signed in. Your things are back when you sign in again.";
sessionStorage.removeItem(ENDED);
// The session may have run out while the page was closed.
void forgetFiles();

document.querySelector<HTMLAnchorElement>("#go")!.onclick = (event) => {
  // With an address of its own the server that filled in this page knows where to go on.
  if (location.pathname !== "/") return;
  event.preventDefault();
  goSignIn();
};

document.querySelector<HTMLButtonElement>("#report")!.onclick = () => void reportBug("sign-in");
