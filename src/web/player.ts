/** Steps through the table's rows by itself, until stopped. */
export function makePlayer(button: HTMLElement, step: () => void) {
  const EACH = 3000;
  let timer: number | undefined;

  function play(on: boolean) {
    clearInterval(timer);
    timer = on ? window.setInterval(step, EACH) : undefined;
    button.textContent = on ? "❚❚ Stop" : "▶ Play";
  }
  button.onclick = () => play(timer === undefined);

  return { stop: () => play(false) };
}
