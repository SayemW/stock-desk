import { el } from "./format.ts";

// The pickers own loading and selection. Keep the tree in sync even when the editor changes a folder.
export function makeTree(root: HTMLElement, lists: HTMLSelectElement, reports: HTMLSelectElement) {
  const search = el("input", "", { type: "search", placeholder: "Find lists, screens…", "aria-label": "Filter lists, screens and reports" });
  const content = el("div");
  root.append(search, content);
  lists.hidden = reports.hidden = true;
  const activeList = el("strong");
  activeList.style.cssText = "max-width: 14ch; overflow: hidden; white-space: nowrap; text-overflow: ellipsis";
  lists.before(activeList);
  const folded = new Set<string>();
  function draw() {
    const query = search.value.trim().toLowerCase();
    content.replaceChildren();
    activeList.title = activeList.textContent = lists.selectedOptions[0]?.text ?? "";
    function section(title: string, options: HTMLOptionElement[], folder = "") {
      const matches = options.filter(o => o.value && (title + " " + o.text).toLowerCase().includes(query));
      if (!matches.length) return;
      const group = el("details");
      const key = folder + ":" + title;
      group.open = !!query || !folded.has(key);
      const summary = el("summary", title);
      summary.onclick = () => {
        if (query) return;
        if (group.open) folded.add(key);
        else folded.delete(key);
      };
      group.append(summary);
      for (const option of matches) {
        const picker = option.closest("select")!;
        const button = el("button", option.text, { title: option.text });
        if (option.selected && (picker === reports || !reports.value)) button.setAttribute("aria-current", "true");
        button.disabled = picker.disabled;
        button.onclick = () => {
          picker.value = option.value;
          picker.dispatchEvent(new Event("change"));
          draw();
          // Drawing again replaced the button that was pressed.
          content.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
        };
        group.append(button);
      }
      content.append(group);
    }
    const others = [...reports.querySelectorAll<HTMLOptionElement>(":scope > option")];
    section("Lists", [...lists.options, ...others.filter((o) => "asList" in o.dataset)]);
    for (const folder of reports.querySelectorAll("optgroup[data-screens]")) {
      section("Screens · " + folder.getAttribute("label"), [...folder.querySelectorAll("option")], "screen");
    }
    section("Reports", others.filter((o) => !("asList" in o.dataset)));
    if (!content.childElementCount) content.append(el("small", "No matches"));
  }
  const observer = new MutationObserver(draw);
  for (const picker of [lists, reports]) {
    observer.observe(picker, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    picker.addEventListener("change", draw);
  }
  search.oninput = draw;
  draw();
}
