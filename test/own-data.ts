// Loaded before each test file: a data folder of its own, so that tests never open the app's stored
// data, and files that run at the same time don't lock each other out of one new database.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = mkdtempSync(join(tmpdir(), "stock-desk-test-"));
process.env.DATA_DIR = folder;
process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
