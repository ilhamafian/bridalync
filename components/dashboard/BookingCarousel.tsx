"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { HomeBookingCard } from "@/components/dashboard/HomeBookingCard";
import { cn } from "@/lib/utils";
import type { ScheduleItem } from "@/utils/dashboard";

/** Swipeable one-card-per-slide row (CSS scroll-snap) with dots and a "See more" link. */
export function CardCarousel<T>({
  items,
  getKey,
  renderItem,
  seeMoreHref,
  singleSlide = false,
  onActiveChange,
}: {
  items: T[];
  getKey: (item: T) => string;
  /** Rendered as a slide; must accept the slide sizing `className`. */
  renderItem: (item: T, className: string) => React.ReactNode;
  seeMoreHref: string;
  /** One slide per view at every width (no 2- or 3-up on wide screens). */
  singleSlide?: boolean;
  /** Called with the index of the slide in view as the user swipes. */
  onActiveChange?: (index: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [overflowing, setOverflowing] = useState(true);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () =>
      setOverflowing(track.scrollWidth > track.clientWidth + 1);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(track);
    return () => observer.disconnect();
  }, [items.length]);

  // Single-slide carousels (days) size to the slide in view instead of the
  // tallest slide, so a short day doesn't leave empty space under it.
  // The height and `onActiveChange` only follow once the swipe has settled,
  // so nothing re-renders or re-lays out while the finger is moving.
  const [trackHeight, setTrackHeight] = useState<number | null>(null);
  const [settledIndex, setSettledIndex] = useState(0);
  const settleTimerRef = useRef<number | null>(null);
  const onActiveChangeRef = useRef(onActiveChange);

  useEffect(() => {
    onActiveChangeRef.current = onActiveChange;
  }, [onActiveChange]);

  useEffect(
    () => () => {
      if (settleTimerRef.current != null) {
        window.clearTimeout(settleTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    if (!singleSlide) return;
    const track = trackRef.current;
    const slide = track?.children[settledIndex] as HTMLElement | undefined;
    if (!track || !slide) return;

    const style = getComputedStyle(track);
    const padding =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const update = () => setTrackHeight(slide.offsetHeight + padding);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(slide);
    return () => observer.disconnect();
  }, [singleSlide, settledIndex, items.length]);

  function handleScroll() {
    const track = trackRef.current;
    const [first, second] = Array.from(track?.children ?? []) as HTMLElement[];
    if (!track || !first || !second) return;
    const step = second.offsetLeft - first.offsetLeft;
    const index = Math.min(
      Math.max(Math.round(track.scrollLeft / step), 0),
      items.length - 1
    );
    setActiveIndex(index);

    if (!singleSlide) return;
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      setSettledIndex(index);
      onActiveChangeRef.current?.(index);
    }, 120);
  }

  function scrollToIndex(index: number) {
    const slide = trackRef.current?.children[index] as HTMLElement | undefined;
    slide?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
  }

  return (
    <div className="@container/carousel flex flex-col gap-3">
      <div
        ref={trackRef}
        onScroll={handleScroll}
        className={cn(
          "-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 no-scrollbar py-1 md:-mx-1 md:scroll-px-1 md:px-1",
          singleSlide &&
            "items-start overflow-y-hidden transition-[height] duration-200 ease-out"
        )}
        style={
          singleSlide && trackHeight !== null
            ? { height: trackHeight }
            : undefined
        }
      >
        {items.map((item) => (
          <Fragment key={getKey(item)}>
            {renderItem(
              item,
              singleSlide
                ? "w-full shrink-0 snap-start"
                : "w-full shrink-0 snap-start @xl/carousel:w-[calc((100%-0.75rem)/2)] @5xl/carousel:w-[calc((100%-1.5rem)/3)]"
            )}
          </Fragment>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center">
        <span />
        {items.length > 1 && overflowing ? (
          <div className="flex items-center gap-1.5">
            {items.map((item, index) => (
              <button
                key={getKey(item)}
                type="button"
                onClick={() => scrollToIndex(index)}
                aria-label={`Show item ${index + 1} of ${items.length}`}
                aria-current={index === activeIndex}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  index === activeIndex
                    ? "w-4 bg-foreground/70"
                    : "w-1.5 bg-foreground/25"
                )}
              />
            ))}
          </div>
        ) : (
          <span />
        )}
        <Link
          href={seeMoreHref}
          scroll={false}
          className="justify-self-end text-sm font-medium text-primary hover:underline"
        >
          See more
        </Link>
      </div>
    </div>
  );
}

export function BookingCarousel<T extends ScheduleItem>({
  items,
  showDate = false,
  seeMoreHref,
  renderAction,
}: {
  items: T[];
  showDate?: boolean;
  seeMoreHref: string;
  /** Replaces the default Navigate button on each card. */
  renderAction?: (item: T) => React.ReactNode;
}) {
  return (
    <CardCarousel
      items={items}
      getKey={(item) => `${item.bookingId}-${item.startsAtMs}`}
      seeMoreHref={seeMoreHref}
      renderItem={(item, className) => (
        <HomeBookingCard
          item={item}
          showDate={showDate}
          action={renderAction?.(item)}
          className={className}
        />
      )}
    />
  );
}
