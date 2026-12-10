import { AddOnModel } from "@/models/AddOn";
import { hotDateModel } from "@/models/HotDate";
import { PackageModel } from "@/models/Package";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import { getUserRoles } from "@/schemas/roleSchema";
import {
  MAX_BOOKING_PAX,
  OTHERS_EVENT_ID,
  type CreateBookingRequest,
  type CustomAddOnInput,
  type CustomEventInput,
} from "@/schemas/bookingSchema";
import type { Package, PackageDayMode } from "@/schemas/packageSchema";
import { toIdString } from "@/schemas/objectId";
import { toDbSession } from "@/schemas/sessionSchema";
import type { RegionId, TimeSlot } from "@/schemas/settingSchema";

/** Pricing never reads the phone, so stored contacts (phone optional) are accepted. */
export type BookingQuotationInput = Omit<CreateBookingRequest, "contact"> & {
  contact: {
    name: string;
    email: string;
    mobile?: string;
    country_code?: string;
  };
};
import { getFreelancerByUsername } from "@/utils/users";
import {
  applyDiscountedTotal,
  applyPaymentProcessingFee,
  applyPaymentOption,
  applyPaxToPricedItems,
  calculateBookingQuotation,
  PLATFORM_FEE_ENABLED,
  requiresFullPayment,
  resolveDepositRm,
  type BookingQuotationSummary,
  type TravelQuotationInput,
} from "@/utils/booking/pricing";
import { getMorningCallCharge } from "@/utils/booking/morningCall";
import { resolveSessionRegions } from "@/utils/booking/region.server";
import {
  hybridQuotationParts,
  quoteHybridEvent,
} from "@/utils/booking/hybridTravel";
import {
  findUnservedRegion,
  getBookingRegionPrice,
  getRegionEventPrice,
  getRegionLabel,
  getTravelPricing,
  getUnservedRegions,
} from "@/utils/booking/regions";
import { normalizeSessionDate, toDateKey } from "@/utils/booking/availability";
import {
  getDayModeError,
  getEventDayMode,
  getEventSessions,
  hasOverlappingSessions,
} from "@/utils/booking/events";
import { resolveSessionDistancesKm } from "@/utils/booking/roadDistance.server";
import {
  parseClock,
  resolveSessionDurationMinutes,
  usualSlotLengthMinutes,
} from "@/utils/booking/schedule";
import { countSessionSlots } from "@/utils/booking/slots";
import {
  quotedSessionTimeSlot,
  type SchedulingMode,
} from "@/utils/booking/schedulingMode";
import { getDistanceRates } from "@/utils/booking/travel";
import { findCatalogStyle } from "@/utils/booking/styleCatalog.server";
import { getStyleExtraRm, styleExtraLabel } from "@/utils/booking/styleExtras";
import {
  buildHotDatePriceMap,
  getEventHotDatePrice,
  getPackageHotDatePrice,
  getStyleHotDatePrice,
  resolveEffectivePrice,
  toHotDateLookup,
  type HotDateRate,
} from "@/utils/booking/hotDates";

type BookingSessionInput = CreateBookingRequest["sessions"][number];

function parseStyleVariantId(id: string): {
  styleDocId: string;
  variantOrder: number;
} | null {
  const separatorIndex = id.lastIndexOf(":");
  if (separatorIndex === -1) return null;

  const styleDocId = id.slice(0, separatorIndex);
  const variantOrder = Number.parseInt(id.slice(separatorIndex + 1), 10);
  if (!styleDocId || Number.isNaN(variantOrder)) return null;

  return { styleDocId, variantOrder };
}

type ResolvedSessionStyle = {
  styleId: string;
  styleName: string;
  lineItemName: string;
  price: number;
  deposit: number;
  durationMinutes?: number;
};

async function resolveSessionStyle(
  freelancerUserId: string,
  sessionName: string,
  styleInput: NonNullable<BookingSessionInput["style"]>,
  sessionDate: Date | string,
  hotDatePriceMap: Map<string, HotDateRate>,
  acceptCatalogPrice = false
): Promise<ResolvedSessionStyle> {
  const parsed = parseStyleVariantId(styleInput.id);
  if (!parsed) {
    throw new Error("Invalid style selection");
  }

  const styleDoc = await findCatalogStyle(parsed.styleDocId);
  if (!styleDoc || styleDoc.user_id !== freelancerUserId) {
    throw new Error("Style not found");
  }

  const variant = styleDoc.variants.find(
    (item) => item.order === parsed.variantOrder
  );
  if (!variant) {
    throw new Error("Style variant not found");
  }

  const effectivePrice = resolveEffectivePrice(
    variant.price,
    getStyleHotDatePrice(
      hotDatePriceMap,
      sessionDate,
      parsed.styleDocId,
      parsed.variantOrder
    )
  );

  if (!acceptCatalogPrice && effectivePrice !== styleInput.price) {
    throw new Error("Style pricing mismatch");
  }

  const styleName = `${styleDoc.name} — ${variant.name}`;

  return {
    styleId: styleInput.id,
    styleName,
    lineItemName: `${sessionName} — ${styleName}`,
    price: effectivePrice,
    deposit: resolveDepositRm(
      variant.deposit,
      variant.deposit_type,
      effectivePrice
    ),
    ...(variant.duration_minutes != null
      ? { durationMinutes: variant.duration_minutes }
      : {}),
  };
}

/**
 * A style/look picked while charging by event: stored on the session; only its extra charge
 * (if any) is priced, on top of the event.
 */
async function resolveEventSessionStyle(
  freelancerUserId: string,
  styleInput: NonNullable<BookingSessionInput["style"]>
): Promise<Pick<ResolvedSessionStyle, "styleId" | "styleName"> & { extraRm: number }> {
  const parsed = parseStyleVariantId(styleInput.id);
  if (!parsed) {
    throw new Error("Invalid style selection");
  }

  const styleDoc = await findCatalogStyle(parsed.styleDocId);
  if (!styleDoc || styleDoc.user_id !== freelancerUserId) {
    throw new Error("Style not found");
  }

  const variant = styleDoc.variants.find(
    (item) => item.order === parsed.variantOrder
  );
  if (!variant) {
    throw new Error("Style variant not found");
  }

  return {
    styleId: styleInput.id,
    styleName: `${styleDoc.name} — ${variant.name}`,
    extraRm: getStyleExtraRm(variant),
    ...(variant.duration_minutes != null
      ? { durationMinutes: variant.duration_minutes }
      : {}),
  };
}

/** Bookings made before multi-session events: several events, one session each. */
function validateLegacyPackageSelection(
  input: BookingQuotationInput,
  packagesById: Map<string, Package>
) {
  if (input.packageIds.length === 0) {
    throw new Error("At least one package is required");
  }

  const uniquePackageIds = new Set(input.packageIds);
  if (uniquePackageIds.size !== input.packageIds.length) {
    throw new Error("Duplicate package selection");
  }

  for (const packageId of input.packageIds) {
    const pkg = packagesById.get(packageId);
    if (!pkg) {
      throw new Error("Package not found");
    }
  }

  if (input.sessions.length !== input.packageIds.length) {
    throw new Error("Each selected package needs one scheduled session");
  }

  const packageIdSet = new Set(input.packageIds);
  const scheduledPackageIds = new Set<string>();

  for (const session of input.sessions) {
    if (!packageIdSet.has(session.packageId)) {
      throw new Error("Session package mismatch");
    }
    if (scheduledPackageIds.has(session.packageId)) {
      throw new Error("Each selected package can only have one session");
    }
    scheduledPackageIds.add(session.packageId);
  }
}

/**
 * One event per booking: every session of the event scheduled once, one time slot each,
 * dates following the event's day rule. Returns the sessions in event order, named by the event.
 */
function validateEventSessions(
  input: BookingQuotationInput,
  packageId: string,
  pkg: Package
): BookingSessionInput[] {
  const eventSessions = getEventSessions(pkg);
  if (input.sessions.length !== eventSessions.length) {
    throw new Error("Schedule every session of this event.");
  }

  const ordered = [...input.sessions].sort((a, b) => a.order - b.order);
  for (const session of ordered) {
    if (session.packageId !== packageId) {
      throw new Error("Session event mismatch");
    }
  }

  const dayModeError = getDayModeError(
    getEventDayMode(pkg),
    ordered.map((session) => session.date)
  );
  if (dayModeError) {
    throw new Error(dayModeError);
  }
  if (hasOverlappingSessions(ordered)) {
    throw new Error("Sessions in the same booking can't overlap.");
  }

  return ordered.map((session, index) => ({
    ...session,
    name: eventSessions[index].name,
    order: index,
  }));
}

function mapSessionsForStorage(
  sessions: BookingSessionInput[],
  resolvedSessionStyles: Map<string, Pick<ResolvedSessionStyle, "styleId" | "styleName">>,
  slotCountBySessionKey: Map<string, number>,
  /** From the venue lookup; `null` = not looked up (no region stored). */
  regionsBySessionKey: Record<string, RegionId | null> | null
) {
  return sessions.map((session) => {
    const resolvedStyle = resolvedSessionStyles.get(session.client_key);
    const slotCount = slotCountBySessionKey.get(session.client_key) ?? 1;
    return {
      ...toDbSession({
        ...session,
        ...(regionsBySessionKey && session.location
          ? { region: regionsBySessionKey[session.client_key] ?? null }
          : {}),
        date: normalizeSessionDate(session.date),
        ...(slotCount > 1 ? { slot_count: slotCount } : {}),
        ...(resolvedStyle
          ? {
              styleId: resolvedStyle.styleId,
              styleName: resolvedStyle.styleName,
            }
          : {}),
      }),
      client_key: session.client_key,
    };
  });
}

/** Prices add-ons from the catalog; client-sent names and prices are ignored. */
async function resolveSelectedAddOns(
  freelancerUserId: string,
  addOns: CreateBookingRequest["addOns"]
) {
  const ids = [...new Set(addOns.map((addOn) => addOn.id))];
  if (ids.length === 0) return [];

  const model = new AddOnModel();
  const docs = await Promise.all(ids.map((id) => model.findById(id)));
  return docs.map((doc) => {
    if (!doc || doc.user_id !== freelancerUserId) {
      throw new Error("Add-on not found");
    }
    return { name: doc.name, price: doc.price };
  });
}

export async function resolveBookingQuotation(
  freelancerUserId: string,
  input: BookingQuotationInput,
  options?: {
    relaxPaymentDeadline?: boolean;
    discountedTotalRm?: number;
    /** Editing a booking made before multi-session events: keep its old rules and pricing. */
    legacy?: boolean;
    /** Add the payment processing fee; defaults to whether the stylist uses the payment gateway. */
    processingFee?: boolean;
    /** Include the platform fee with the processing fee; defaults to `PLATFORM_FEE_ENABLED`. */
    platformFee?: boolean;
    /** Reject venues in states the stylist doesn't serve (client bookings only). */
    enforceServiceArea?: boolean;
    /**
     * Ready-by scheduling rewrites the session span. Missing means listed slots,
     * so a caller that forgets the account mode does not move the time.
     */
    scheduling?: SchedulingMode;
    /** Charging by event: every session needs a style/look (client bookings when one is offered). */
    requireSessionStyle?: boolean;
    /** One-off event that isn't in the catalog. Skips the package lookup and uses this price. */
    customEvent?: CustomEventInput | null;
    /** Add-ons priced as entered, appended after the catalog add-ons. */
    customAddOns?: CustomAddOnInput[];
    /**
     * Server-built edits: price the style from the catalog (including hot dates)
     * instead of requiring the caller to send the current price.
     */
    acceptCatalogPrice?: boolean;
  }
): Promise<{
  invoice: BookingQuotationSummary;
  packageNames: string;
  /** Ready to store on the booking. */
  sessions: ReturnType<typeof mapSessionsForStorage>;
  /** Missing for legacy bookings. */
  dayMode?: PackageDayMode;
  paymentOption: "deposit" | "full";
}> {
  const legacy = options?.legacy === true;
  const scheduling = options?.scheduling === "dynamic" ? "dynamic" : "slot";
  const customEvent = options?.customEvent ?? null;
  if (!legacy && !customEvent && input.packageIds.length !== 1) {
    throw new Error("Choose one event per booking.");
  }

  const packageModel = new PackageModel();
  const settingsModel = new SettingModel();

  const [loadedPackages, settings, catalogAddOns] = await Promise.all([
    customEvent
      ? Promise.resolve([])
      : Promise.all(input.packageIds.map((id) => packageModel.findById(id))),
    settingsModel.findSettingsByUserId(freelancerUserId),
    resolveSelectedAddOns(freelancerUserId, input.addOns),
  ]);
  const selectedAddOns = [
    ...catalogAddOns,
    ...(options?.customAddOns ?? []).map((addOn) => ({
      name: addOn.name,
      price: addOn.price,
    })),
  ];

  if (!settings) {
    throw new Error("Freelancer settings not found");
  }

  const packagesById = new Map<string, Package>();
  for (const pkg of loadedPackages) {
    if (!pkg || toIdString(pkg.user_id as never) !== freelancerUserId) {
      throw new Error("Package not found");
    }
    const id = toIdString(pkg._id as never);
    if (!id) {
      throw new Error("Package not found");
    }
    packagesById.set(id, pkg);
  }

  const eventId = input.packageIds[0];
  const event = customEvent ? undefined : packagesById.get(eventId);
  let sessions: BookingSessionInput[];
  if (customEvent) {
    if (input.sessions.length !== 1) {
      throw new Error("An Others booking has one session.");
    }
    const session = input.sessions[0];
    if (session.packageId !== OTHERS_EVENT_ID) {
      throw new Error("Session event mismatch");
    }
    sessions = [
      {
        ...session,
        name: customEvent.name,
        packageId: OTHERS_EVENT_ID,
        order: 0,
      },
    ];
  } else if (legacy) {
    validateLegacyPackageSelection(input, packagesById);
    sessions = input.sessions;
  } else {
    if (!event) {
      throw new Error("Package not found");
    }
    sessions = validateEventSessions(input, eventId, event);
  }

  const walkInMode = !customEvent && !legacy ? event?.walk_in_mode : undefined;
  if (walkInMode === "disabled" && sessions.some((session) => session.walk_in)) {
    throw new Error("Walk-in is not available for this event");
  }

  // Walk-in ignores the pin the client sent and uses the stylist's saved place.
  sessions = sessions.map((session) =>
    walkInMode === "only" || session.walk_in
      ? {
          ...session,
          walk_in: true,
          location: settings.travel.location,
        }
      : session
  );
  const venueSessions = sessions.filter((session) => !session.walk_in);

  const sessionDateKeys = sessions
    .map((session) => toDateKey(session.date))
    .filter(Boolean);
  const hotDateDocs = await hotDateModel.findByUserIdAndDates(
    freelancerUserId,
    sessionDateKeys
  );
  const hotDatePriceMap = buildHotDatePriceMap(
    hotDateDocs.map((doc) => toHotDateLookup(doc))
  );

  const chargeBy = settings.charge_by ?? "package";
  const slotCountBySessionKey = new Map(
    sessions.map(
      (session) =>
        [
          session.client_key,
          !legacy || customEvent
            ? 1
            : countSessionSlots(session.time_slot, settings.time_slots),
        ] as const
    )
  );

  const morningCall = settings.morning_call;
  let selectedPackages: Array<{
    name: string;
    price: number;
    deposit: number;
    sessionKey?: string;
    slotCount?: number;
    morningCall?: { count: number; amountRm: number };
  }>;
  if (customEvent) {
    selectedPackages = [
      {
        name: customEvent.name,
        price: customEvent.price,
        deposit: resolveDepositRm(
          customEvent.deposit,
          customEvent.depositType,
          customEvent.price
        ),
        morningCall: getMorningCallCharge(morningCall, sessions),
      },
    ];
  } else if (legacy) {
    const sessionByPackageId = new Map(
      sessions.map((session) => [session.packageId, session] as const)
    );
    selectedPackages = input.packageIds.map((packageId) => {
      const pkg = packagesById.get(packageId)!;
      const session = sessionByPackageId.get(packageId);
      const overridePrice = session
        ? getPackageHotDatePrice(hotDatePriceMap, session.date, packageId)
        : undefined;

      const price = resolveEffectivePrice(pkg.price ?? 0, overridePrice);
      return {
        name: pkg.name,
        price,
        deposit:
          chargeBy === "style"
            ? 0
            : resolveDepositRm(pkg.deposit, pkg.deposit_type, price),
        sessionKey: session?.client_key,
        slotCount: session ? slotCountBySessionKey.get(session.client_key) : 1,
        morningCall: session
          ? getMorningCallCharge(morningCall, [session])
          : undefined,
      };
    });
  } else {
    selectedPackages = [
      {
        name: event!.name,
        price: resolveEffectivePrice(
          event!.price ?? 0,
          getEventHotDatePrice(
            hotDatePriceMap,
            sessions.map((session) => session.date),
            eventId
          )
        ),
        deposit: chargeBy === "style" ? 0 : (event!.deposit ?? 0),
        morningCall: getMorningCallCharge(morningCall, sessions),
      },
    ];
  }

  const resolvedSessionStyles = new Map<
    string,
    Pick<ResolvedSessionStyle, "styleId" | "styleName" | "durationMinutes">
  >();
  let selectedSessionStyles:
    | Array<{
        name: string;
        price: number;
        deposit: number;
        sessionKey: string;
        slotCount?: number;
        morningCall?: { count: number; amountRm: number };
      }>
    | undefined;
  const selectedStyleExtras: Array<{ name: string; price: number }> = [];

  const pricingChargeBy = customEvent ? "package" : chargeBy;

  if (!customEvent && chargeBy === "style") {
    selectedSessionStyles = [];
    for (const session of sessions) {
      if (!session.style) {
        throw new Error("Style is required for each session");
      }
      const resolved = await resolveSessionStyle(
        freelancerUserId,
        session.name,
        session.style,
        session.date,
        hotDatePriceMap,
        options?.acceptCatalogPrice === true
      );
      resolvedSessionStyles.set(session.client_key, resolved);
      selectedSessionStyles.push({
        name: resolved.lineItemName,
        price: resolved.price,
        deposit: resolved.deposit,
        sessionKey: session.client_key,
        slotCount: slotCountBySessionKey.get(session.client_key),
        morningCall: getMorningCallCharge(morningCall, [session]),
      });
    }
  } else {
    for (const session of sessions) {
      if (!session.style) {
        if (options?.requireSessionStyle) {
          throw new Error("Choose a style for each session.");
        }
        continue;
      }
      const { extraRm, ...resolved } = await resolveEventSessionStyle(
        freelancerUserId,
        session.style
      );
      resolvedSessionStyles.set(session.client_key, resolved);
      if (!customEvent && extraRm > 0) {
        selectedStyleExtras.push({
          name: styleExtraLabel(session.name, resolved.styleName),
          price: extraRm,
        });
      }
    }
  }

  if (!legacy && scheduling === "dynamic") {
    const fallbackMinutes = usualSlotLengthMinutes(settings.time_slots);
    const namedSessions = event ? getEventSessions(event) : [];
    const eventRole =
      event?.role ??
      getUserRoles((await new UserModel().findById(freelancerUserId)) ?? {})[0];
    const useEventDuration = eventRole === "brideassistant";
    const scheduleDuration = settings.schedule?.session_duration_minutes;
    sessions = sessions.map((session, index) => {
      const start = parseClock(session.time_slot.startTime);
      let end = parseClock(session.time_slot.endTime);
      if (end <= start) end += 24 * 60;
      const minutes = customEvent
        ? Math.min(720, Math.max(1, end - start))
        : resolveSessionDurationMinutes({
            eventDuration: event?.duration_minutes,
            sessionDuration: namedSessions[index]?.duration_minutes,
            styleDuration: resolvedSessionStyles.get(session.client_key)
              ?.durationMinutes,
            scheduleDuration,
            useEventDuration,
            fallbackMinutes,
          });
      const clock = quotedSessionTimeSlot({
        scheduling,
        legacy,
        startTime: session.time_slot.startTime,
        endTime: session.time_slot.endTime,
        readyBy: session.ready_by,
        minutes,
      });
      if (!clock) return session;
      return {
        ...session,
        duration_minutes: minutes,
        ...(clock.endsNextDay ? { ends_next_day: true } : {}),
        time_slot: { startTime: clock.startTime, endTime: clock.endTime },
      };
    });
  }

  const travelPricing = getTravelPricing(settings.travel, chargeBy);
  const pricesByRegion =
    travelPricing.kind === "region_fixed" ||
    travelPricing.kind === "region_per_event" ||
    travelPricing.kind === "hybrid";
  const unservedRegions = options?.enforceServiceArea
    ? getUnservedRegions(settings.travel)
    : [];
  let regionsBySessionKey: Record<string, RegionId | null> | null = null;
  if (
    pricesByRegion ||
    settings.travel.travel_buffer_regions?.length ||
    unservedRegions.length
  ) {
    try {
      regionsBySessionKey =
        venueSessions.length > 0
          ? await resolveSessionRegions(venueSessions)
          : {};
    } catch (error) {
      console.error("Venue region lookup failed:", error);
      throw new Error(
        "We couldn't check the venue's state right now. Please try again."
      );
    }
    regionsBySessionKey ??= {};
    // Walk-in is at the base address, which is never a travel-buffer state.
    for (const session of sessions) {
      if (session.walk_in) {
        regionsBySessionKey[session.client_key] =
          settings.travel.base_region ?? null;
      }
    }
  }

  if (regionsBySessionKey && unservedRegions.length) {
    const unserved = findUnservedRegion(
      venueSessions
        .filter((session) => session.location)
        .map((session) => regionsBySessionKey?.[session.client_key] ?? null),
      unservedRegions
    );
    if (unserved) {
      throw new Error(
        `This stylist doesn't take bookings in ${getRegionLabel(unserved)}. Please choose another location.`
      );
    }
  }

  let regionTravel: TravelQuotationInput | undefined;
  if (pricesByRegion && regionsBySessionKey) {
    const regions = venueSessions
      .filter((session) => session.location)
      .map((session) => regionsBySessionKey?.[session.client_key] ?? null);

    if (travelPricing.kind === "region_fixed") {
      const result = getBookingRegionPrice(regions, travelPricing.prices);
      if (result && !result.ok) throw new Error(result.error);
      if (result?.ok) {
        regionTravel = { kind: "region", feeRm: result.priceRm };
      }
    } else if (travelPricing.kind === "region_per_event" && !legacy && event) {
      const result = getBookingRegionPrice(regions, event.region_prices);
      if (result && !result.ok) throw new Error(result.error);
      if (result?.ok) {
        selectedPackages[0].price = getRegionEventPrice(
          result.priceRm,
          getEventHotDatePrice(
            hotDatePriceMap,
            sessions.map((session) => session.date),
            eventId
          )
        );
      }
    }
  }

  if (!legacy && event && chargeBy !== "style") {
    selectedPackages[0].deposit = resolveDepositRm(
      event.deposit,
      event.deposit_type,
      selectedPackages[0].price
    );
  }

  let extraEventLines: { label: string; price: number }[] = [];
  /** In-state sessions when hybrid replaces the event price. Null keeps distance on every venue. */
  let hybridInStateKeys: Set<string> | null = null;
  const hybridEvent =
    travelPricing.kind === "hybrid" && !legacy && !!event && !customEvent;
  if (hybridEvent && event) {
    if (!settings.travel.base_region) {
      throw new Error(
        "Pick a base location in Malaysia so your base state can be detected."
      );
    }
    const quote = quoteHybridEvent({
      baseRegion: settings.travel.base_region,
      eventPrice: event.price ?? 0,
      regionPrices: event.region_prices,
      eventId,
      hotDatePriceMap,
      sessions: sessions.map((session) => ({
        clientKey: session.client_key,
        regionId: session.walk_in
          ? settings.travel.base_region!
          : (regionsBySessionKey?.[session.client_key] ?? null),
        date: session.date,
        walkIn: session.walk_in === true,
      })),
    });
    if (!quote.ok) throw new Error(quote.error);
    const parts = hybridQuotationParts(event.name, quote);
    selectedPackages[0].name = parts.primary.name;
    selectedPackages[0].price = parts.primary.priceRm;
    selectedPackages[0].deposit = resolveDepositRm(
      event.deposit,
      event.deposit_type,
      parts.depositBaseRm
    );
    extraEventLines = parts.extraLines.map((line) => ({
      label: line.label,
      price: line.priceRm,
    }));
    hybridInStateKeys = new Set(parts.inStateSessionKeys);
  }

  let distanceKmBySessionKey: Record<string, number> = {};
  const distanceSessions = hybridInStateKeys
    ? venueSessions.filter((session) => hybridInStateKeys!.has(session.client_key))
    : venueSessions;
  if (travelPricing.kind === "distance" || travelPricing.kind === "hybrid") {
    try {
      distanceKmBySessionKey =
        distanceSessions.length > 0
          ? await resolveSessionDistancesKm(
              settings.travel.location.location,
              distanceSessions
            )
          : {};
    } catch (error) {
      console.error("Travel distance lookup failed:", error);
      throw new Error(
        "We couldn't calculate the travel fee right now. Please try again."
      );
    }
    for (const session of sessions) {
      if (session.walk_in) distanceKmBySessionKey[session.client_key] = 0;
    }
  }

  // Shared slot/style: event & style lines (and their deposits / extras) × pax;
  // add-ons, travel and morning call stay once.
  const pax = Math.min(Math.max(1, input.pax ?? 1), MAX_BOOKING_PAX);
  const pricedPackages = applyPaxToPricedItems(selectedPackages, pax);
  const pricedSessionStyles = selectedSessionStyles
    ? applyPaxToPricedItems(selectedSessionStyles, pax)
    : undefined;
  const pricedStyleExtras = applyPaxToPricedItems(selectedStyleExtras, pax);
  const pricedExtraEventLines = extraEventLines.map((line) => ({
    label: line.label,
    price: line.price * pax,
  }));
  const distanceQuoteSessions = hybridInStateKeys
    ? sessions.filter((session) => hybridInStateKeys!.has(session.client_key))
    : sessions;

  const quotation = calculateBookingQuotation({
    chargeBy: pricingChargeBy,
    selectedPackages: pricedPackages,
    selectedSessionStyles: pricedSessionStyles,
    selectedStyleExtras: pricedStyleExtras,
    selectedAddOns,
    extraEventLines: pricedExtraEventLines,
    travel:
      travelPricing.kind === "distance" || travelPricing.kind === "hybrid"
        ? {
            enabled: true,
            ratePerKm: settings.travel.rate_per_km,
            longDistanceRatePerKm: settings.travel.long_distance_rate_per_km,
            longDistanceThresholdKm: settings.travel.long_distance_threshold_km,
            distanceRates: getDistanceRates(settings.travel),
            timeSlots: settings.time_slots,
            sessions: distanceQuoteSessions,
            distanceKmBySessionKey,
          }
        : regionTravel,
  });

  const balanceDueBeforeDays = settings.payment?.balance_due_before ?? 3;
  const mustPayFull = requiresFullPayment(sessions, balanceDueBeforeDays);
  const paymentOption: "deposit" | "full" =
    input.paymentOption === "full" ||
    (mustPayFull && !options?.relaxPaymentDeadline)
      ? "full"
      : "deposit";

  if (
    input.paymentOption === "deposit" &&
    mustPayFull &&
    !options?.relaxPaymentDeadline
  ) {
    throw new Error(
      `Full payment is required when booking within ${balanceDueBeforeDays} day${
        balanceDueBeforeDays === 1 ? "" : "s"
      } of your session.`
    );
  }

  const includeProcessingFee =
    options?.processingFee ?? settings.payment?.method === "payment_gateway";
  const clientQuotation = includeProcessingFee
    ? applyPaymentProcessingFee(quotation, {
        platformFee: options?.platformFee ?? PLATFORM_FEE_ENABLED,
      })
    : quotation;
  const discounted =
    options?.discountedTotalRm !== undefined
      ? applyDiscountedTotal(clientQuotation, options.discountedTotalRm)
      : clientQuotation;

  return {
    invoice: applyPaymentOption(discounted, paymentOption),
    packageNames: selectedPackages.map((pkg) => pkg.name).join(", "),
    sessions: mapSessionsForStorage(
      sessions,
      resolvedSessionStyles,
      slotCountBySessionKey,
      regionsBySessionKey
    ),
    ...(legacy
      ? {}
      : {
          dayMode: customEvent
            ? ("same_day" as const)
            : event
              ? getEventDayMode(event)
              : undefined,
        }),
    paymentOption,
  };
}

export async function resolveFreelancerForBooking(username: string) {
  const user = await getFreelancerByUsername(username);
  if (!user?._id) {
    return null;
  }

  const userId = toIdString(user._id);
  if (!userId) {
    return null;
  }

  return { user, userId };
}
