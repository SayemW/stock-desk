import { randomInt } from "node:crypto";
import process from "node:process";
import { server } from "../src/server/main.ts";

process.once("disconnect", () => process.exit(0));

// A different origin on a later launch would hide the user's stored screens.
let attempts = 1;
function retry(error) {
  if (error.code !== "EADDRINUSE" || process.env.FIRST_PORT !== "1" || attempts++ >= 8) throw error;
  server.listen(randomInt(20000, 30000), "127.0.0.1");
}
server.on("error", retry);
server.once("listening", () => {
  server.off("error", retry);
  process.send(server.address().port);
});
