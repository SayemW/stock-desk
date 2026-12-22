// How the page's script is made, for the build and for the test of its size.
import type { BuildOptions } from "esbuild";

export const PAGE = {
  entryPoints: ["src/web/main.ts"],
  bundle: true,
  format: "esm",
  outfile: "dist/main.js",
  minify: true,
  sourcemap: true,
  logLevel: "warning",
} as const satisfies BuildOptions;

/** What isn't made but copied from src/web. */
export const isCopied = (file: string) => /\.(html|css)$/.test(file);
