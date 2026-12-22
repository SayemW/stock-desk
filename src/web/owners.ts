import { api } from "./api.ts";
import { el } from "./format.ts";
import type { Panel } from "./panels.ts";

interface Count {
  day: string;
  funds: number | null;
  coverage: number;
}

export const ownersPanel: Panel = {
  id: "owners",
  title: "Owners",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (symbol.startsWith("^")) {
      root.append(el("p", "Fund holdings are available for stocks only."));
      return;
    }
    root.append(el("p", "Checking saved fund filings…"));
    try {
      const counts = await api<Count[]>(`owners/${encodeURIComponent(symbol)}`);
      root.replaceChildren(el("h3", "Funds holding shares"));
      if (counts.length) {
        const table = el("table");
        const head = table.createTHead().insertRow();
        head.append(el("th", "As of", { class: "text" }), el("th", "Held"), el("th", "All funds"));
        const body = table.createTBody();
        for (const { day, funds, coverage } of counts) {
          body.insertRow().append(el("td", day, { class: "text" }),
            el("td", funds?.toLocaleString() ?? "—"), el("td", coverage.toLocaleString()));
        }
        root.append(table, el("p", "Held counts funds reporting long positions in this stock. All funds includes every identified fund reporting for that date."));
        if (counts.some(c => c.funds === null)) root.append(el("p", "— means no reliable match. The number of owners is unknown."));
      } else {
        root.append(el("p", "No quarters imported yet."));
      }
      root.append(el("p", "Partial coverage. Other reporting dates, late filings, missing fund IDs and unclear ticker matches are excluded."));
      const help = el("details");
      help.open = !counts.length;
      const instructions = el("p");
      instructions.append("Run ", el("code", "npm run owners"), " in the project folder for four quarters (about 1.2 GB on first use). Reopen this panel after import.");
      help.append(el("summary", "Import or update"), instructions);
      root.append(help, el("p", "Source: SEC Form N-PORT"), el("a", "Public data mirror", {
        href: "https://huggingface.co/datasets/trader298/sec-nport", target: "_blank", rel: "noopener noreferrer",
      }));
    } catch {
      root.replaceChildren(el("p", "Couldn't read the local fund data. Reopen Owners to retry."));
    }
  },
};
