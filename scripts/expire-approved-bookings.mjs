/**
 * Inspects existing pending bookings and expires overdue approved bookings
 * whose `requestApprovedAt` is more than 24 hours ago.
 *
 * Usage:
 *   node --env-file=.env.local scripts/expire-approved-bookings.mjs          # dry run (default)
 *   node --env-file=.env.local scripts/expire-approved-bookings.mjs --apply  # apply updates
 */
import { MongoClient } from "mongodb";

const EXPIRY_MS = 24 * 60 * 60 * 1000;
const apply = process.argv.includes("--apply");

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DATABASE ?? process.env.DB_NAME;

if (!uri) {
  console.error("Missing MONGODB_URI environment variable.");
  process.exit(1);
}

const client = new MongoClient(uri);

try {
  await client.connect();
  const db = client.db(dbName);
  const bookings = db.collection("bookings");

  const now = new Date();
  const cutoff = new Date(now.getTime() - EXPIRY_MS);

  const overdueFilter = {
    status: "pending",
    requestApprovedAt: { $lte: cutoff },
    depositPaidAt: { $exists: false },
    depositVerificationStatus: { $nin: ["pending", "approved"] },
    $or: [
      { collectedRm: { $exists: false } },
      { collectedRm: null },
      { collectedRm: { $lte: 0 } },
    ],
  };

  const overdueDocs = await bookings
    .find(overdueFilter, {
      projection: {
        _id: 1,
        freelancerUsername: 1,
        requestApprovedAt: 1,
        created_at: 1,
      },
    })
    .toArray();

  const missingApprovedAtDocs = await bookings
    .find(
      {
        status: "pending",
        $or: [
          { requestApprovedAt: { $exists: false } },
          { requestApprovedAt: null },
        ],
      },
      {
        projection: {
          _id: 1,
          freelancerUsername: 1,
          paymentLinkAt: 1,
          depositVerificationStatus: 1,
          created_at: 1,
        },
      }
    )
    .toArray();

  const missingWithPaymentLink = missingApprovedAtDocs.filter(
    (doc) => Boolean(doc.paymentLinkAt)
  );
  const missingWithoutPaymentLink = missingApprovedAtDocs.filter(
    (doc) => !doc.paymentLinkAt
  );

  console.log(`Mode: ${apply ? "APPLY" : "DRY RUN"}`);
  console.log(`Cutoff (24h ago): ${cutoff.toISOString()}`);
  console.log(
    `Overdue approved unpaid bookings to expire: ${overdueDocs.length}`
  );
  for (const doc of overdueDocs) {
    console.log(
      `  - ${doc._id} (${doc.freelancerUsername}) requestApprovedAt=${doc.requestApprovedAt?.toISOString?.() ?? doc.requestApprovedAt}`
    );
  }

  console.log(
    `\nPending bookings with missing requestApprovedAt (NOT auto-expired): ${missingApprovedAtDocs.length}`
  );
  console.log(
    `  - With paymentLinkAt (dashboard payment links): ${missingWithPaymentLink.length}`
  );
  console.log(
    `  - Without paymentLinkAt (instant/legacy pending): ${missingWithoutPaymentLink.length}`
  );
  for (const doc of missingWithoutPaymentLink) {
    console.log(
      `    * ${doc._id} (${doc.freelancerUsername}) created_at=${doc.created_at?.toISOString?.() ?? doc.created_at} receipt=${doc.depositVerificationStatus ?? "none"}`
    );
  }

  if (apply && overdueDocs.length > 0) {
    const result = await bookings.updateMany(overdueFilter, {
      $set: { status: "expired", updated_at: now },
    });
    console.log(`\nMarked ${result.modifiedCount} booking(s) as expired.`);
  } else if (!apply) {
    console.log("\nDry run complete. Re-run with --apply to update records.");
  }
} finally {
  await client.close();
}
