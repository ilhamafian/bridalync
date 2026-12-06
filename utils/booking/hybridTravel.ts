import type { RegionId, RegionPrices } from "@/schemas/settingSchema";
import {
  getEventHotDatePrice,
  resolveEffectivePrice,
  type HotDateRate,
} from "@/utils/booking/hotDates";
import { getRegionEventPrice, getRegionLabel } from "@/utils/booking/regions";

export type HybridSessionQuoteInput = {
  clientKey: string;
  /** Null when the venue is outside every Malaysian state. Ignored for walk-in. */
  regionId: RegionId | null;
  date: Date | string;
  walkIn?: boolean;
};

export type HybridEventQuote =
  | {
      ok: true;
      /** Set when at least one session is in the base state (walk-in counts). */
      home: { priceRm: number } | null;
      /** One full event price per state outside the base state, first venue first. */
      states: { regionId: RegionId; label: string; priceRm: number }[];
      inStateSessionKeys: string[];
    }
  | { ok: false; error: string; regionId: RegionId | null };

/** `Nikah & Sanding (Johor)` — the out-of-state event price on a quotation. */
export function hybridStateLineLabel(eventName: string, regionLabel: string) {
  return `${eventName} (${regionLabel})`;
}

/**
 * Hybrid travel for one event. In-state sessions share the home price (hot dates
 * on those dates replace it). Each other state is charged once (a hot date on
 * those dates is added on top). A venue outside Malaysia, or a state with no
 * price, fails the quote.
 */
export function quoteHybridEvent(input: {
  baseRegion: RegionId;
  eventPrice: number;
  regionPrices: RegionPrices | undefined;
  eventId: string;
  sessions: HybridSessionQuoteInput[];
  hotDatePriceMap: Map<string, HotDateRate>;
}): HybridEventQuote {
  const inStateSessionKeys: string[] = [];
  const inStateDates: Array<Date | string> = [];
  const awayDates = new Map<RegionId, Array<Date | string>>();
  const awayOrder: RegionId[] = [];

  for (const session of input.sessions) {
    if (session.walkIn || session.regionId === input.baseRegion) {
      inStateSessionKeys.push(session.clientKey);
      inStateDates.push(session.date);
      continue;
    }
    if (!session.regionId) {
      return {
        ok: false,
        regionId: null,
        error: "This venue is outside the areas we serve.",
      };
    }
    const priceRm = input.regionPrices?.[session.regionId];
    if (priceRm == null) {
      return {
        ok: false,
        regionId: session.regionId,
        error: `We don't serve ${getRegionLabel(session.regionId)} yet.`,
      };
    }
    const dates = awayDates.get(session.regionId);
    if (dates) {
      dates.push(session.date);
    } else {
      awayDates.set(session.regionId, [session.date]);
      awayOrder.push(session.regionId);
    }
  }

  const home =
    inStateSessionKeys.length > 0
      ? {
          priceRm: resolveEffectivePrice(
            input.eventPrice,
            getEventHotDatePrice(
              input.hotDatePriceMap,
              inStateDates,
              input.eventId
            )
          ),
        }
      : null;

  const states = awayOrder.map((regionId) => ({
    regionId,
    label: getRegionLabel(regionId),
    priceRm: getRegionEventPrice(
      input.regionPrices?.[regionId] ?? 0,
      getEventHotDatePrice(
        input.hotDatePriceMap,
        awayDates.get(regionId) ?? [],
        input.eventId
      )
    ),
  }));

  return { ok: true, home, states, inStateSessionKeys };
}

export type HybridQuotationParts = {
  /** Carries the deposit, morning call, and style extras. */
  primary: { name: string; priceRm: number };
  extraLines: { label: string; priceRm: number }[];
  /** Home price plus each state price. Percent deposits use this; distance does not. */
  depositBaseRm: number;
  inStateSessionKeys: string[];
};

/** Splits a hybrid quote into the home line and one line per outside state. */
export function hybridQuotationParts(
  eventName: string,
  quote: Extract<HybridEventQuote, { ok: true }>
): HybridQuotationParts {
  const depositBaseRm =
    (quote.home?.priceRm ?? 0) +
    quote.states.reduce((sum, state) => sum + state.priceRm, 0);
  const toLines = (states: { label: string; priceRm: number }[]) =>
    states.map((state) => ({
      label: hybridStateLineLabel(eventName, state.label),
      priceRm: state.priceRm,
    }));

  if (quote.home) {
    return {
      primary: { name: eventName, priceRm: quote.home.priceRm },
      extraLines: toLines(quote.states),
      depositBaseRm,
      inStateSessionKeys: quote.inStateSessionKeys,
    };
  }

  const [first, ...rest] = quote.states;
  if (!first) {
    return {
      primary: { name: eventName, priceRm: 0 },
      extraLines: [],
      depositBaseRm: 0,
      inStateSessionKeys: [],
    };
  }

  return {
    primary: {
      name: hybridStateLineLabel(eventName, first.label),
      priceRm: first.priceRm,
    },
    extraLines: toLines(rest),
    depositBaseRm,
    inStateSessionKeys: quote.inStateSessionKeys,
  };
}
