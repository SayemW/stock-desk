// How far apart two colours are to the eye, also to eyes that don't see all of them.
type Three = [number, number, number];

/** What is seen without the red, the green or the blue cones: Machado, Oliveira and Fernandes 2009, on linear light. */
const EYES: Record<string, [Three, Three, Three]> = {
  usual: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  "no red": [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  "no green": [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  "no blue": [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
export const EYE_NAMES = Object.keys(EYES);

const linear = (color: string): Three => [1, 3, 5].map((at) => {
  const value = parseInt(color.slice(at, at + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}) as Three;

const times = (rows: [Three, Three, Three], [a, b, c]: Three) => rows.map(([x, y, z]) => x * a + y * b + z * c) as Three;

/** Björn Ottosson's OKLab, in which equal distances look about equally large. */
function oklab(light: Three): Three {
  const cones = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], light);
  return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.4072456426, -0.4331506068]].map((row) => row as Three) as [Three, Three, Three], cones.map(Math.cbrt) as Three);
}

/** 0 for the same colour, 100 from black to white. */
export function distance(a: string, b: string, eye: string): number {
  const seen = (color: string) => oklab(times(EYES[eye]!, linear(color)).map((v) => Math.min(1, Math.max(0, v))) as Three);
  const other = seen(b);
  return 100 * Math.hypot(...seen(a).map((v, i) => v - other[i]!));
}

/** From 1 to 21, as the web's accessibility guidelines count it. */
export function contrast(a: string, b: string): number {
  const [low, high] = [a, b].map((color) => { const [r, g, blue] = linear(color); return 0.2126 * r + 0.7152 * g + 0.0722 * blue; }).sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
