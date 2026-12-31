// Which rows of a long table are in view: only those are drawn, with room above and below in place of the rest.

export const HEIGHT = 25;
export const BUFFER = 6;

export function rowWindow(top: number, height: number, length: number) {
  const start = Math.min(length, Math.max(0, Math.floor(top / HEIGHT)));
  const end = Math.min(length, Math.ceil((top + Math.max(0, height)) / HEIGHT));
  return { start, end };
}

export function spacer(body: HTMLTableSectionElement, count: number) {
  if (!count) return;
  const tr = body.insertRow();
  tr.setAttribute("aria-hidden", "true");
  tr.style.height = count * HEIGHT + "px";
}
