// Whether the ready-made files still have the form that pages, functions and nights online count on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { FORM, formOf, HOME, nameOfNight } from "../src/shared/ready.ts";

/** What each kind of file is, by the module and the name of its type. */
const FILES = {
  "first, table, period": ["files", "ShortTable"], "index, weeks, group": ["files", "ShortBars"], reports: ["ready-past", "ListedReports"], splits: ["ready-past", "SplitsFile"],
  market: ["ready", "MarketFile"], groups: ["industry", "Groups"], stock: ["ready", "StockFile"], known: ["ready", "KnownFile"], etfs: ["ready", "EtfsFile"], past: ["ready-past", "PastFile"],
} as const;

/** Every field of every file with its type, a line each. */
function formNow(): string[] {
  const paths = [...new Set(Object.values(FILES).map(([module]) => `src/shared/${module}.ts`))];
  const program = ts.createProgram(paths, { strict: true, target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, allowImportingTsExtensions: true, noEmit: true, types: [], skipLibCheck: true });
  const checker = program.getTypeChecker(), lines: string[] = [];

  function walk(path: string, type: ts.Type, within: readonly ts.Type[] = []) {
    const parts = (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & ts.TypeFlags.Undefined)), OBJECT = ts.TypeFlags.Object | ts.TypeFlags.Intersection;
    const simple = parts.filter((t) => !(t.flags & OBJECT)), objects = parts.filter((t) => t.flags & OBJECT);
    if (simple.length) lines.push(`${path}: ${[...new Set(simple.map((t) => checker.typeToString(checker.getBaseTypeOfLiteralType(t))))].sort().join(" | ")}`);
    for (const one of objects) {
      // One that has its own kind in it is written down once.
      if (within.includes(one)) {
        lines.push(`${path}: as above`);
        continue;
      }
      const inside = [...within, one];
      if (checker.isArrayType(one) || checker.isTupleType(one)) {
        const items = checker.getTypeArguments(one as ts.TypeReference);
        items.forEach((item, i) => walk(`${path}[${checker.isTupleType(one) ? i : ""}]`, item, inside));
        continue;
      }
      const any = one.getStringIndexType();
      if (any) walk(`${path}.*`, any, inside);
      for (const field of one.getProperties()) {
        const optional = field.flags & ts.SymbolFlags.Optional ? "?" : "";
        walk(`${path}.${field.name}${optional}`, checker.getTypeOfSymbol(field), inside);
      }
    }
  }
  for (const [name, [module, typeName]] of Object.entries(FILES)) {
    const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(`src/shared/${module}.ts`)!)!).find((s) => s.name === typeName)!;
    walk(name, checker.getDeclaredTypeOfSymbol(symbol));
  }
  return [...new Set(lines)].sort();
}

test("the ready-made files have the form that is written down", () => {
  const [first, ...known] = readFileSync("test/form.txt", "utf8").trim().split("\n"), now = formNow();
  assert.ok(now.length > 100, "the types were found");
  const added = now.filter((line) => !known.includes(line)), gone = known.filter((line) => !now.includes(line));
  assert.ok(first === `form ${FORM}` && !added.length && !gone.length, `The form of the ready-made files has changed.
${[...gone.map((line) => `- ${line}`), ...added.map((line) => `+ ${line}`)].join("\n")}
A new page may meet the files of the night before, and an open page the files of the next night.
If both can do with that, change these lines in test/form.txt. If not, also raise FORM in src/shared/ready.ts
and in the first line there: the upload then waits for a night of the new form.
Past days are never made anew: a page has to read the old form of "past" as well, whatever the number is.`);
});

test("a night says in its name which form it has, and the first ones had the first", () => {
  assert.equal(nameOfNight("2026-12-23", "2230"), `2026-12-23-f${FORM}-2230`);
  assert.deepEqual(["2026-12-23-f12-2230", `${HOME}2026-12-23-f3-2026-12-23T0100`, "2026-12-22-2230", `${HOME}2026-12-22-2026`].map(formOf), [12, 3, 1, 1]);
});
