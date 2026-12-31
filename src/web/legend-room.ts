// Where the line over the chart may stand: beside the block and the tools as wide as they are, which goes by the fonts and by what is folded away.
export function makeLegendRoom() {
  const side = document.querySelector<HTMLElement>("#chartside")!, block = document.querySelector<HTMLElement>("#block")!, tools = document.querySelector<HTMLElement>("#charttools")!;
  const sizes = new ResizeObserver(() => {
    side.style.setProperty("--block", `${block.offsetLeft + block.offsetWidth}px`);
    side.style.setProperty("--high", `${block.offsetHeight}px`);
    side.style.setProperty("--tools", `${tools.offsetWidth}px`);
  });
  sizes.observe(block);
  sizes.observe(tools);
}
