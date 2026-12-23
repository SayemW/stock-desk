// Messages as Yahoo's stream sends them, of made-up trades.
function whole(value: number): number[] {
  const bytes: number[] = [];
  let left = value;
  do {
    const seven = left % 128;
    left = Math.floor(left / 128);
    bytes.push(seven + (left ? 128 : 0));
  } while (left);
  return bytes;
}
const small = (value: number) => [...Buffer.from(new Float32Array([value]).buffer)];

export interface Trade { name: string; price: number; change: number; at: number; /** 0 before the open, 1 in regular trading, 2 after the close, 4 at night. */ hours: number }

export function message({ name, price, change, at, hours }: Trade): string {
  const bytes = [
    0x0a, name.length, ...Buffer.from(name), 0x15, ...small(price), 0x18, ...whole(at * 2), 0x2a, 3, ...Buffer.from("NMS"),
    ...(hours ? [0x38, hours] : []), 0x45, ...small((100 * change) / (price - change)), 0x65, ...small(change), 0xd8, 0x01, 4,
  ];
  return JSON.stringify({ type: "pricing", message: Buffer.from(bytes).toString("base64") });
}
