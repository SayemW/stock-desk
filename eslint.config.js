// The limits every file keeps to; `npm run lint` fails on any warning.
import js from "@eslint/js";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["host/", "dist/", "desktop/dist/", "data/", "node_modules/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: "error", noInlineConfig: true },
    plugins: { sonarjs },
    rules: {
      "max-lines": ["error", { max: 400 }],
      "max-lines-per-function": ["error", { max: 60 }],
      complexity: ["error", 15],
      "sonarjs/cognitive-complexity": ["error", 15],
      "max-params": "off",
      "@typescript-eslint/max-params": ["error", { max: 5 }],
      "max-depth": ["error", 4],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": "error",
    },
  },
  {
    files: ["**/*.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // The test runner waits for its own tests.
      "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "package", name: "test", package: "node:test" }] }],
      "@typescript-eslint/no-misused-promises": "error",
      // TypeScript already knows what is defined.
      "no-undef": "off",
    },
  },
  {
    // Electron runs what stands between app and page in a closed room, which knows no other way to import.
    files: ["desktop/preload.cjs"],
    rules: { "no-undef": "off", "@typescript-eslint/no-require-imports": "off" },
  },
  {
    files: ["scripts/**/*.js", "packaging/*.mjs", "eslint.config.js"],
    rules: { "no-undef": "off" },
  },
);
