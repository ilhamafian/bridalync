/**
 * Add-ons can be limited to certain events (`package_ids`). Missing or empty
 * = available for every event.
 */

type AddOnEventScope = { package_ids?: string[] | null };

export function isAddOnForAllEvents(addOn: AddOnEventScope): boolean {
  return !addOn.package_ids || addOn.package_ids.length === 0;
}

/**
 * Whether an add-on is offered for an event. No event (a one-off "Others"
 * booking, or none picked yet) only gets the add-ons open to every event.
 */
export function isAddOnAvailableForEvent(
  addOn: AddOnEventScope,
  eventId: string | null | undefined
): boolean {
  if (isAddOnForAllEvents(addOn)) return true;
  return Boolean(eventId) && addOn.package_ids!.includes(eventId!);
}

/** Short label for a list card: "All events" or the event names. */
export function describeAddOnEvents(
  addOn: AddOnEventScope,
  events: { _id: string; name: string }[]
): string {
  if (isAddOnForAllEvents(addOn)) return "All events";
  const names = addOn
    .package_ids!.map((id) => events.find((event) => event._id === id)?.name)
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(", ") : "All events";
}
