import process from "node:process";
import { server } from "../src/server/main.ts";

process.once("disconnect", () => process.exit(0));
server.once("listening", () => process.send(server.address().port));
