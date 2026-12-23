// Yahoo for prices of right now, on the server: one pace and one pause for all that asks.
import { politeClient } from "./fetch.ts";
import { patient } from "../shared/patient.ts";

export { HOST, patient, stale, type Patient } from "../shared/patient.ts";

// Its own pace, so that it never waits behind a bulk download.
export const yahooNow = patient(politeClient(200), Date.now);
