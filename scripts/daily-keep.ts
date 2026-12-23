// Before DATA_DIR is kept for the next run: anyone who can open a pull request could read it there,
// so it holds prices only if they're published anyway. Fetching them whole takes as many requests.
import { withoutPrices } from "./daily-files.ts";
// They make the tables that are cleared, which a store of releases alone doesn't have.
import "../src/server/bulk.ts";
import "../src/server/share-counts.ts";
import { db } from "../src/server/db.ts";

if (process.env.PUBLISH_PRICES !== "yes") withoutPrices(db);
db.close();
