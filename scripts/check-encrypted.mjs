import { PGlite } from "@electric-sql/pglite";

const dummyToken = "local-verify-line-token-not-real";
const db = new PGlite(".pglite");
const rows = (
  await db.query(
    "select channel_access_token_enc, destination_user_id_enc from line_config where id = 1",
  )
).rows;
await db.close();

if (!rows[0]?.channel_access_token_enc) {
  throw new Error("encrypted LINE token row missing");
}
if (String(rows[0].channel_access_token_enc).includes(dummyToken)) {
  throw new Error("LINE token was stored in plaintext");
}
if (String(rows[0].destination_user_id_enc || "").includes("Uverifydestination")) {
  throw new Error("destination user ID was stored in plaintext");
}
console.log("encrypted LINE config stored");
