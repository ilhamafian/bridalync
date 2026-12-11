import { ObjectId, type ClientSession } from "mongodb";
import { ZodSchema } from "zod";

import { ModelBase } from "@/models/ModelBase";
import {
  bookingContactInputSchema,
  bookingSchema,
  isCalendarImport,
  type Booking,
} from "@/schemas/bookingSchema";
import type { RegionId } from "@/schemas/settingSchema";
import {
  APPROVED_BOOKING_EXPIRY_MS,
  buildOverdueApprovedBookingFilter,
} from "@/utils/booking/expiry";

class BookingModel extends ModelBase<Booking> {
  protected collectionName = "bookings";
  protected schema: ZodSchema<Booking> = bookingSchema;

  /** Saves the request-review drive so later opens skip the Routes API. */
  async setTravelReview(id: string, review: NonNullable<Booking["travelReview"]>) {
    const validated = bookingSchema.shape.travelReview.unwrap().parse(review);
    const collection = await this.getCollection();
    await collection.updateOne(this.buildIdFilter(id), {
      $set: { travelReview: validated },
    });
  }

  /** Sets `region` on the sessions at the given indexes without rewriting the rest of each session. */
  async setSessionRegions(id: string, regionsByIndex: Map<number, RegionId | null>) {
    if (regionsByIndex.size === 0) return;
    const set: Record<string, RegionId | null> = {};
    for (const [index, region] of regionsByIndex) {
      set[`sessions.${index}.region`] = region;
    }
    const collection = await this.getCollection();
    await collection.updateOne({ _id: new ObjectId(id) }, { $set: set });
  }

  /** Sets `fields` only if the booking still has `status`; false when another request changed it first. */
  async updateIfStatus(
    id: string,
    status: Booking["status"],
    updateData: Partial<Booking>,
    schema: ZodSchema<Partial<Booking>>
  ): Promise<boolean> {
    const validated = schema.parse(updateData);
    const collection = await this.getCollection();
    const result = await collection.updateOne(
      { _id: new ObjectId(id), status },
      { $set: { ...validated, updated_at: new Date() } }
    );
    return result.modifiedCount > 0;
  }

  /**
   * `$set` validated fields and `$unset` the rest. A key in both is kept in `$set`.
   * MongoDB rejects an update that lists the same path in both operators.
   */
  async updateSetUnset(
    id: string,
    updateData: Partial<Booking>,
    unset: string[],
    schema: ZodSchema<Partial<Booking>>
  ) {
    const validated = schema.parse(updateData) as Record<string, unknown>;
    const update: {
      $set: Record<string, unknown>;
      $unset?: Record<string, "">;
    } = { $set: { ...validated, updated_at: new Date() } };
    const unsetDoc: Record<string, ""> = {};
    for (const key of unset) {
      if (validated[key] !== undefined) continue;
      unsetDoc[key] = "";
    }
    if (Object.keys(unsetDoc).length > 0) update.$unset = unsetDoc;
    const collection = await this.getCollection();
    return collection.updateOne(this.buildIdFilter(id), update);
  }

  /** Atomically marks a single overdue approved booking as `expired`. */
  async expireOverdueBooking(id: string, now: Date = new Date()): Promise<boolean> {
    if (!ObjectId.isValid(id)) return false;
    const collection = await this.getCollection();
    const result = await collection.updateOne(
      { _id: new ObjectId(id), ...buildOverdueApprovedBookingFilter(now) },
      { $set: { status: "expired", updated_at: now } }
    );
    return result.modifiedCount > 0;
  }

  /** Atomically marks all overdue approved unpaid bookings as `expired`. */
  async expireOverdueBookings(now: Date = new Date()): Promise<number> {
    const collection = await this.getCollection();
    const result = await collection.updateMany(
      buildOverdueApprovedBookingFilter(now),
      { $set: { status: "expired", updated_at: now } }
    );
    return result.modifiedCount;
  }

  /**
   * Atomically attaches a manual deposit receipt only if the booking is still
   * `pending`, has no receipt already pending, and has not passed its 24h expiry.
   */
  async attachManualDepositReceiptIfPayable(
    id: string,
    updateData: Partial<Booking>,
    schema: ZodSchema<Partial<Booking>>,
    now: Date = new Date()
  ): Promise<boolean> {
    if (!ObjectId.isValid(id)) return false;
    const validated = schema.parse(updateData);
    const cutoff = new Date(now.getTime() - APPROVED_BOOKING_EXPIRY_MS);
    const collection = await this.getCollection();
    const result = await collection.updateOne(
      {
        _id: new ObjectId(id),
        status: "pending",
        depositVerificationStatus: { $ne: "pending" },
        $or: [
          { requestApprovedAt: { $exists: false } },
          { requestApprovedAt: null as never },
          { requestApprovedAt: { $gt: cutoff } },
        ],
      },
      { $set: { ...validated, updated_at: now } }
    );
    return result.modifiedCount > 0;
  }
}

export const bookingModel = new BookingModel();

export type CreateBookingInput = Omit<Booking, "_id" | "source"> & {
  source?: Booking["source"];
};

export async function createBooking(
  data: CreateBookingInput,
  options?: { session?: ClientSession }
) {
  const source = data.source ?? "bridalync";
  const contact = isCalendarImport(source)
    ? data.contact
    : bookingContactInputSchema.parse(data.contact);

  return bookingModel.create({
    _id: new ObjectId(),
    ...data,
    source,
    contact,
    // Imports are paid outside Bridalync. A later balance receipt is a manual transfer.
    ...(isCalendarImport(source)
      ? { paymentChannel: "manual_transfer" as const }
      : {}),
  } as Booking, options);
}
