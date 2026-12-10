"use client";

import { useEffect, useMemo, useState } from "react";

import type { SessionTravelEstimate } from "@/utils/booking/sessionTravel";

export function useBookingsTravel(bookingIds: string[], enabled = true) {
  const idsKey = useMemo(
    () => [...new Set(bookingIds)].sort().join(","),
    [bookingIds]
  );
  const [byId, setById] = useState<Record<string, SessionTravelEstimate[]>>(
    {}
  );
  const [status, setStatus] = useState<"idle" | "loading" | "ready">("idle");

  useEffect(() => {
    if (!enabled || !idsKey) {
      setById({});
      setStatus("idle");
      return;
    }
    const ids = idsKey.split(",");
    let cancelled = false;
    setStatus("loading");
    void Promise.all(
      ids.map(async (id) => {
        const response = await fetch(
          `/api/bookings/${encodeURIComponent(id)}/travel`
        );
        const data = (await response.json().catch(() => ({}))) as {
          sessions?: SessionTravelEstimate[];
        };
        if (!response.ok) return [id, [] as SessionTravelEstimate[]] as const;
        return [id, data.sessions ?? []] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        setById(Object.fromEntries(entries));
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setById({});
        setStatus("ready");
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, idsKey]);

  return { byId, status };
}
