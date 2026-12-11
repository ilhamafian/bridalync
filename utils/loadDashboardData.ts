import { WithId } from "mongodb";

import type {
  AddOnItem,
  PackageItem,
  StyleItem,
} from "@/components/PackagesManager";
import { AddOnModel } from "@/models/AddOn";
import { blockedDateModel } from "@/models/BlockedDate";
import { blockedSlotModel, serializeBlockedSlot } from "@/models/BlockedSlot";
import { timeBlockModel, serializeTimeBlock } from "@/models/TimeBlock";
import { bookingModel } from "@/models/Booking";
import { hotDateModel } from "@/models/HotDate";
import { StyleImageModel } from "@/models/StyleImage";
import { PackageModel } from "@/models/Package";
import { reviewModel } from "@/models/Review";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import type { AddOn } from "@/schemas/addOnSchema";
import type { Package } from "@/schemas/packageSchema";
import { toIdString } from "@/schemas/objectId";
import { toDashboardReview } from "@/schemas/reviewSchema";
import {
  DEFAULT_NAVIGATION_APP,
  getDefaultTimeSlots,
  invoiceSettingSchema,
  paymentSettingSchema,
  type TimeSlot,
  type TravelSetting,
} from "@/schemas/settingSchema";
import { getUserRoles } from "@/schemas/roleSchema";
import type { SessionUser } from "@/schemas/userSchema";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import {
  buildClientBookingUrl,
  buildReviewUrl,
  getAppUrl,
} from "@/utils/appUrl";
import {
  buildBalanceReminderMessage,
  buildReviewRequestMessage,
  buildWhatsAppUrl,
} from "@/utils/booking/messages";
import { getEffectiveBookingUntil } from "@/utils/booking/bookingWindow";
import { getEventDayMode, getEventSessions } from "@/utils/booking/events";
import { toHotDateItem } from "@/utils/booking/hotDates";
import { serializeBooking } from "@/utils/booking/serializeBooking";
import {
  loadStyleCatalog,
  type CatalogStyle,
} from "@/utils/booking/styleCatalog.server";
import { getRecentActivity } from "@/utils/activity";
import {
  countUpcomingThisWeek,
  type CompletedScheduleItem,
  flattenScheduleItems,
  getFirstName,
  getRecentCompletedBookings,
  getTodaysSchedule,
  getUpcomingBookings,
} from "@/utils/dashboard";
import type { DashboardData } from "@/utils/dashboardShell";
import {
  getInvoices,
  getMonthlyReports,
  getOutstandingThisMonth,
  getPayments,
  getWeekSummary,
} from "@/utils/payments";
import type { BookingFormTravel } from "@/components/booking/BookingForm";
import { getTravelPricing } from "@/utils/booking/regions";
import { getDistanceRates } from "@/utils/booking/travel";

function toBookingFormTravel(
  travel: TravelSetting,
  chargeBy: "package" | "style"
): BookingFormTravel | null {
  const pricing = getTravelPricing(travel, chargeBy);
  switch (pricing.kind) {
    case "none":
      return null;
    case "distance":
      return {
        kind: "distance",
        origin: travel.location.location,
        baseLocation: travel.location,
        ratePerKm: travel.rate_per_km,
        longDistanceRatePerKm: travel.long_distance_rate_per_km,
        longDistanceThresholdKm: travel.long_distance_threshold_km,
        distanceRates: getDistanceRates(travel),
      };
    case "region_fixed":
      return {
        kind: "region_fixed",
        prices: pricing.prices,
        baseLocation: travel.location,
      };
    case "region_per_event":
      return { kind: "region_per_event", baseLocation: travel.location };
    case "hybrid":
      if (!travel.base_region) {
        return {
          kind: "distance",
          origin: travel.location.location,
          baseLocation: travel.location,
          ratePerKm: travel.rate_per_km,
          longDistanceRatePerKm: travel.long_distance_rate_per_km,
          longDistanceThresholdKm: travel.long_distance_threshold_km,
          distanceRates: getDistanceRates(travel),
        };
      }
      return {
        kind: "hybrid",
        origin: travel.location.location,
        baseLocation: travel.location,
        baseRegion: travel.base_region,
        ratePerKm: travel.rate_per_km,
        longDistanceRatePerKm: travel.long_distance_rate_per_km,
        longDistanceThresholdKm: travel.long_distance_threshold_km,
        distanceRates: getDistanceRates(travel),
      };
  }
}

function serializePackage(pkg: WithId<Package>): PackageItem {
  return {
    _id: toIdString(pkg._id),
    name: pkg.name,
    description: pkg.description,
    price: pkg.price,
    deposit: pkg.deposit,
    deposit_type: pkg.deposit_type,
    region_prices: pkg.region_prices,
    sessions: pkg.sessions,
    duration_minutes: pkg.duration_minutes,
    day_mode: pkg.day_mode,
    ...(pkg.walk_in_mode ? { walk_in_mode: pkg.walk_in_mode } : {}),
    order: pkg.order,
    ...(pkg.role ? { role: pkg.role } : {}),
  };
}

function serializeStyle(style: CatalogStyle): StyleItem {
  return {
    _id: style._id,
    name: style.name,
    order: style.order,
    ...(style.role ? { role: style.role } : {}),
    kind: style.kind,
    variants: style.variants,
  };
}

function serializeAddOn(addOn: WithId<AddOn>): AddOnItem {
  return {
    _id: toIdString(addOn._id),
    name: addOn.name,
    ...(addOn.description ? { description: addOn.description } : {}),
    price: addOn.price,
    order: addOn.order,
  };
}

export async function loadDashboardData(
  user: SessionUser
): Promise<DashboardData | null> {
  const userId = toIdString(user._id);
  if (!userId) return null;

  const [
    bookings,
    packages,
    styles,
    styleImages,
    addOns,
    settings,
    reviewDocs,
    reviewedBookingIdList,
    blockedDateDocs,
    blockedSlotDocs,
    timeBlockDocs,
    hotDateDocs,
  ] = await Promise.all([
      bookingModel.find(
        { freelancerUserId: userId },
        { sort: { created_at: -1 } }
      ),
      new PackageModel().find({ user_id: userId }, { sort: { order: 1 } }),
      loadStyleCatalog(userId, getUserRoles(user)),
      new StyleImageModel().getByUserId(userId),
      new AddOnModel().find({ user_id: userId }, { sort: { order: 1 } }),
      new SettingModel().findSettingsByUserId(userId),
      reviewModel.findByFreelancerUserId(userId, 100),
      reviewModel.findReviewedBookingIds(userId),
      blockedDateModel.findByUserId(userId),
      blockedSlotModel.findByUserId(userId),
      timeBlockModel.findByUserId(userId),
      hotDateModel.findByUserId(userId),
    ]);

  if (!settings) return null;

  const chargeBy = settings.charge_by ?? "package";
  const timeSlots: TimeSlot[] = settings.time_slots?.length
    ? settings.time_slots
    : getDefaultTimeSlots(chargeBy);

  const serializedBookings = bookings.map(serializeBooking);
  const now = new Date();
  const scheduleItems = flattenScheduleItems(serializedBookings, now);
  const payment = paymentSettingSchema.parse(settings.payment ?? {});
  const invoice = invoiceSettingSchema.parse(settings.invoice ?? {});

  const username = user.username ?? "";

  let appUrl: string | null = null;
  try {
    appUrl = getAppUrl();
  } catch {
    appUrl = null;
  }
  const freelancerName = user.name?.trim() || username || "us";
  const reviewedBookingIds = new Set(reviewedBookingIdList);
  const completed: CompletedScheduleItem[] = getRecentCompletedBookings(
    scheduleItems,
    3,
    reviewedBookingIds
  ).map((item) => {
    const { clientCountryCode, clientMobile } = item;
    const leaveReviewUrl =
      appUrl && username && clientCountryCode && clientMobile
        ? buildWhatsAppUrl(
            clientCountryCode,
            clientMobile,
            buildReviewRequestMessage({
              clientName: item.clientName,
              freelancerName,
              reviewUrl: buildReviewUrl(appUrl, username, item.bookingId),
              template: settings.messages?.review_request,
            })
          )
        : null;
    return { ...item, leaveReviewUrl };
  });

  const payments = getPayments(serializedBookings);
  const outstanding = getOutstandingThisMonth(serializedBookings, now);

  let notificationsSeenAt = user.notifications_seen_at;
  if (!notificationsSeenAt) {
    notificationsSeenAt = now;
    await new UserModel().markAllNotificationsRead(userId, now);
  }

  return {
    scheduling: getSchedulingMode(user),
    home: {
      firstName: getFirstName(user.name),
      upcomingThisWeek: countUpcomingThisWeek(scheduleItems, now),
      todaysSchedule: getTodaysSchedule(scheduleItems, now),
      upcoming: getUpcomingBookings(scheduleItems, now, 3),
      completed,
      activity: getRecentActivity(serializedBookings, 3),
    },
    payments: {
      week: getWeekSummary(payments, now),
      outstanding: {
        totalRm: outstanding.totalRm,
        clients: outstanding.clients.map(
          ({ countryCode, mobile, ...client }) => ({
            ...client,
            messageUrl:
              countryCode && mobile
                ? buildWhatsAppUrl(
                    countryCode,
                    mobile,
                    buildBalanceReminderMessage({
                      clientName: client.clientName,
                      balanceRm: client.balanceRm,
                      sessionDate: client.sessionDate,
                      bookingUrl:
                        appUrl && username
                          ? buildClientBookingUrl(
                              appUrl,
                              username,
                              client.bookingId
                            )
                          : null,
                    })
                  )
                : null,
          })
        ),
      },
      reports: getMonthlyReports(payments, now),
      recentPayments: payments,
      invoices: getInvoices(serializedBookings, payments),
    },
    bookings: {
      initialBookings: serializedBookings,
      packages: packages.map((pkg) => ({
        _id: toIdString(pkg._id),
        name: pkg.name,
        price: pkg.price ?? 0,
        deposit: pkg.deposit ?? 0,
        regionPrices: pkg.region_prices,
        sessions: getEventSessions(pkg),
        dayMode: getEventDayMode(pkg),
        ...(pkg.role ? { role: pkg.role } : {}),
      })),
      styles: styles.map((style) => ({
        _id: style._id,
        name: style.name,
        ...(style.role ? { role: style.role } : {}),
        kind: style.kind,
        variants: style.variants.map((variant) => ({
          name: variant.name,
          order: variant.order,
          price: variant.price,
          deposit: variant.deposit,
          ...(variant.event_extra_price
            ? { event_extra_price: variant.event_extra_price }
            : {}),
          image_urls: variant.image_urls,
        })),
      })),
      addOns: addOns.map((addOn) => ({
        _id: toIdString(addOn._id),
        name: addOn.name,
        price: addOn.price,
      })),
      chargeBy,
      timeSlots,
      morningCall: settings.morning_call ?? null,
      travel: toBookingFormTravel(settings.travel, chargeBy),
      baseLocation: settings.travel.location,
    },
    packages: {
      initialPackages: packages.map(serializePackage),
      initialStyles: styles.map(serializeStyle),
      initialStyleImages: styleImages.map((img) => ({
        _id: toIdString(img._id),
        url: img.url,
      })),
      initialAddOns: addOns.map(serializeAddOn),
      chargeBy,
      showAddOnPrices: settings.show_add_on_prices ?? true,
    },
    settings: {
      initialSettings: {
        _id: toIdString(settings._id),
        charge_by: settings.charge_by,
        travel: settings.travel,
        payment,
        invoice: {
          company_name: invoice.company_name,
          company_registration_number: invoice.company_registration_number,
          company_logo: invoice.company_logo,
          terms_and_conditions: invoice.terms_and_conditions,
        },
        time_slots: timeSlots,
        schedule: settings.schedule,
        morning_call: settings.morning_call ?? null,
        messages: {
          review_request: settings.messages?.review_request ?? "",
          payment_link: settings.messages?.payment_link ?? "",
        },
        client_info: settings.client_info ?? {},
        booking_requests: settings.booking_requests ?? false,
        show_whatsapp_button: settings.show_whatsapp_button ?? true,
        navigation_app: settings.navigation_app ?? DEFAULT_NAVIGATION_APP,
        max_booking_year: settings.max_booking_year,
      },
      freelancerName,
      isStripeConnected: Boolean(user.is_stripe_connected),
      hasStripeAccount: Boolean(user.stripe_account_id),
    },
    profile: {
      initialProfile: {
        _id: userId,
        email: user.email,
        name: user.name ?? "",
        username,
        mobile: user.mobile ?? "",
        country_code: user.country_code ?? "",
        role: getUserRoles(user)[0] ?? null,
        roles: getUserRoles(user),
        profile_photo_url: user.profile_photo_url ?? "",
        bio: user.bio ?? "",
        social_links: {
          instagram: user.social_links?.instagram ?? "",
          tiktok: user.social_links?.tiktok ?? "",
          threads: user.social_links?.threads ?? "",
          show_instagram: user.social_links?.show_instagram !== false,
          show_tiktok: user.social_links?.show_tiktok !== false,
          show_threads: user.social_links?.show_threads !== false,
          show_whatsapp: user.social_links?.show_whatsapp !== false,
          show_email: user.social_links?.show_email !== false,
        },
      },
      initialReviews: reviewDocs.map(toDashboardReview),
      appUrl,
    },
    blocked: {
      dates: blockedDateDocs.map((doc) => ({
        date: doc.date,
        createdAt: doc.created_at ? new Date(doc.created_at).toISOString() : null,
      })),
      slots: blockedSlotDocs.map(serializeBlockedSlot),
      timeBlocks: timeBlockDocs.map(serializeTimeBlock),
    },
    hotDates: hotDateDocs.map(toHotDateItem),
    bookingUntil: getEffectiveBookingUntil(settings, now),
    notifications: {
      seenAt: new Date(notificationsSeenAt).toISOString(),
      readIds: user.notifications_read_ids ?? [],
    },
  };
}
