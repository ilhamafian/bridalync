"use client";

import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type EventOption = { _id: string; name: string };

/**
 * The menu is portaled outside the sheet, and the sheet blocks wheel/touch
 * scrolling anywhere but inside itself. Keep those events from reaching the
 * sheet's blocker so a long list can still scroll.
 */
function allowMenuScroll(node: HTMLDivElement | null) {
  if (!node) return;
  const stop = (event: Event) => event.stopPropagation();
  node.addEventListener("wheel", stop);
  node.addEventListener("touchmove", stop);
}

/**
 * "Available for" picker for an add-on. An empty list = every event.
 * "All events" sits at the top; picking specific events switches it off.
 */
export function AddOnEventsField({
  events,
  value,
  onChange,
  className,
}: {
  events: EventOption[];
  value: string[];
  onChange: (next: string[]) => void;
  className?: string;
}) {
  const selected = value.filter((id) => events.some((event) => event._id === id));
  const allEvents = selected.length === 0;
  const summary = allEvents
    ? "All events"
    : selected
        .map((id) => events.find((event) => event._id === id)?.name)
        .filter(Boolean)
        .join(", ");

  return (
    // Not modal: this lives in a bottom sheet. A modal menu disables pointer events
    // on the sheet, so a click outside it fell through to the sheet's overlay and
    // closed the sheet along with the menu.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            "h-10 w-full justify-between gap-2 px-3 text-sm font-normal",
            className
          )}
        >
          <span className="truncate">{summary}</span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72"
        ref={allowMenuScroll}
      >
        <DropdownMenuCheckboxItem
          checked={allEvents}
          className="min-h-9 text-sm"
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={() => onChange([])}
        >
          All events
        </DropdownMenuCheckboxItem>
        {events.length > 0 ? <DropdownMenuSeparator /> : null}
        {events.map((event) => (
          <DropdownMenuCheckboxItem
            key={event._id}
            checked={selected.includes(event._id)}
            className="min-h-9 text-sm"
            onSelect={(item) => item.preventDefault()}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...selected, event._id]
                  : selected.filter((id) => id !== event._id)
              )
            }
          >
            {event.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
