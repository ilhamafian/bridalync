export type BookingTermsChargeBasis = "per_booking" | "per_person";
export type BookingTermsChargeMethod = "flat" | "distance" | "quoted";

export type BookingTermsInput = {
  businessName: string;
  registration: string;
  deposit: {
    paymentDeadline: "agreed";
  };
  cancellation: {
    enabled: boolean;
    depositForfeitureEnabled: boolean;
    forfeitureWindowDays: number | null;
  };
  lateArrival: {
    enabled: boolean;
    gracePeriodMinutes: number | null;
    feeAmount: number | null;
    intervalMinutes: number | null;
  };
  morningCall: {
    enabled: boolean;
    cutoffTime: string;
    feeAmount: number | null;
    chargeBasis: BookingTermsChargeBasis;
  };
  travel: {
    enabled: boolean;
    chargeMethod: BookingTermsChargeMethod;
    feeAmount: number | null;
    includeTolls: boolean;
    includeParking: boolean;
    includeAccommodation: boolean;
  };
};

export type BookingTermsClause = {
  title: string;
  paragraphs: string[];
};

export type BookingTermsDocument = {
  title: string;
  businessName: string;
  registration: string | null;
  intro: string;
  clauses: BookingTermsClause[];
};

export const BOOKING_TERMS_FILENAME = "bridalync-booking-terms.pdf";

export function defaultBookingTermsInput(): BookingTermsInput {
  return {
    businessName: "",
    registration: "",
    deposit: {
      paymentDeadline: "agreed",
    },
    cancellation: {
      enabled: true,
      depositForfeitureEnabled: true,
      forfeitureWindowDays: 7,
    },
    lateArrival: {
      enabled: true,
      gracePeriodMinutes: 15,
      feeAmount: 30,
      intervalMinutes: 30,
    },
    morningCall: {
      enabled: true,
      cutoffTime: "07:00",
      feeAmount: 50,
      chargeBasis: "per_booking",
    },
    travel: {
      enabled: false,
      chargeMethod: "flat",
      feeAmount: null,
      includeTolls: false,
      includeParking: false,
      includeAccommodation: false,
    },
  };
}

export function formatBusinessRegistration(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^ssm\b/i.test(trimmed) ? trimmed : `SSM ${trimmed}`;
}

const TITLE = "TERMS & CONDITIONS";
const INTRO =
  "Thank you for choosing our services. Please read these Terms & Conditions carefully before confirming your booking. By confirming your booking, you acknowledge that you have read, understood and agreed to the following terms.";

const PROPORTIONATE =
  "Any amount retained must be reasonable and proportionate to the circumstances. Nothing in this clause permits the imposition of an unreasonable penalty or restricts the client's rights under applicable Malaysian law.";

function clause(title: string, paragraphs: string[]): BookingTermsClause {
  return { title, paragraphs };
}

function isPositive(value: number | null): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

function isWholeNumber(value: number | null, min: number): value is number {
  return (
    value != null &&
    Number.isInteger(value) &&
    value >= min &&
    value <= 10000
  );
}

export function formatCutoffTime(value: string): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2];
  const period = hours >= 12 ? "pm" : "am";
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${period}`;
}

export function formatRm(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const text = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2);
  return `RM${text}`;
}

function countPhrase(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function forfeitureApplies(input: BookingTermsInput) {
  return (
    input.cancellation.enabled &&
    input.cancellation.depositForfeitureEnabled
  );
}

export function isBookingTermsReady(input: BookingTermsInput): boolean {
  if (!input.businessName.trim()) return false;

  if (
    forfeitureApplies(input) &&
    !isWholeNumber(input.cancellation.forfeitureWindowDays, 1)
  ) {
    return false;
  }

  if (input.lateArrival.enabled) {
    if (!isWholeNumber(input.lateArrival.gracePeriodMinutes, 0)) return false;
    if (!isPositive(input.lateArrival.feeAmount)) return false;
    if (!isWholeNumber(input.lateArrival.intervalMinutes, 1)) return false;
  }

  if (input.morningCall.enabled) {
    if (!formatCutoffTime(input.morningCall.cutoffTime)) return false;
    if (!isPositive(input.morningCall.feeAmount)) return false;
  }

  if (input.travel.enabled) {
    if (
      input.travel.chargeMethod !== "quoted" &&
      !isPositive(input.travel.feeAmount)
    ) {
      return false;
    }
  }

  return true;
}

function depositClause(): BookingTermsClause {
  return clause("Deposit & Payment", [
    "A deposit of the amount stated in the quotation is required to secure the booking, unless otherwise stated in the quotation.",
    "The deposit will be deducted from the total service fee.",
    "The remaining balance must be settled by the payment deadline specified in the quotation or booking confirmation.",
    "Any additional services, expenses or charges not included in the original quotation will be communicated to the client and must be agreed upon before they are incurred.",
    "Failure to complete payment within the agreed timeframe may result in cancellation of the booking after reasonable notice.",
  ]);
}

function cancellationClause(input: BookingTermsInput): BookingTermsClause {
  const paragraphs = [
    "Clients who wish to cancel their booking must notify the artist in writing as soon as reasonably practicable.",
  ];
  const days = input.cancellation.forfeitureWindowDays;

  if (forfeitureApplies(input) && isWholeNumber(days, 1)) {
    paragraphs.push(
      `If the client cancels within ${countPhrase(days, "day")} before the scheduled appointment, the deposit paid may be retained as reasonable compensation for the reserved appointment slot, preparation, administrative commitments and potential loss of business arising from the cancellation.`,
      "If the client cancels outside this period, the deposit will be refunded, less any reasonable costs or expenses already incurred that are directly attributable to the booking, where applicable."
    );
  } else {
    paragraphs.push(
      "If the client cancels, the deposit will be refunded, less any reasonable costs or expenses already incurred that are directly attributable to the booking, where applicable."
    );
  }

  paragraphs.push(PROPORTIONATE);
  return clause("Cancellation by Client", paragraphs);
}

function cancelInstead(
  cancellationNumber: number | null,
  withClause: string,
  withoutClause: string
) {
  return cancellationNumber == null
    ? withoutClause
    : withClause.replace("{clause}", String(cancellationNumber));
}

function reschedulingClause(cancellationNumber: number | null): BookingTermsClause {
  return clause("Rescheduling", [
    "Rescheduling requests must be submitted in writing and are subject to the artist's availability.",
    "Clients may reschedule their booking once without an additional rescheduling fee, provided the request is made at least 7 days before the original appointment date.",
    "The deposit may be transferred to the new appointment date, subject to approval and availability.",
    "Further rescheduling requests, requests made less than 7 days before the appointment, or changes involving peak-season dates may incur additional charges, which will be communicated and agreed upon before confirmation.",
    cancelInstead(
      cancellationNumber,
      "If the artist is unable to accommodate the requested new date and the client chooses to cancel, the cancellation policy under Clause {clause} will apply.",
      "If the artist is unable to accommodate the requested new date and the client chooses to cancel, payments received for services that will not be provided will be refunded, less any reasonable costs already incurred."
    ),
  ]);
}

function lateArrivalClause(
  input: BookingTermsInput,
  cancellationNumber: number | null
): BookingTermsClause {
  const { gracePeriodMinutes, feeAmount, intervalMinutes } = input.lateArrival;
  const paragraphs = [
    "Clients are expected to be ready at the agreed appointment time.",
  ];

  if (isWholeNumber(gracePeriodMinutes, 0)) {
    paragraphs.push(
      `A grace period of ${countPhrase(gracePeriodMinutes, "minute")} is provided.`
    );
  }

  if (isPositive(feeAmount) && isWholeNumber(intervalMinutes, 1)) {
    paragraphs.push(
      `Delays beyond the grace period may incur a waiting charge of ${formatRm(feeAmount)} for every additional ${countPhrase(intervalMinutes, "minute")} of waiting time. Waiting charges will be calculated based on completed intervals.`
    );
  }

  paragraphs.push(
    "If the client's delay affects the artist's subsequent appointments or schedule, the artist may reasonably adjust the remaining service duration after informing the client.",
    cancelInstead(
      cancellationNumber,
      "Where the delay makes it impractical to complete the service, the artist may terminate the appointment and apply the cancellation policy under Clause {clause}, subject to the circumstances and applicable law.",
      "Where the delay makes it impractical to complete the service, the artist may end the appointment. Payments for services that will not be provided will be handled fairly, taking into account the circumstances and applicable Malaysian law."
    )
  );

  return clause("Punctuality & Late Arrival", paragraphs);
}

function morningCallClause(input: BookingTermsInput): BookingTermsClause {
  const cutoff = formatCutoffTime(input.morningCall.cutoffTime);
  const fee = input.morningCall.feeAmount;
  const basis =
    input.morningCall.chargeBasis === "per_person"
      ? "per person"
      : "per booking";
  const paragraphs: string[] = [];

  if (cutoff && isPositive(fee)) {
    paragraphs.push(
      `Appointments scheduled to commence before ${cutoff} will incur an additional morning-call surcharge of ${formatRm(fee)} ${basis}.`
    );
  }

  paragraphs.push(
    "The surcharge will be included in the quotation and communicated to the client before the booking is confirmed.",
    "Any changes to the agreed appointment start time that result in the surcharge becoming applicable will be communicated to the client for agreement before the revised booking is confirmed."
  );

  return clause("Morning-Call Surcharge", paragraphs);
}

function travelExtrasSentence(input: BookingTermsInput["travel"]): string | null {
  const items = [
    input.includeTolls ? "Tolls" : null,
    input.includeParking ? "Parking" : null,
    input.includeAccommodation ? "Accommodation" : null,
  ].filter((item): item is string => item != null);

  if (items.length === 0) return null;
  const [first, ...rest] = items;
  const label =
    rest.length === 0
      ? first
      : rest.length === 1
        ? `${first} and ${rest[0].toLowerCase()}`
        : `${first}, ${rest
            .slice(0, -1)
            .map((item) => item.toLowerCase())
            .join(", ")} and ${rest[rest.length - 1].toLowerCase()}`;

  return `${label} may be charged separately where applicable and disclosed to the client in advance.`;
}

function travelClause(input: BookingTermsInput): BookingTermsClause {
  const travel = input.travel;
  const paragraphs = [
    "Travel charges will apply and will be included in the quotation or booking confirmation.",
  ];

  if (travel.chargeMethod === "quoted") {
    paragraphs.push(
      "Transportation expenses will be quoted individually and agreed before the booking is confirmed."
    );
  } else if (travel.chargeMethod === "distance") {
    paragraphs.push(
      isPositive(travel.feeAmount)
        ? `The travel fee is ${formatRm(travel.feeAmount)} per km.`
        : "The travel fee is calculated by distance, as stated in the quotation."
    );
  } else {
    paragraphs.push(
      isPositive(travel.feeAmount)
        ? `The travel fee is a fixed charge of ${formatRm(travel.feeAmount)}.`
        : "The travel fee is a fixed charge, as stated in the quotation."
    );
  }

  const extras = travelExtrasSentence(travel);
  if (extras) paragraphs.push(extras);

  paragraphs.push(
    "Any changes to the agreed service location may result in additional charges, subject to the client's agreement.",
    "Clients are responsible for ensuring that the service location is accessible and provides suitable working conditions, including adequate lighting, seating, space and reasonable cleanliness."
  );

  return clause("Travel & Service Location", paragraphs);
}

function fixedClauses(): BookingTermsClause[] {
  return [
    clause("Services & Additional Requests", [
      "The quoted price covers only the services explicitly stated in the booking confirmation.",
      "Requests for additional makeup looks, hijab styles, additional clients, touch-ups, changes in styling requirements, extended service hours or other services not included in the original quotation may incur additional charges.",
      "Additional services will only be provided subject to availability and the client's agreement to the revised charges.",
    ]),
    clause("Client Responsibilities & Preparation", [
      "Clients are responsible for communicating their preferences, requirements and expectations before the appointment.",
      "Clients are expected to follow any preparation instructions provided by the artist to ensure that the service can be completed within the scheduled timeframe.",
      "For makeup services, clients are encouraged to arrive with a clean face and disclose any known allergies, skin sensitivities or relevant conditions.",
      "For hijab styling services, clients must prepare any required hijabs, garments, accessories or other materials unless otherwise agreed.",
      "Any significant changes to the client's requirements on the appointment day may affect the services provided, duration and final charges.",
    ]),
    clause("Allergies, Skin Sensitivities & Product Reactions", [
      "Clients must inform the artist of any known allergies, skin sensitivities or previous adverse reactions to cosmetics, skincare, adhesives or styling products before the service begins.",
      "The artist will take reasonable care when selecting and applying products and will consider relevant information disclosed by the client.",
      "Clients may request a patch test before the appointment, where appropriate.",
      "The artist cannot guarantee that a product will not cause an allergic reaction or irritation. However, nothing in this clause excludes responsibility for negligence, failure to exercise reasonable care or any liability that cannot lawfully be excluded.",
    ]),
    clause("Artist Cancellation & Unforeseen Circumstances", [
      "If the artist is unable to fulfil the booking due to illness, accident, emergency or other unforeseen circumstances, the client will be notified as soon as reasonably practicable.",
      "Where possible, the artist may offer a suitable replacement, subject to the client's approval.",
      "If a replacement cannot be arranged or the client does not accept the proposed replacement, payments received for services that will not be provided will be refunded.",
      "Neither party will be held responsible for failure or delay caused by circumstances beyond their reasonable control, provided reasonable efforts are made to minimise the impact.",
      "Any payments relating to services not performed will be handled fairly, taking into account applicable laws and the circumstances.",
    ]),
    clause("Photography & Social Media", [
      "The artist may request permission to photograph or record the completed makeup or hijab styling for portfolio, promotional or social media purposes.",
      "Photographs or videos identifying the client will only be published with the client's consent.",
      "Clients may decline photography or publication without affecting the services provided.",
    ]),
    clause("Hygiene & Safety", [
      "The artist is committed to maintaining reasonable hygiene and sanitation standards for tools, brushes, equipment and products used during the service.",
      "Clients must inform the artist of any contagious illness or condition that may pose a health or safety risk before the appointment.",
      "Where necessary, the artist may postpone or decline a service to protect the health and safety of either party. Any payments, rescheduling arrangements or cancellation charges will be handled reasonably according to the circumstances.",
    ]),
    clause("Service Quality & Concerns", [
      "The artist aims to provide all services with reasonable care and skill.",
      "If a client has any concerns regarding the service provided, the client should communicate them to the artist as soon as reasonably practicable so that the issue can be assessed and, where appropriate, a reasonable solution can be offered.",
      "Nothing in these Terms & Conditions excludes or restricts any rights or remedies available to the client under applicable Malaysian law.",
    ]),
    clause("Amendments & Additional Agreements", [
      "Any changes to the confirmed booking, including service details, appointment date, time, location or charges, must be agreed upon by both parties in writing.",
      "Any special arrangements agreed upon between the client and the artist will form part of the booking agreement.",
    ]),
    clause("Acceptance of Terms", [
      "By confirming the booking, the client acknowledges that they have read, understood and agreed to these Terms & Conditions.",
      "These Terms & Conditions, together with the quotation and booking confirmation, form the agreement between the client and the artist for the booked services.",
    ]),
  ];
}

export function buildBookingTermsDocument(
  input: BookingTermsInput
): BookingTermsDocument {
  const clauses: BookingTermsClause[] = [
    clause("Booking & Confirmation", [
      "All bookings are subject to availability.",
      "A booking is considered confirmed once the client has accepted the quotation, agreed to these Terms & Conditions and paid the required deposit, where applicable.",
      "Until the booking is confirmed, the requested appointment date and time are not guaranteed.",
      "The booking confirmation will specify the agreed services, appointment date, time, location, total charges, deposit amount and any additional arrangements.",
    ]),
  ];

  clauses.push(depositClause());

  let cancellationNumber: number | null = null;
  if (input.cancellation.enabled) {
    cancellationNumber = clauses.length + 1;
    clauses.push(cancellationClause(input));
  }

  clauses.push(reschedulingClause(cancellationNumber));

  if (input.lateArrival.enabled) {
    clauses.push(lateArrivalClause(input, cancellationNumber));
  }
  if (input.morningCall.enabled) clauses.push(morningCallClause(input));

  const fixed = fixedClauses();
  const services = fixed[0];
  if (services) clauses.push(services);
  if (input.travel.enabled) clauses.push(travelClause(input));
  clauses.push(...fixed.slice(1));

  return {
    title: TITLE,
    businessName: input.businessName.trim(),
    registration: formatBusinessRegistration(input.registration),
    intro: INTRO,
    clauses,
  };
}

export function renderBookingTerms(document: BookingTermsDocument): string {
  const identity = [document.businessName, document.registration].filter(
    (line): line is string => Boolean(line)
  );
  const heading = [document.title];
  if (identity.length > 0) heading.push("", ...identity);

  const body = document.clauses
    .map(
      (item, index) =>
        `${index + 1}. ${item.title}\n\n${item.paragraphs.join("\n\n")}`
    )
    .join("\n\n");

  return `${heading.join("\n")}\n\n${document.intro}\n\n${body}`;
}

export function buildBookingTerms(input: BookingTermsInput): string {
  return renderBookingTerms(buildBookingTermsDocument(input));
}
