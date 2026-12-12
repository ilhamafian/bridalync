import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import { toIdString } from "@/schemas/objectId";
import {
  DEFAULT_NAVIGATION_APP,
  hasManualTransferDetails,
  settingUpdateSchema,
  type Setting,
  type SettingUpdate,
} from "@/schemas/settingSchema";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import {
  getCurrentBookingYear,
  getTodayBookingDateKey,
} from "@/utils/booking/bookingWindow";
import { DEFAULT_SESSION_DURATION_HOURS } from "@/utils/booking/readyBy";

function serializeSetting(setting: WithId<Setting>) {
  return {
    _id: toIdString(setting._id),
    user_id: setting.user_id,
    charge_by: setting.charge_by,
    travel: setting.travel,
    payment: setting.payment,
    invoice: setting.invoice,
    time_slots: setting.time_slots,
    session_duration_hours:
      setting.session_duration_hours ?? DEFAULT_SESSION_DURATION_HOURS,
    morning_call: setting.morning_call ?? null,
    messages: setting.messages ?? {},
    show_add_on_prices: setting.show_add_on_prices ?? true,
    client_info: setting.client_info ?? {},
    booking_requests: setting.booking_requests ?? false,
    show_whatsapp_button: setting.show_whatsapp_button ?? true,
    navigation_app: setting.navigation_app ?? DEFAULT_NAVIGATION_APP,
    max_booking_year: setting.max_booking_year,
    booking_until: setting.booking_until,
    created_at: setting.created_at,
    updated_at: setting.updated_at,
  };
}

function mergeSettingsUpdate(
  existing: WithId<Setting>,
  patch: SettingUpdate
): Partial<Setting> {
  const update: Partial<Setting> = {};

  if (patch.charge_by !== undefined) {
    update.charge_by = patch.charge_by;
  }

  if (patch.travel !== undefined) {
    const { long_distance_rate_per_km: longDistanceRate, ...travelPatch } =
      patch.travel;
    const { long_distance_rate_per_km: existingLongDistanceRate, ...travel } =
      existing.travel;
    const nextLongDistanceRate =
      longDistanceRate === undefined ? existingLongDistanceRate : longDistanceRate;
    update.travel = {
      ...travel,
      ...travelPatch,
      location: travelPatch.location ?? existing.travel.location,
      ...(nextLongDistanceRate != null
        ? { long_distance_rate_per_km: nextLongDistanceRate }
        : {}),
    };
  }

  if (patch.payment !== undefined) {
    update.payment = {
      ...existing.payment,
      ...patch.payment,
    };
  }

  if (patch.invoice !== undefined) {
    update.invoice = {
      ...existing.invoice,
      ...patch.invoice,
    };
  }

  if (patch.time_slots !== undefined) {
    update.time_slots = patch.time_slots;
  }

  if (patch.session_duration_hours !== undefined) {
    update.session_duration_hours = patch.session_duration_hours;
  }

  if (patch.morning_call !== undefined) {
    update.morning_call = patch.morning_call;
  }

  if (patch.messages !== undefined) {
    update.messages = {
      ...existing.messages,
      ...patch.messages,
    };
  }

  if (patch.show_add_on_prices !== undefined) {
    update.show_add_on_prices = patch.show_add_on_prices;
  }

  if (patch.client_info !== undefined) {
    update.client_info = {
      ...existing.client_info,
      ...patch.client_info,
    };
  }

  if (patch.booking_requests !== undefined) {
    update.booking_requests = patch.booking_requests;
  }

  if (patch.show_whatsapp_button !== undefined) {
    update.show_whatsapp_button = patch.show_whatsapp_button;
  }

  if (patch.navigation_app !== undefined) {
    update.navigation_app = patch.navigation_app;
  }

  if (patch.max_booking_year !== undefined) {
    update.max_booking_year = patch.max_booking_year;
  }

  if (patch.booking_until !== undefined) {
    update.booking_until = patch.booking_until;
  }

  return update;
}

async function getAuthorizedUserId() {
  const user = await getSessionUser();
  if (!user || !isOnboardingComplete(user.onboarding)) {
    return null;
  }
  return toIdString(user._id) || null;
}

export async function GET() {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const setting = await new SettingModel().findSettingsByUserId(userId);
    if (!setting) {
      return createResponse({ error: "Settings not found" }, 404);
    }

    return createResponse({ setting: serializeSetting(setting) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = settingUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    if (Object.keys(parsed.data).length === 0) {
      return createResponse({ error: "No settings to update." }, 400);
    }

    const model = new SettingModel();
    const existing = await model.findSettingsByUserId(userId);
    if (!existing) {
      return createResponse({ error: "Settings not found" }, 404);
    }

    const nextPaymentMethod = parsed.data.payment?.method;
    if (nextPaymentMethod === "payment_gateway") {
      const user = await new UserModel().findById(userId);
      if (!user?.is_stripe_connected) {
        return createResponse(
          {
            error: user?.stripe_account_id
              ? "Stripe is still verifying your account. Wait until setup is complete before enabling Payment Gateway."
              : "Set up Stripe before enabling Payment Gateway.",
          },
          400
        );
      }
    }

    if (parsed.data.payment !== undefined) {
      const mergedPayment = {
        ...existing.payment,
        ...parsed.data.payment,
      };
      if (
        mergedPayment.method === "manual_transfer" &&
        !hasManualTransferDetails(mergedPayment)
      ) {
        return createResponse(
          {
            error:
              "Upload your payment QR and fill in payee name, bank, and account number before enabling Manual Transfer.",
          },
          400
        );
      }
    }

    if (
      parsed.data.charge_by === "style" &&
      existing.travel.enabled &&
      (existing.travel.mode === "region" || existing.travel.mode === "hybrid") &&
      parsed.data.travel?.mode !== "distance" &&
      parsed.data.travel?.enabled !== false
    ) {
      return createResponse(
        {
          error:
            "Travel is priced by state or hybrid, so clients are charged by event. Switch the travel fee to distance before charging by style.",
        },
        400
      );
    }

    if (parsed.data.max_booking_year !== undefined) {
      const currentYear = getCurrentBookingYear();
      const nextYear = currentYear + 1;
      if (
        parsed.data.max_booking_year !== currentYear &&
        parsed.data.max_booking_year !== nextYear
      ) {
        return createResponse(
          {
            error: `max_booking_year must be ${currentYear} or ${nextYear}.`,
          },
          400
        );
      }
    }

    if (
      parsed.data.booking_until !== undefined &&
      parsed.data.booking_until < getTodayBookingDateKey()
    ) {
      return createResponse(
        { error: "Booking period can't end before today." },
        400
      );
    }

    const questionIds = parsed.data.client_info?.questions?.map((q) => q.id) ?? [];
    if (new Set(questionIds).size !== questionIds.length) {
      return createResponse({ error: "Each question needs a unique id." }, 400);
    }

    const update = mergeSettingsUpdate(existing, parsed.data);

    if (
      update.travel?.enabled &&
      (update.travel.mode === "region" || update.travel.mode === "hybrid")
    ) {
      update.travel = { ...update.travel, region_mode: "per_event" };
      update.charge_by = "package";
    }

    if (
      update.travel?.enabled &&
      update.travel.mode === "hybrid" &&
      !update.travel.base_region
    ) {
      return createResponse(
        {
          error:
            "Pick a base location in Malaysia so your base state can be detected.",
        },
        400
      );
    }

    if (
      update.travel?.accommodation_by === "client" &&
      !update.travel.base_region
    ) {
      return createResponse(
        { error: "Pick your base state for out-of-state bookings." },
        400
      );
    }
    await model.updateSettingsByUserId(userId, update);

    const updated = await model.findSettingsByUserId(userId);
    if (!updated) {
      return createResponse({ error: "Settings not found" }, 404);
    }

    return createResponse({ setting: serializeSetting(updated) });
  } catch (error) {
    if (error instanceof Error) {
      return createResponse({ error: error.message }, 400);
    }
    return handleError(error);
  }
}
