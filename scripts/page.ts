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

/** The small script of the page before signing in. */
export const SIGN_IN = { ...PAGE, entryPoints: ["src/web/sign-in.ts"], outfile: "dist/sign-in.js", sourcemap: false } as const satisfies BuildOptions;

/** What shows a message that comes while the page is closed. */
export const PUSH = { ...PAGE, entryPoints: ["src/web/push.ts"], outfile: "dist/push.js", sourcemap: false } as const satisfies BuildOptions;

/** What isn't made but copied from src/web. */
export const isCopied = (file: string) => /\.(html|css)$/.test(file);
