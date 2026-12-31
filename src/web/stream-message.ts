// What Yahoo's stream of prices sends, read into the few numbers that the page needs of it.

/** A trade as the frame hands it to the page. */
export interface Said { name: string; price: number; close: number; at: number; isRegular: boolean }

/** The numbers and texts of a protobuf message by their field; see `yfinance/pricing.proto` for which is which. */
export function fieldsOf(bytes: Uint8Array): Map<number, number | string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found = new Map<number, number | string>();
  let at = 0;
  const whole = () => {
    let sum = 0, size = 1, byte: number;
    do {
      byte = view.getUint8(at++);
      sum += (byte & 127) * size;
      size *= 128;
    } while (byte & 128);
    return sum;
  };
  while (at < bytes.length) {
    const key = whole(), field = Math.floor(key / 8), kind = key & 7;
    if (kind === 0) found.set(field, whole());
    else if (kind === 5) { found.set(field, view.getFloat32(at, true)); at += 4; }
    else if (kind === 1) { found.set(field, view.getFloat64(at, true)); at += 8; }
    else if (kind === 2) {
      const long = whole();
      found.set(field, new TextDecoder().decode(bytes.subarray(at, at + long)));
      at += long;
    } else throw new Error("Not a message of prices");
  }
  return found;
}

const NAME = 1, PRICE = 2, TIME = 3, HOURS = 7, CHANGE = 12, REGULAR = 1;

/** Null for what can't be read. */
export function readMessage(data: unknown): Said | null {
  try {
    const { message } = JSON.parse(String(data)) as { message: string };
    const of = fieldsOf(Uint8Array.from(atob(message), (c) => c.charCodeAt(0)));
    const [price, time, change] = [PRICE, TIME, CHANGE].map((field) => Number(of.get(field) ?? 0)) as [number, number, number];
    // Whole numbers with a sign are sent doubled.
    return { name: String(of.get(NAME) ?? ""), price, close: price - change, at: time / 2, isRegular: of.get(HOURS) === REGULAR };
  } catch {
    return null;
  }
}
