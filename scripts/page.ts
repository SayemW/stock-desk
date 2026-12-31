// How the page's script is made, for the build and for the test of its size.
import type { BuildOptions, Metafile } from "esbuild";

const MADE = { bundle: true, format: "esm", minify: true, logLevel: "warning" } as const satisfies BuildOptions;

/** What `import()` asks for in the page is a file of its own, fetched only then. */
export const PAGE = {
  ...MADE, entryPoints: ["src/web/main.ts"], outdir: "dist", splitting: true, chunkNames: "part-[hash]", sourcemap: true, metafile: true,
} as const satisfies BuildOptions;
/** The names of those files. They change with what is in them. */
export const isPart = (file: string) => /^part-[A-Z0-9]+\.js(\.map)?$/.test(file);

/** The small script of the page before signing in. */
export const SIGN_IN = { ...MADE, entryPoints: ["src/web/sign-in.ts"], outfile: "dist/sign-in.js" } as const satisfies BuildOptions;

/** The script of the hidden frame with Yahoo's stream. Not a module: those can't be fetched from inside a sandbox. */
export const STREAM = { ...MADE, format: "iife", entryPoints: ["src/web/stream-frame.ts"], outfile: "dist/stream.js" } as const satisfies BuildOptions;

/** What shows a message that comes while the page is closed. */
export const PUSH = { ...MADE, entryPoints: ["src/web/push.ts"], outfile: "dist/push.js" } as const satisfies BuildOptions;

/** All of the page's styles in one file: a third to a half less to fetch than each by itself. */
export const STYLES = { ...MADE, entryPoints: ["src/web/page.css"], outfile: "dist/page.css" } as const satisfies BuildOptions;

/** The script that opens the page, with all that it can't start without. */
export function atOnce({ outputs }: Metafile): string[] {
  const found = new Set(["dist/main.js"]);
  for (const file of found) for (const { path, kind } of outputs[file]!.imports) if (kind === "import-statement") found.add(path);
  return [...found];
}

/** What isn't made but copied from src/web. */
export const isCopied = (file: string) => /\.(html|svg|png|webmanifest)$/.test(file) || file === "style.css";

/** The file that says which build of the page is there. */
export const BUILD = "build.json";
/** The page with the mark of its build. */
export function marked(page: string, mark: string): string {
  const empty = '<meta name="build" content="">';
  if (!page.includes(empty)) throw new Error("The page has no place for the mark of its build");
  return page.replace(empty, empty.replace('""', `"${mark}"`));
}
