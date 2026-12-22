/** How a symbol is written, as "BRK.B". Whether there is such a stock is another question. */
export const SYMBOL = /^[A-Z][A-Z0-9.$-]{0,14}$/;

/** Those in a text with commas between them, each once. */
export const symbolsIn = (text: string) => [...new Set(text.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))];
