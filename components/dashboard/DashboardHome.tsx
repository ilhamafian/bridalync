"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { IconBrandWhatsapp, IconEye } from "@tabler/icons-react";

import { useBookingsTravel } from "@/hooks/use-bookings-travel";

import { ActivityList } from "@/components/dashboard/ActivityList";
import {
  BookingCarousel,
  CardCarousel,
} from "@/components/dashboard/BookingCarousel";
import {
  DayTimeline,
  scheduleItemsToTimelineRows,
} from "@/components/dashboard/DayTimeline";
import { GlassCard } from "@/components/dashboard/GlassCard";
import {
  HomePendingPaymentCard,
  type PendingPaymentItem,
} from "@/components/dashboard/HomePendingPaymentCard";
import {
  HomeRequestCard,
  type HomeRequestItem,
} from "@/components/dashboard/HomeRequestCard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SchedulingMode } from "@/schemas/userSchema";
import type { ActivityItem } from "@/utils/activity";
import type { PaymentLinkMessaging } from "@/utils/booking/messages";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";
import {
  getGreeting,
  type CompletedScheduleItem,
  type ScheduleItem,
} from "@/utils/dashboard";

export type DashboardHomeProps = {
  firstName: string;
  upcomingThisWeek: number;
  todaysSchedule: ScheduleItem[];
  upcoming: ScheduleItem[];
  completed: CompletedScheduleItem[];
  activity: ActivityItem[];
};

/** Local-time greeting; "Hello" until mounted so SSR matches the first client paint. */
function useLocalGreeting() {
  const [greeting, setGreeting] = useState("Hello");
  useEffect(() => {
    setGreeting(getGreeting());
  }, []);
  return greeting;
}

function LeaveReviewButton({ item }: { item: CompletedScheduleItem }) {
  if (!item.leaveReviewUrl) {
    return (
      <Button
        size="lg"
        className="min-h-11 flex-none gap-2 px-4"
        disabled
        title="This client has no phone number"
      >
        <IconBrandWhatsapp className="size-5" />
        Leave Review
      </Button>
    );
  }

  return (
    <Button asChild size="lg" className="min-h-11 flex-none gap-2 px-4">
      <a href={item.leaveReviewUrl} target="_blank" rel="noopener noreferrer">
        <IconBrandWhatsapp className="size-5" />
        Leave Review
      </a>
    </Button>
  );
}

export function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <GlassCard
      className={cn("px-4 py-8 text-center text-sm text-muted-foreground")}
    >
      {children}
    </GlassCard>
  );
}

export function DashboardHome({
  firstName,
  upcomingThisWeek,
  todaysSchedule,
  upcoming,
  completed,
  activity,
  previewUrl,
  scheduling = "slot",
  requests,
  pendingPayments,
  paymentLinkMessaging,
  isActivityUnread,
  onOpenActivity,
  onBookingUpdated,
  onBookingsDeclined,
}: DashboardHomeProps & {
  previewUrl?: string | null;
  /** Drive rows are only loaded for ready-by scheduling. */
  scheduling?: SchedulingMode;
  /** Open booking requests (first 3) and the total; `null` or none hides the section. */
  requests: { items: HomeRequestItem[]; total: number } | null;
  /** Receipts waiting for review (first 3) and the total; `null` or none hides the section. */
  pendingPayments: { items: PendingPaymentItem[]; total: number } | null;
  paymentLinkMessaging: PaymentLinkMessaging;
  isActivityUnread?: (item: ActivityItem) => boolean;
  onOpenActivity?: (item: ActivityItem) => void;
  onBookingUpdated?: (booking: SerializedBooking) => void;
  onBookingsDeclined?: (ids: string[]) => void;
}) {
  const greeting = useLocalGreeting();
  const showToday = todaysSchedule.length > 0;
  const bookings = showToday ? todaysSchedule : upcoming;
  const todayBookingIds = useMemo(
    () => todaysSchedule.map((item) => item.bookingId),
    [todaysSchedule]
  );
  const todayTravel = useBookingsTravel(
    todayBookingIds,
    showToday && scheduling === "dynamic"
  );
  const todayRows = useMemo(
    () => scheduleItemsToTimelineRows(todaysSchedule, todayTravel.byId),
    [todaysSchedule, todayTravel.byId]
  );

  return (
    <div className="flex flex-col gap-4 px-4 md:gap-6 md:px-8">
      <section className="flex flex-col gap-3">
        <div className="pr-36 md:pr-0">
          <h2 className="text-xl font-semibold tracking-tight md:text-2xl">
            {greeting}, {firstName}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            You have {upcomingThisWeek} upcoming booking
            {upcomingThisWeek === 1 ? "" : "s"} this week.
          </p>
        </div>
        {previewUrl ? (
          <div className="flex justify-end">
            <Link
              href={previewUrl}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/60 bg-white/30 px-3 text-xs font-medium text-muted-foreground backdrop-blur-sm transition-colors hover:bg-white/50 hover:text-foreground dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <IconEye className="size-3.5" aria-hidden />
              <span>Preview profile</span>
            </Link>
          </div>
        ) : null}
      </section>

      <div className="flex flex-col gap-4 md:gap-6 @5xl/main:grid @5xl/main:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @5xl/main:items-start @5xl/main:gap-8">
        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          {requests && requests.items.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-medium">
                Booking requests
                <span className="text-muted-foreground">
                  {" "}
                  · {requests.total}
                </span>
              </h3>
              <CardCarousel
                items={requests.items}
                getKey={(item) => item.booking._id}
                seeMoreHref="/dashboard/bookings?filter=requests"
                renderItem={(item, className) => (
                  <HomeRequestCard
                    item={item}
                    className={className}
                    paymentLinkMessaging={paymentLinkMessaging}
                    onBookingUpdated={onBookingUpdated}
                    onBookingsDeclined={onBookingsDeclined}
                  />
                )}
              />
            </section>
          ) : null}

          {pendingPayments && pendingPayments.items.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-medium">
                Pending payments
                <span className="text-muted-foreground">
                  {" "}
                  · {pendingPayments.total}
                </span>
              </h3>
              <CardCarousel
                items={pendingPayments.items}
                getKey={(item) => item.booking._id}
                seeMoreHref="/dashboard/bookings?filter=needs_verification"
                renderItem={(item, className) => (
                  <HomePendingPaymentCard item={item} className={className} />
                )}
              />
            </section>
          ) : null}

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">
              {showToday ? "Today's bookings" : "Upcoming bookings"}
            </h3>
            {bookings.length === 0 ? (
              <EmptyCard>No upcoming bookings.</EmptyCard>
            ) : showToday ? (
              <div className="flex flex-col gap-3">
                <GlassCard className="flex flex-col gap-3 p-4">
                  {todayTravel.status === "loading" ? (
                    <p className="text-sm text-muted-foreground">
                      Checking travel time…
                    </p>
                  ) : null}
                  <DayTimeline rows={todayRows} />
                </GlassCard>
                <Link
                  href="/dashboard/bookings?filter=active&sort=upcoming"
                  scroll={false}
                  className="self-end text-sm font-medium text-primary hover:underline"
                >
                  See more
                </Link>
              </div>
            ) : (
              <BookingCarousel
                items={bookings}
                showDate
                seeMoreHref="/dashboard/bookings?filter=active&sort=upcoming"
              />
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Completed bookings</h3>
            {completed.length === 0 ? (
              <EmptyCard>No completed bookings yet.</EmptyCard>
            ) : (
              <BookingCarousel
                items={completed}
                showDate
                seeMoreHref="/dashboard/bookings?filter=completed&sort=latest"
                renderAction={(item) => <LeaveReviewButton item={item} />}
              />
            )}
          </section>
        </div>

        <section className="flex min-w-0 flex-col gap-3 @5xl/main:sticky @5xl/main:top-4">
          <h3 className="text-sm font-medium">Recent activity</h3>
          {activity.length === 0 ? (
            <EmptyCard>No recent activity yet.</EmptyCard>
          ) : (
            <ActivityList
              items={activity}
              isUnread={isActivityUnread}
              onOpen={onOpenActivity}
            />
          )}
          <Link
            href="/dashboard/notifications"
            scroll={false}
            className="self-end text-sm font-medium text-primary hover:underline"
          >
            See more
          </Link>
        </section>
      </div>
    </div>
  );
}
