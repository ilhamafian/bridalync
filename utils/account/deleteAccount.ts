import { del, list } from "@vercel/blob";
import { ObjectId, type Document, type Filter } from "mongodb";

import { getMongoClient } from "@/lib/mongodb";
import { bookingRecordExpiresAt } from "@/utils/account/retention";
import { disconnectGoogleCalendar } from "@/utils/google/calendarConnection";

const PERSONAL_COLLECTIONS = [
  "settings",
  "packages",
  "styles",
  "looks",
  "add_ons",
  "blocked_dates",
  "blocked_slots",
  "hot_dates",
  "google_calendar_connections",
  "auth_handoffs",
] as const;

const PERSONAL_IMAGE_PREFIXES = [
  "profile-photos",
  "catalog-images",
  "style-images",
  "company-logos",
  "payment-qr",
  "review-images/manual",
];

function databaseName() {
  return process.env.MONGODB_DATABASE ?? process.env.DB_NAME ?? "test";
}

function userIdFilter(userId: string): Filter<Document> {
  if (ObjectId.isValid(userId)) {
    return {
      $or: [{ _id: new ObjectId(userId) }, { _id: userId }],
    } as unknown as Filter<Document>;
  }
  return { _id: userId } as unknown as Filter<Document>;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

function bookingBasisDate(booking: Document, now: Date) {
  const dates = [booking.created_at, booking.depositPaidAt, booking.balancePaidAt]
    .map(asDate)
    .filter((date): date is Date => date !== null);
  if (dates.length === 0) return now;
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

async function deleteBlobPrefix(prefix: string) {
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    if (page.blobs.length > 0) {
      await del(page.blobs.map((blob) => blob.url));
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
}

async function deletePersonalBlobs(userId: string) {
  const prefixes = [
    ...PERSONAL_IMAGE_PREFIXES.map((folder) => `${folder}/${userId}/`),
    `review-images/${userId}/`,
  ];
  for (const prefix of prefixes) {
    try {
      await deleteBlobPrefix(prefix);
    } catch (error) {
      console.error(`Blob delete failed for ${prefix}:`, error);
    }
  }
}

/**
 * Removes the login and personal data. Bookings stay, with `recordsExpireAt`
 * set, so invoices and booking records can be kept for the retention period.
 */
export async function deleteAccount(userId: string, email: string) {
  try {
    await disconnectGoogleCalendar(userId);
  } catch (error) {
    console.error("Google disconnect failed during account deletion:", error);
  }

  const client = await getMongoClient();
  const db = client.db(databaseName());
  const now = new Date();
  const normalizedEmail = email.trim().toLowerCase();

  const settings = await db.collection("settings").findOne({ user_id: userId });
  const invoice = settings?.invoice as
    | { company_name?: string; company_registration_number?: string }
    | undefined;
  const companyName = invoice?.company_name?.trim() ?? "";
  const companyRegistrationNumber =
    invoice?.company_registration_number?.trim() ?? "";

  const bookings = db.collection("bookings");
  const owned = await bookings.find({ freelancerUserId: userId }).toArray();
  for (const booking of owned) {
    await bookings.updateOne(
      { _id: booking._id },
      {
        $set: {
          freelancerUsername: `deleted-${userId}`,
          recordsExpireAt: bookingRecordExpiresAt(bookingBasisDate(booking, now)),
          ...(companyName
            ? {
                retainedIssuer: {
                  companyName,
                  ...(companyRegistrationNumber
                    ? { companyRegistrationNumber }
                    : {}),
                },
              }
            : {}),
          updated_at: now,
        },
      }
    );
  }

  await Promise.all(
    PERSONAL_COLLECTIONS.map((name) =>
      db.collection(name).deleteMany({ user_id: userId })
    )
  );
  await Promise.all([
    db.collection("push_subscriptions").deleteMany({ userId }),
    db.collection("reviews").deleteMany({ freelancerUserId: userId }),
    db.collection("password_resets").deleteMany({ email: normalizedEmail }),
    db.collection("email_verifications").deleteMany({ email: normalizedEmail }),
  ]);

  await deletePersonalBlobs(userId);
  await db.collection("users").deleteOne(userIdFilter(userId));
}

/** Deletes booking records whose retention period has ended. */
export async function purgeExpiredBookingRecords(limit = 50) {
  const client = await getMongoClient();
  const db = client.db(databaseName());
  const bookings = await db
    .collection("bookings")
    .find({ recordsExpireAt: { $lte: new Date() } })
    .limit(limit)
    .toArray();

  let deleted = 0;
  for (const booking of bookings) {
    const bookingId =
      typeof booking._id === "string" ? booking._id : booking._id.toString();
    const freelancerUserId =
      typeof booking.freelancerUserId === "string" ? booking.freelancerUserId : "";
    const prefixes = [`payment-receipts/${bookingId}`];
    if (freelancerUserId) {
      prefixes.push(`booking-moodboards/${freelancerUserId}/${bookingId}/`);
    }
    for (const prefix of prefixes) {
      try {
        await deleteBlobPrefix(prefix);
      } catch (error) {
        console.error(`Blob delete failed for ${prefix}:`, error);
      }
    }

    const receiptUrls = [booking.depositReceiptUrl, booking.balanceReceiptUrl].filter(
      (url): url is string => typeof url === "string" && url.startsWith("https://")
    );
    if (receiptUrls.length > 0) {
      try {
        await del(receiptUrls);
      } catch (error) {
        console.error(`Receipt delete failed for booking ${bookingId}:`, error);
      }
    }

    await db.collection("bookings").deleteOne({ _id: booking._id });
    deleted += 1;
  }

  return { checked: bookings.length, deleted };
}
