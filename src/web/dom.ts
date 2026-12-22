/** An element the page always has. */
export const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** Shows which button of a group is the chosen one, by one of their data attributes. */
export function press(group: string, attribute: string, value: string) {
  for (const button of document.querySelectorAll<HTMLButtonElement>(`${group} button`)) {
    button.setAttribute("aria-pressed", String(button.dataset[attribute] === value));
  }
}
