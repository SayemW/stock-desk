import { el } from "./format.ts";
import { own } from "./keep.ts";
import type { Panel } from "./panels.ts";

export function notesPanel(pause: () => void): Panel {
  // Keep failed writes available when switching stocks during this session.
  const drafts = new Map<string, string>();
  const warning = "Not saved. Copy your note before reloading or closing this tab.";
  return {
    id: "notes",
    title: "Notes",
    symbolOnly: true,
    render(root, { symbol }) {
      const key = `stock-desk:notes:${symbol}`;
      const editor = el("textarea", "", {
        "aria-label": `Notes for ${symbol}`,
        placeholder: "What are you watching for?",
        rows: "10",
      });
      const status = el("p", "Autosaves in this browser only.", { role: "status" });
      root.append(editor, status);
      try {
        editor.value = drafts.get(symbol) ?? own.getItem(key) ?? "";
        if (drafts.has(symbol)) status.textContent = warning;
      } catch {
        editor.disabled = true;
        status.textContent = "Couldn't read notes in this browser.";
        return;
      }
      editor.onfocus = pause;
      editor.oninput = () => {
        try {
          if (editor.value) own.setItem(key, editor.value);
          else own.removeItem(key);
          drafts.delete(symbol);
          status.textContent = editor.value ? "Saved in this browser only." : "Note cleared.";
        } catch {
          drafts.set(symbol, editor.value);
          status.textContent = warning;
        }
      };
    },
  };
}
