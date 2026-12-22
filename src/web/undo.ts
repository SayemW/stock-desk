import { el } from "./format.ts";

export function undo(text: string, restore: () => void, commit?: () => void) {
  const notice = el("div", text + " ", { role: "status" });
  notice.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:99;padding:8px;background:var(--panel);border:1px solid var(--line)";
  const back = el("button", "Undo");
  function finish() {
    clearTimeout(timer);
    window.removeEventListener("pagehide", finish);
    notice.remove();
    commit?.();
  }
  const timer = setTimeout(finish, 8000);
  window.addEventListener("pagehide", finish);
  back.onclick = () => { commit = undefined; finish(); restore(); };
  notice.append(back);
  document.body.append(notice);
}
