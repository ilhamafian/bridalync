// Lists every phone number in the `waitlist` collection, newest first.
//
//   node --env-file=.env.production scripts/list-waitlist-phones.mjs

import { MongoClient } from "mongodb";

const { MONGODB_URI } = process.env;
const DB_NAME = process.env.MONGODB_DATABASE ?? process.env.DB_NAME;
if (!MONGODB_URI || !DB_NAME) {
  throw new Error("MONGODB_URI and MONGODB_DATABASE (or DB_NAME) are required");
}

const client = new MongoClient(MONGODB_URI);
try {
  await client.connect();
  const entries = await client
    .db(DB_NAME)
    .collection("waitlist")
    .find({}, { projection: { country_code: 1, mobile: 1, created_at: 1 } })
    .sort({ created_at: -1 })
    .toArray();

  for (const entry of entries) {
    console.log(`${entry.country_code ?? ""}${entry.mobile ?? ""}`);
  }
} finally {
  await client.close();
}
