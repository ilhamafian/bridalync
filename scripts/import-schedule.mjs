// Imports a notes-app schedule onto one stylist's account.
//
//   node --env-file=.env.production scripts/import-schedule.mjs --email stylist@example.com --file notes.txt
//   node --env-file=.env.production scripts/import-schedule.mjs --email stylist@example.com --apply < notes.txt
//
// Nothing is written until --apply. Running it again skips lines already imported.
//
// One booking per line, the way the notes are usually written:
//
//   27/3/27 - Alisya 6:30am bukit rangin aman (1pax)
//   7/11 - Nisa 7:30am walkin (1pax)
//   12/12 - Faziera bera 9:30am (1pax)
//   21/11 - Lokanusa (3pax)
//
// Date is D/M, D/M/YY, or D/M/YYYY. A missing year is the current year.
// The time can follow the name or the place. "walkin" uses her saved address.
// The end time is one of her slot lengths after the start (usually 2 hours).
// Price is RM0 and there is no phone, so she can fill those in afterwards.
// A line with no time or no place is shown and held back until
// --allow-missing-time or --allow-missing-place is passed.
//
// --event Name     event title (default follows her role, otherwise Makeup)
// --oauth-env .env file to read Google client id/secret from when the env
//                  file has none, so the calendar copy can refresh its token.
//                  The calendar connection is never deleted from here.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";

const CONTACT_EMAIL = "imported@bridalync.app";
const NOTE_PREFIX = "Imported schedule note:";
const TIMEZONE = "Asia/Kuala_Lumpur";
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const HOLDING = new Set(["pending", "confirmed", "completed"]);

const STATE_NAME_TO_REGION = [
  ["kuala lumpur", "klang_valley"],
  ["putrajaya", "klang_valley"],
  ["selangor", "klang_valley"],
  ["negeri sembilan", "negeri_sembilan"],
  ["melaka", "melaka"],
  ["malacca", "melaka"],
  ["johor", "johor"],
  ["perak", "perak"],
  ["pahang", "pahang"],
  ["kedah", "kedah"],
  ["penang", "penang"],
  ["pinang", "penang"],
  ["perlis", "perlis"],
  ["kelantan", "kelantan"],
  ["terengganu", "terengganu"],
  ["sabah", "sabah"],
  ["sarawak", "sarawak"],
  ["labuan", "labuan"],
];

const EVENT_BY_ROLE = {
  makeupartist: "Makeup",
  hairstylist: "Hair",
  hijabstylist: "Hijab",
  groomstylist: "Groom styling",
  brideassistant: "Bridal assistance",
};

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const selfTest = args.includes("--self-test");
const allowMissingTime = args.includes("--allow-missing-time");
const allowMissingPlace = args.includes("--allow-missing-place");

function option(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} needs a value`);
  }
  return value;
}

function regionFromStateName(stateName) {
  const normalized = stateName.toLowerCase();
  for (const [name, regionId] of STATE_NAME_TO_REGION) {
    if (normalized.includes(name)) return regionId;
  }
  return null;
}

function regionFromAddress(address) {
  const state = address.addressComponents?.find((component) =>
    component.types.includes("administrative_area_level_1")
  );
  if (!state) return null;
  return regionFromStateName(state.longText) ?? regionFromStateName(state.shortText);
}

function localityOf(address) {
  const component = address?.addressComponents?.find(
    (item) =>
      item.types.includes("locality") || item.types.includes("postal_town")
  );
  return component?.longText?.trim() || null;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function minutesToHhmm(total) {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function hhmmToMinutes(hhmm) {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
}

function dateKeyOf(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function dateKeyFromDate(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function todayKey(now = new Date()) {
  return dateKeyFromDate(now);
}

function rangesOverlap(leftStart, leftEnd, rightStart, rightEnd) {
  return leftStart < rightEnd && rightStart < leftEnd;
}

function slotLengthMinutes(slots) {
  const lengths = (slots ?? [])
    .map((slot) => hhmmToMinutes(slot.endTime) - hhmmToMinutes(slot.startTime))
    .filter((length) => length > 0 && length < 24 * 60);
  if (lengths.length === 0) return 120;
  const first = lengths[0];
  return lengths.every((length) => length === first) ? first : 120;
}

function earliestSlotStart(slots) {
  const starts = (slots ?? [])
    .map((slot) => slot.startTime)
    .filter((value) => /^\d{2}:\d{2}$/.test(value))
    .sort();
  return starts[0] ?? "04:00";
}

/**
 * One notes line into a schedule row. `warnings` collects guesses (a time
 * written "on", a missing time). Throws when the line is not a booking.
 */
export function parseScheduleLine(raw, { now = new Date(), durationMinutes = 120, fallbackStart = "04:00" } = {}) {
  const warnings = [];
  const cleaned = raw.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
  if (!cleaned || cleaned.startsWith("#")) return null;

  const line = cleaned.replace(/^[-*•·]+\s*/, "").trim();
  const dateMatch = line.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-–—]\s*(.+)$/);
  if (!dateMatch) {
    throw new Error(`Could not read a date at the start of "${line}"`);
  }

  const day = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const yearToken = dateMatch[3];
  let year;
  if (!yearToken) year = Number(todayKey(now).slice(0, 4));
  else if (yearToken.length === 2) year = 2000 + Number(yearToken);
  else year = Number(yearToken);

  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    throw new Error(`"${day}/${month}/${year}" is not a real date`);
  }

  let rest = dateMatch[4].trim();
  let pax = 1;
  const paxMatch = rest.match(/\(\s*(\d+)\s*pax\s*\)|\b(\d+)\s*pax\b/i);
  if (paxMatch) {
    pax = Number(paxMatch[1] ?? paxMatch[2]);
    rest = `${rest.slice(0, paxMatch.index)} ${rest.slice(paxMatch.index + paxMatch[0].length)}`.trim();
  }
  if (!Number.isInteger(pax) || pax < 1 || pax > 10) {
    throw new Error(`Pax must be from 1 to 10 ("${line}")`);
  }

  const timeMatch = rest.match(/(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm|on)\b/i);
  let name;
  let place = "";
  let start = null;
  if (!timeMatch) {
    name = rest.replace(/\s+/g, " ").trim();
    warnings.push(`No time in the note. Would use ${fallbackStart}.`);
  } else {
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2] ?? "0");
    const meridiem = timeMatch[3].toLowerCase();
    if (hour < 1 || hour > 12 || minute > 59) {
      throw new Error(`Could not read the time in "${line}"`);
    }
    let hours = hour % 12;
    if (meridiem === "pm") hours += 12;
    if (meridiem === "on") {
      warnings.push(`The note says "${timeMatch[0].trim()}", read as ${minutesToHhmm(hours * 60 + minute)}.`);
    }
    start = minutesToHhmm(hours * 60 + minute);

    const before = rest.slice(0, timeMatch.index).trim();
    const after = rest.slice(timeMatch.index + timeMatch[0].length).trim();
    if (after) {
      name = before;
      place = after;
    } else {
      const parts = before.split(/\s+/).filter(Boolean);
      name = parts[0] ?? "";
      place = parts.slice(1).join(" ");
    }
  }

  name = name.replace(/\s+/g, " ").trim();
  place = place.replace(/\s+/g, " ").replace(/[.,]+$/g, "").trim();
  if (!name) throw new Error(`No client name in "${line}"`);

  const walkIn = /^walk[\s-]?in$/i.test(place);
  if (walkIn) place = "";

  let end = null;
  if (start) {
    const endMinutes = hhmmToMinutes(start) + durationMinutes;
    if (endMinutes >= 24 * 60) {
      throw new Error(`${name}'s session would run past midnight`);
    }
    end = minutesToHhmm(endMinutes);
  }

  const normalized = line.replace(/\s+/g, " ");
  return {
    raw: normalized,
    name,
    place,
    walkIn,
    pax,
    year,
    month,
    day,
    dateKey: dateKeyOf(year, month, day),
    start,
    end,
    warnings,
  };
}

function parseSchedule(text, options) {
  const rows = [];
  const errors = [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const visible = line.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
    if (!visible) continue;
    try {
      const row = parseScheduleLine(line, options);
      if (row) rows.push(row);
    } catch (error) {
      errors.push(`Line ${index + 1}: ${error.message}`);
    }
  }
  return { rows, errors };
}

function assertParseSamples() {
  const now = new Date("2026-12-03T15:00:00.000Z");
  const options = { now, durationMinutes: 120, fallbackStart: "04:00" };
  const samples = [
    ["27/3/27 - Alisya 6:30am bukit rangin aman (1pax)", "Alisya", "bukit rangin aman", "06:30", "08:30", 1, "2027-03-27", false],
    ["27/3/27 - Azra 11:30am taman tas (3pax)", "Azra", "taman tas", "11:30", "13:30", 3, "2027-03-27", false],
    ["7/11 - Nisa 7:30am walkin (1pax)", "Nisa", "", "07:30", "09:30", 1, "2026-11-07", true],
    ["12/12 - Faziera bera 9:30am (1pax)", "Faziera", "bera", "09:30", "11:30", 1, "2026-12-12", false],
    ["12/12 - Mira 5:30pm swissbell (1pax)", "Mira", "swissbell", "17:30", "19:30", 1, "2026-12-12", false],
    ["3/12 - Anis 3:30on taman dato rashid (1pax)", "Anis", "taman dato rashid", "03:30", "05:30", 1, "2026-12-03", false],
    ["21/11 - Lokanusa (3pax)", "Lokanusa", "", null, null, 3, "2026-11-21", false],
    ["27/12 - Lieza 5:40am tanjung lumpur (2pax)", "Lieza", "tanjung lumpur", "05:40", "07:40", 2, "2026-12-27", false],
  ];
  for (const [line, name, place, start, end, pax, dateKey, walkIn] of samples) {
    const row = parseScheduleLine(line, options);
    const actual = [row.name, row.place, row.start, row.end, row.pax, row.dateKey, row.walkIn];
    const expected = [name, place, start, end, pax, dateKey, walkIn];
    if (actual.join("|") !== expected.join("|")) {
      throw new Error(`Parse mismatch for "${line}": ${actual.join(" / ")}`);
    }
  }
  const anis = parseScheduleLine(samples[5][0], options);
  if (!anis.warnings.length) throw new Error("Expected a warning for 3:30on");
  const lokanusa = parseScheduleLine(samples[6][0], options);
  if (!lokanusa.warnings.length) throw new Error("Expected a warning for a missing time");
}

function readNotes() {
  const inline = option("--text");
  if (inline) return inline;
  const file = option("--file");
  if (file) return readFileSync(file, "utf8");
  if (process.stdin.isTTY) {
    throw new Error("Pass --file notes.txt, --text \"...\", or pipe the notes in.");
  }
  return readFileSync(0, "utf8");
}

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set to sync Google Calendar");
  return createHash("sha256").update(secret).digest();
}

function decryptJson(token) {
  const buffer = Buffer.from(token, "base64url");
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8"));
}

function sealWithIv(value, iv = randomBytes(12)) {
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(value), "utf8")),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function openToken(value) {
  if (!value) return null;
  try {
    return decryptJson(value)?.token ?? null;
  } catch {
    return null;
  }
}

function readOauthCredentials() {
  const fromEnv = {
    clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
  };
  if (fromEnv.clientId && fromEnv.clientSecret) return fromEnv;

  const file = option("--oauth-env");
  if (!file) return fromEnv;
  const text = readFileSync(file, "utf8");
  const found = { ...fromEnv };
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (match[1] === "GOOGLE_CLIENT_ID" && !found.clientId) found.clientId = value;
    if (match[1] === "GOOGLE_CLIENT_SECRET" && !found.clientSecret) found.clientSecret = value;
  }
  return found;
}

async function refreshAccessToken(refreshToken, credentials) {
  if (!credentials.clientId || !credentials.clientSecret) return null;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Google token refresh failed (${response.status}): ${body.slice(0, 180)}`);
  }
  return response.json();
}

async function calendarToken(connection, credentials) {
  const cached = openToken(connection.access_token_enc);
  const expires = connection.access_token_expires_at
    ? new Date(connection.access_token_expires_at).getTime()
    : 0;
  if (cached && expires - 2 * 60 * 1000 > Date.now()) return { token: cached, refreshed: null };

  const refreshToken = openToken(connection.refresh_token_enc);
  if (!refreshToken) throw new Error("Google Calendar is connected but the refresh token could not be read.");
  const tokens = await refreshAccessToken(refreshToken, credentials);
  if (!tokens?.access_token) {
    throw new Error("The cached Google token has expired, and this env file has no Google client id.");
  }
  return { token: tokens.access_token, refreshed: tokens };
}

function eventBody(booking, bookingId, appUrl) {
  const session = booking.sessions[0];
  const dateKey = dateKeyFromDate(session.date);
  const location = session.location ? formatPlace(session.location) : "";
  const dashboardUrl = appUrl ? `${appUrl.replace(/\/$/, "")}/dashboard/bookings/${bookingId}` : null;
  const description = [
    `Client: ${booking.contact.name}`,
    `Package: ${booking.packageNames}`,
    booking.pax > 1 ? `${booking.pax} pax` : null,
    "Total: RM0",
    dashboardUrl ? `\n${dashboardUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    id: `bl${bookingId}s0`,
    status: "confirmed",
    summary: `${session.name} · ${booking.contact.name}`,
    description,
    ...(location ? { location } : {}),
    start: { dateTime: `${dateKey}T${session.time_slot.startTime}:00`, timeZone: TIMEZONE },
    end: { dateTime: `${dateKey}T${session.time_slot.endTime}:00`, timeZone: TIMEZONE },
    extendedProperties: {
      private: { bridalyncBookingId: bookingId, bridalyncSessionIndex: "0" },
    },
    ...(dashboardUrl ? { source: { title: "Bridalync booking", url: dashboardUrl } } : {}),
  };
}

async function upsertCalendarEvent(accessToken, body) {
  const path = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(body.id)}`;
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };
  const updated = await fetch(path, { method: "PUT", headers, body: JSON.stringify(body) });
  if (updated.status !== 404) {
    if (!updated.ok) throw new Error(`Calendar update failed (${updated.status}): ${(await updated.text()).slice(0, 180)}`);
    return;
  }
  const created = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!created.ok) throw new Error(`Calendar insert failed (${created.status}): ${(await created.text()).slice(0, 180)}`);
}

function mapsKey() {
  const key = process.env.GOOGLE_MAPS_API_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) throw new Error("GOOGLE_MAPS_API_KEY is missing.");
  return key;
}

async function searchPlace(query, bias) {
  const body = {
    textQuery: query,
    languageCode: "en",
    regionCode: "MY",
  };
  if (bias) {
    body.locationBias = {
      circle: {
        center: { latitude: bias.lat, longitude: bias.lng },
        radius: 50000,
      },
    };
  }
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": mapsKey(),
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Places search failed (${response.status}): ${(await response.text()).slice(0, 180)}`);
  }
  const data = await response.json();
  const place = data.places?.[0];
  if (!place?.id || !place.formattedAddress || !place.location) return null;
  return {
    placeId: place.id.replace(/^places\//, ""),
    formattedAddress: place.formattedAddress,
    displayName: place.displayName?.text || undefined,
    location: { lat: place.location.latitude, lng: place.location.longitude },
    addressComponents: (place.addressComponents ?? []).map((component) => ({
      longText: component.longText ?? "",
      shortText: component.shortText ?? "",
      types: component.types ?? [],
      ...(component.languageCode ? { languageCode: component.languageCode } : {}),
    })),
  };
}

function formatPlace(address) {
  if (!address) return "no place";
  const name = address.displayName;
  const formatted = address.formattedAddress;
  if (!name || formatted.startsWith(name)) return formatted;
  return `${name}, ${formatted}`;
}

function buildRemarks(row) {
  const hours = row.end ? (hhmmToMinutes(row.end) - hhmmToMinutes(row.start)) / 60 : null;
  const parts = [
    `${NOTE_PREFIX} ${row.raw}.`,
    hours ? `End time is ${hours} hour${hours === 1 ? "" : "s"} after the start.` : null,
    "Price is RM0 because the note had no event, price, or phone.",
    ...row.warnings,
  ].filter(Boolean);
  return parts.join(" ");
}

function buildDocument({ row, user, eventName, location, region, now }) {
  const past = row.dateKey < todayKey(now) || (row.dateKey === todayKey(now) && row.end && sessionEnded(row, now));
  const status = past ? "completed" : "confirmed";
  const sessionDate = new Date(Date.UTC(row.year, row.month - 1, row.day, 12));
  const stamp = past ? sessionDate : now;
  const description = row.walkIn ? "Walk-in" : row.place || undefined;
  return {
    freelancerUsername: user.username,
    freelancerUserId: String(user._id),
    contact: { name: row.name, email: CONTACT_EMAIL },
    pax: row.pax,
    party: [{ name: row.name }],
    packageIds: [],
    packageNames: eventName,
    customEvent: {
      name: eventName,
      ...(description ? { description } : {}),
      price: 0,
      deposit: 0,
      depositType: "fixed",
    },
    dayMode: "same_day",
    addOnIds: [],
    sessions: [
      {
        status: past ? "completed" : "scheduled",
        name: eventName,
        packageId: "others",
        order: 0,
        date: sessionDate,
        time_slot: { startTime: row.start, endTime: row.end },
        ...(location ? { location } : {}),
        ...(row.walkIn ? { walk_in: true } : {}),
        ...(region ? { region } : {}),
        client_key: randomUUID(),
      },
    ],
    invoice: {
      lineItems: [{ label: eventName, amountRm: 0 }],
      totalRm: 0,
      depositRm: 0,
      balanceRm: 0,
      breakdown: {
        sessions: [{ label: eventName, amountRm: 0 }],
        addOns: [],
        travelFeeRm: 0,
      },
    },
    paymentOption: "full",
    status,
    source: "bridalync",
    remarks: buildRemarks(row),
    created_at: stamp,
    updated_at: stamp,
  };
}

function sessionEnded(row, now) {
  const [hours, minutes] = row.end.split(":").map(Number);
  const end = new Date(Date.UTC(row.year, row.month - 1, row.day, hours - 8, minutes));
  return end.getTime() <= now.getTime();
}

function existingSlots(bookings) {
  const slots = [];
  for (const booking of bookings) {
    if (!HOLDING.has(booking.status)) continue;
    for (const session of booking.sessions ?? []) {
      if (session.status === "cancelled" || !session.time_slot) continue;
      const date = session.date instanceof Date ? session.date : new Date(session.date);
      slots.push({
        id: String(booking._id),
        name: booking.contact?.name ?? "booking",
        dateKey: dateKeyFromDate(date),
        start: hhmmToMinutes(session.time_slot.startTime),
        end: hhmmToMinutes(session.time_slot.endTime),
        startLabel: session.time_slot.startTime,
      });
    }
  }
  return slots;
}

function alreadyImported(booking, row) {
  if (typeof booking.remarks === "string" && booking.remarks.includes(`${NOTE_PREFIX} ${row.raw}`)) {
    return true;
  }
  if (!row.start) return false;
  if ((booking.contact?.name ?? "").toLowerCase() !== row.name.toLowerCase()) return false;
  return (booking.sessions ?? []).some((session) => {
    const date = session.date instanceof Date ? session.date : new Date(session.date);
    return dateKeyFromDate(date) === row.dateKey && session.time_slot?.startTime === row.start;
  });
}

async function main() {
  const email = option("--email");
  if (!email) throw new Error("--email is required");
  const notes = readNotes();
  const now = new Date();

  const { MONGODB_URI } = process.env;
  const dbName = process.env.MONGODB_DATABASE ?? process.env.DB_NAME;
  if (!MONGODB_URI || !dbName) throw new Error("MONGODB_URI and DB_NAME are required");

  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  try {
    const db = client.db(dbName);
    const user = await db.collection("users").findOne({
      email: { $regex: `^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    });
    if (!user) throw new Error(`No user with email ${email}`);

    const userId = String(user._id);
    const settings = await db.collection("settings").findOne({ user_id: userId });
    const durationMinutes = slotLengthMinutes(settings?.time_slots);
    const fallbackStart = earliestSlotStart(settings?.time_slots);
    const { rows, errors } = parseSchedule(notes, { now, durationMinutes, fallbackStart });
    if (rows.length === 0 && errors.length === 0) throw new Error("The notes did not contain a booking.");

    const eventName = option("--event") ?? EVENT_BY_ROLE[user.role] ?? "Makeup";
    const home = settings?.travel?.location ?? null;
    const city = localityOf(home);
    const bias = home?.location ?? null;

    const bookings = await db
      .collection("bookings")
      .find({ freelancerUserId: userId })
      .toArray();
    const taken = existingSlots(bookings);

    const placeCache = new Map();
    const ready = [];
    const skipped = [];

    for (const row of rows) {
      const blocks = [];
      if (!row.start) blocks.push("no time");
      if (!row.walkIn && !row.place) blocks.push("no place");
      if ((!row.start && !allowMissingTime) || (!row.walkIn && !row.place && !allowMissingPlace)) {
        errors.push(
          `${row.dateKey} ${row.name}: ${blocks.join(" and ")}. Pass --allow-missing-time or --allow-missing-place to import it anyway.`
        );
        continue;
      }
      if (!row.start) {
        row.start = fallbackStart;
        const endMinutes = hhmmToMinutes(row.start) + durationMinutes;
        if (endMinutes >= 24 * 60) {
          errors.push(`${row.name}: the fallback session would run past midnight`);
          continue;
        }
        row.end = minutesToHhmm(endMinutes);
      }

      const duplicate = bookings.find((booking) => alreadyImported(booking, row));
      if (duplicate) {
        skipped.push(`${row.dateKey} ${row.start} ${row.name} already imported (${duplicate._id})`);
        continue;
      }

      const clash = [...taken, ...ready.map((item) => item.slot)].find(
        (slot) => slot.dateKey === row.dateKey && rangesOverlap(hhmmToMinutes(row.start), hhmmToMinutes(row.end), slot.start, slot.end)
      );
      if (clash) {
        errors.push(
          `${row.dateKey} ${row.start}–${row.end} ${row.name} overlaps ${clash.name} at ${clash.startLabel} (${clash.id})`
        );
        continue;
      }

      let location = null;
      let region = null;
      if (row.walkIn) {
        if (!home?.placeId || !home.formattedAddress || !home.location) {
          errors.push(`${row.name} is a walk-in, and this account has no saved address.`);
          continue;
        }
        location = {
          placeId: home.placeId,
          formattedAddress: home.formattedAddress,
          ...(home.displayName ? { displayName: home.displayName } : {}),
          location: { lat: home.location.lat, lng: home.location.lng },
          ...(home.addressComponents ? { addressComponents: home.addressComponents } : {}),
        };
      } else if (row.place) {
        const query = [row.place, city && !row.place.toLowerCase().includes(city.toLowerCase()) ? city : null, "Malaysia"]
          .filter(Boolean)
          .join(", ");
        if (!placeCache.has(query)) placeCache.set(query, await searchPlace(query, bias));
        location = placeCache.get(query);
        if (!location) {
          errors.push(`No Google place for "${row.place}"`);
          continue;
        }
        region = regionFromAddress(location);
      }

      const document = buildDocument({ row, user, eventName, location, region, now });
      if (document.remarks.length > 2000) {
        errors.push(`${row.name}: remarks are longer than 2000 characters`);
        continue;
      }
      ready.push({
        row,
        document,
        placeLabel: row.walkIn ? `Walk-in · ${formatPlace(home)}` : formatPlace(location),
        slot: {
          id: "new",
          name: row.name,
          dateKey: row.dateKey,
          start: hhmmToMinutes(row.start),
          end: hhmmToMinutes(row.end),
          startLabel: row.start,
        },
      });
    }

    console.log(`${user.username} <${user.email}> · ${dbName} · ${apply ? "writing" : "dry run"}`);
    console.log(`Event "${eventName}", sessions last ${durationMinutes / 60}h, price RM0.`);
    for (const line of skipped) console.log(`skip  ${line}`);
    for (const item of ready) {
      const { row } = item;
      console.log(
        `${apply ? "add " : "plan"}  ${row.dateKey}  ${row.start}–${row.end}  ${row.name}  ${row.pax} pax  ${item.document.status}  ${item.placeLabel}`
      );
      for (const warning of row.warnings) console.log(`      ${warning}`);
    }
    for (const error of errors) console.log(`error ${error}`);

    if (errors.length) {
      console.log("Nothing was written.");
      process.exitCode = 1;
      return;
    }
    if (!ready.length) {
      console.log("Nothing new to import.");
      return;
    }
    if (!apply) {
      console.log("Dry run only. Re-run with --apply to write these bookings.");
      return;
    }

    const inserted = await db.collection("bookings").insertMany(ready.map((item) => item.document));
    const ids = Object.values(inserted.insertedIds).map(String);
    console.log(`Inserted ${ids.length}: ${ids.join(", ")}`);

    const connection = await db.collection("google_calendar_connections").findOne({ user_id: userId });
    if (!connection?.scopes?.includes(CALENDAR_SCOPE)) {
      console.log("No Google Calendar connection with write access. Bookings were still saved.");
      return;
    }

    try {
      const credentials = readOauthCredentials();
      const { token, refreshed } = await calendarToken(connection, credentials);
      if (refreshed) {
        await db.collection("google_calendar_connections").updateOne(
          { _id: connection._id },
          {
            $set: {
              access_token_enc: sealWithIv({ token: refreshed.access_token }),
              access_token_expires_at: new Date(Date.now() + (refreshed.expires_in ?? 3600) * 1000),
              updated_at: new Date(),
            },
          }
        );
      }
      const appUrl = process.env.APP_URL ?? "";
      for (const [index, id] of ids.entries()) {
        const booking = ready[index].document;
        booking._id = new ObjectId(id);
        await upsertCalendarEvent(token, eventBody(booking, id, appUrl));
      }
      console.log(`Calendar synced ${ids.length}.`);
    } catch (error) {
      console.log(`Bookings are saved. Calendar sync did not finish: ${error.message}`);
      console.log("The Google connection was left in place.");
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

if (selfTest) {
  assertParseSamples();
  console.log("parser ok");
} else {
  main().catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
}
