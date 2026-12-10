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
// Notes written with arrows are read as a block. A phone can sit on the same
// line or the next one. Month headers ("MAKEUP JANUARY 2027") set the year,
// and dates before the first header use --year (otherwise this year):
//
//   6/12 - 6AM ▶️ Husna Nikah ➡️ P.Sena kedah
//   +60 13-785 2609
//   MAKEUP JANUARY 2027
//   2/1 - 6AM ▶️ TIA Nikah ➡️ Kulim
//
// Short places (SP, BM, K.Batas, Walkin, ...) are expanded before the Google
// place search, and each saved booking is copied to her primary calendar.
// On a packed day the end time stops at the next booking so they don't overlap.
//
// --event Name     event title when a line has none (default follows her role)
// --year YYYY      year for arrow notes that appear before a dated month header
// --parse-only     print the reading of an arrow file and do not touch the database
// --allow-overlap  import a note that starts at the same time as another note
//                  in this file. A clash with a booking already saved is still
//                  an error.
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
import { pathToFileURL } from "node:url";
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
const allowOverlap = args.includes("--allow-overlap");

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

function clockFromNote(hour, minute, meridiem) {
  if (!Number.isInteger(hour) || hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
  let hours;
  if (meridiem === "pm") hours = (hour % 12) + 12;
  else if (meridiem === "am") hours = hour % 12;
  else hours = hour === 12 ? 12 : hour;
  return { hhmm: minutesToHhmm(hours * 60 + minute), assumed: meridiem == null };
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

const MONTH_INDEX = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

/** Written place → search text. Keys are placeKey() of the note. */
const PLACE_QUERIES = {
  "p sena": "Pokok Sena, Kedah, Malaysia",
  "p sena kedah": "Pokok Sena, Kedah, Malaysia",
  "pokok sena": "Pokok Sena, Kedah, Malaysia",
  "pokok sena kedah": "Pokok Sena, Kedah, Malaysia",
  poksena: "Pokok Sena, Kedah, Malaysia",
  "poksena kedah": "Pokok Sena, Kedah, Malaysia",
  "tok elong": "Kampung Tok Elong, Bukit Mertajam, Penang, Malaysia",
  "sungai petani": "Sungai Petani, Kedah, Malaysia",
  "s petani": "Sungai Petani, Kedah, Malaysia",
  "sg petani": "Sungai Petani, Kedah, Malaysia",
  sp: "Sungai Petani, Kedah, Malaysia",
  "sp arena": "Bizmilla SP Arena, Seberang Jaya, Penang, Malaysia",
  "b baharu": "Bayan Baru, Penang, Malaysia",
  "bayan baru": "Bayan Baru, Penang, Malaysia",
  bynbaru: "Bayan Baru, Penang, Malaysia",
  bayanbar: "Bayan Baru, Penang, Malaysia",
  lunas: "Lunas, Kedah, Malaysia",
  bertam: "Bertam, Kepala Batas, Penang, Malaysia",
  "bertam resort": "Bertam, Kepala Batas, Penang, Malaysia",
  kulim: "Kulim, Kedah, Malaysia",
  "fuller kulim": "Fuller Hotel, Kulim, Kedah, Malaysia",
  "b lepas": "Bayan Lepas, Penang, Malaysia",
  "bayan lepas": "Bayan Lepas, Penang, Malaysia",
  pgserai: "Padang Serai, Kedah, Malaysia",
  "p serai": "Padang Serai, Kedah, Malaysia",
  "padang serai": "Padang Serai, Kedah, Malaysia",
  "b minyak": "Bukit Minyak, Penang, Malaysia",
  bminyak: "Bukit Minyak, Penang, Malaysia",
  bm: "Bukit Mertajam, Penang, Malaysia",
  "k batas": "Kepala Batas, Penang, Malaysia",
  kbatas: "Kepala Batas, Penang, Malaysia",
  "kepala batas": "Kepala Batas, Penang, Malaysia",
  kb: "Kepala Batas, Penang, Malaysia",
  "ara kuda": "Ara Kuda, Penang, Malaysia",
  "p buntar": "Parit Buntar, Perak, Malaysia",
  "parit buntar": "Parit Buntar, Perak, Malaysia",
  "p b": "Parit Buntar, Perak, Malaysia",
  prai: "Prai, Penang, Malaysia",
  pendang: "Pendang, Kedah, Malaysia",
  langgar: "Langgar, Alor Setar, Kedah, Malaysia",
  butterworth: "Butterworth, Penang, Malaysia",
  "pmtg pauh": "Permatang Pauh, Penang, Malaysia",
  "p pauh": "Permatang Pauh, Penang, Malaysia",
  "permatang pauh": "Permatang Pauh, Penang, Malaysia",
  "t gelugor": "Tasek Gelugor, Penang, Malaysia",
  "tasek gelugor": "Tasek Gelugor, Penang, Malaysia",
  "tasik gelugor": "Tasek Gelugor, Penang, Malaysia",
  "the light": "The Light Hotel, Seberang Jaya, Penang, Malaysia",
  "pajak song": "Pajak Song, Kepala Batas, Penang, Malaysia",
  jawi: "Jawi, Penang, Malaysia",
  robina: "Taman Robina, Butterworth, Penang, Malaysia",
  iconic: "Iconic Hotel, Icon City, Bukit Mertajam, Penang, Malaysia",
  "simpang 4": "Simpang Empat, Penang, Malaysia",
  s4: "Simpang Empat, Penang, Malaysia",
  "alor setar": "Alor Setar, Kedah, Malaysia",
  "a setar": "Alor Setar, Kedah, Malaysia",
  as: "Alor Setar, Kedah, Malaysia",
  georgetown: "George Town, Penang, Malaysia",
  "george town": "George Town, Penang, Malaysia",
  "g chempedak": "Guar Chempedak, Kedah, Malaysia",
  "guar chempedak": "Guar Chempedak, Kedah, Malaysia",
  alma: "Alma, Bukit Mertajam, Penang, Malaysia",
  "alma jaya": "Alma Jaya, Bukit Mertajam, Penang, Malaysia",
  "sg ara": "Sungai Ara, Penang, Malaysia",
  "sungai ara": "Sungai Ara, Penang, Malaysia",
  penaga: "Penaga, Penang, Malaysia",
  "machang bubuk": "Machang Bubok, Penang, Malaysia",
  "machang bubok": "Machang Bubok, Penang, Malaysia",
  perda: "Bandar Perda, Bukit Mertajam, Penang, Malaysia",
  jitra: "Jitra, Kedah, Malaysia",
  "nibong tebal": "Nibong Tebal, Penang, Malaysia",
  "n tebal": "Nibong Tebal, Penang, Malaysia",
  "n t": "Nibong Tebal, Penang, Malaysia",
  "guar jering": "Kampung Guar Jering, Penanti, Penang, Malaysia",
  sjaya: "Seberang Jaya, Penang, Malaysia",
  sebejaya: "Seberang Jaya, Penang, Malaysia",
  "seberang jaya": "Seberang Jaya, Penang, Malaysia",
  seberang: "Seberang Jaya, Penang, Malaysia",
  tat: "Teluk Air Tawar, Butterworth, Penang, Malaysia",
  "b pulau": "Balik Pulau, Penang, Malaysia",
  "balik pulau": "Balik Pulau, Penang, Malaysia",
  juru: "Juru, Penang, Malaysia",
  mergong: "Mergong, Alor Setar, Kedah, Malaysia",
  "p rawa": "Permatang Rawa, Penang, Malaysia",
  "fu hotel": "FU Hotel, Bukit Mertajam, Penang, Malaysia",
  "sg kob": "Sungai Kob, Kulim, Kedah, Malaysia",
  "raia in png": "Raia Inn, Bayan Lepas, Penang, Malaysia",
  "teluk kumbar": "Teluk Kumbar, Penang, Malaysia",
  midtown: "Midtown, Penang, Malaysia",
  "grand mulia": "The Grand Mulia, Bukit Berangan, Penang, Malaysia",
  ixora: "Ixora Hotel, Penang, Malaysia",
  komtar: "KOMTAR, George Town, Penang, Malaysia",
  "k sireh": "Kebun Sireh, Bukit Mertajam, Penang, Malaysia",
  tokkun: "Cherok Tokun, Bukit Mertajam, Penang, Malaysia",
  "bizmilla sj": "Bizmilla, Seberang Jaya, Penang, Malaysia",
  perlis: "Perlis, Malaysia",
  taiping: "Taiping, Perak, Malaysia",
  bedong: "Bedong, Kedah, Malaysia",
  "holiday inn": "Holiday Inn, Penang, Malaysia",
};

function normalizeLoose(value) {
  return value
    .replace(/[\u200B-\u200D\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\u00A0\u202F\u2000-\u200A]/g, " ")
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-")
    .replace(/[💕❤♥♡]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function placeKey(value) {
  return value
    .toLowerCase()
    .replace(/[()]/g, " ")
    .replace(/\./g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function titleCaseName(value) {
  return value
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function canonicalEvent(token) {
  const compact = token.toLowerCase().replace(/[\s-]+/g, "");
  if (compact === "n/s" || compact === "ns" || (compact.includes("nikah") && compact.includes("sanding"))) {
    return "Nikah & Sanding";
  }
  if (compact === "n") return "Nikah";
  if (compact === "t/u" || compact === "tu" || compact.includes("touch")) return "Touch up";
  if (compact === "tng" || compact === "tunang") return "Tunang";
  if (compact === "sanding") return "Sanding";
  if (compact === "nikah") return "Nikah";
  if (compact === "tandang") return "Tandang";
  if (compact === "dinner") return "Dinner";
  if (compact === "shoot") return "Shoot";
  return null;
}

function splitNameAndEvent(text) {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const explicit = trimmed.match(/^(.*?)\s+::\s+(.+)$/);
  if (explicit?.[1].trim() && explicit[2].trim()) {
    return { name: titleCaseName(explicit[1]), eventName: explicit[2].trim() };
  }
  const eventWord = "touch\\s*-?\\s*up|t\\s*/\\s*u|nikah\\s*[/&]\\s*sanding|n\\s*/\\s*s|ns|sanding|nikah|tandang|tunang|tng|dinner|shoot|n";
  const prefix = trimmed.match(new RegExp(`^(${eventWord})\\s+(.+)$`, "i"));
  if (prefix) return { name: titleCaseName(prefix[2]), eventName: canonicalEvent(prefix[1]) };
  const suffix = trimmed.match(new RegExp(`^(.*?)\\s+(${eventWord})$`, "i"));
  if (suffix?.[1].trim()) return { name: titleCaseName(suffix[1]), eventName: canonicalEvent(suffix[2]) };
  const glued = trimmed.match(/^(.*?)(nikahsanding|touchup|sanding|nikah|tandang|tunang|dinner|shoot)$/i);
  if (glued?.[1].trim() && glued[1].trim().length >= 2) {
    return { name: titleCaseName(glued[1]), eventName: canonicalEvent(glued[2]) };
  }
  return { name: titleCaseName(trimmed), eventName: null };
}

function takePhone(text) {
  const match = text.match(/(?:\+\s*60|60|0)?[\s-]*1[\s-]*[0-9](?:[\s-]*[0-9]){7,9}/);
  if (!match) return { phone: null, rest: text };
  let national = match[0].replace(/\D/g, "");
  if (national.startsWith("60")) national = national.slice(2);
  national = national.replace(/^0+/, "");
  if (national.length < 8 || national.length > 11 || !national.startsWith("1")) {
    return { phone: null, rest: text };
  }
  const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`
    .replace(/\s+/g, " ")
    .trim();
  return { phone: { countryCode: "+60", mobile: national }, rest };
}

function takePrice(text) {
  const match = text.match(/\bRM\s*(\d{1,6})\b/i);
  if (!match) return { price: null, rest: text };
  const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`
    .replace(/\s+/g, " ")
    .trim();
  return { price: Number(match[1]), rest };
}

function cleanNote(text) {
  return text.replace(/^[-–—\s]+|[-–—\s]+$/g, "").replace(/\s+/g, " ").trim();
}

function classifyPlace(raw) {
  const cleaned = cleanNote(raw);
  const key = placeKey(cleaned);
  if (!key || key === "tbc") {
    return {
      place: "",
      walkIn: false,
      placeQuery: null,
      placeOptional: true,
      warning: key === "tbc" ? "Place is still TBC." : "No place in the note.",
    };
  }
  if (key === "walkin" || key === "walk in") {
    return { place: "", walkIn: true, placeQuery: null, placeOptional: false, warning: null };
  }
  const known = PLACE_QUERIES[key];
  return {
    place: cleaned,
    walkIn: false,
    placeQuery: known ?? `${cleaned}, Malaysia`,
    placeOptional: false,
    warning: known ? null : `Place "${cleaned}" is not a known short name; searched as written.`,
  };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isNoiseLine(line) {
  if (/^makeup\s+[a-z]/i.test(line)) return false;
  if (/[▶➡]/u.test(line)) return false;
  if (/\b(cuti|new year|chengdu)\b/i.test(line)) return true;
  if (/^\d{1,2}\s*[-–—]\s*\d{1,2}\b/.test(line)) return true;
  if (/\d{1,2}\/\d{1,2}\s*[-–—]\s*\d{1,2}\/\d{1,2}/.test(line)) return true;
  return false;
}

function isPhoneLine(line) {
  if (/^\d{1,2}\//.test(line) || /[▶➡]/u.test(line)) return false;
  const { phone, rest } = takePhone(line);
  if (!phone) return false;
  const leftover = cleanNote(takePrice(rest).rest);
  return leftover.length < 40;
}

/**
 * Notes that use ▶️ / ➡️, with the phone on the same line or the next one.
 * Month headers set the year. Dates before the first header use `openingYear`.
 */
export function parseArrowNotes(text, { openingYear }) {
  const rows = [];
  const errors = [];
  const skipped = [];
  let year = openingYear;
  let sectionMonth = null;
  let lastSectionMonth = null;
  let pending = null;

  const lines = text.split(/\r?\n/);
  for (const [index, source] of lines.entries()) {
    const lineNo = index + 1;
    const line = normalizeLoose(source);
    if (!line || line.startsWith("#")) continue;

    const header = line.match(/^makeup\s+([a-z]+)(?:\s+(\d{4}))?\s*$/i);
    if (header) {
      const month = MONTH_INDEX[header[1].toLowerCase()];
      if (!month) {
        skipped.push(`Line ${lineNo}: left out (${line})`);
      } else {
        if (header[2]) year = Number(header[2]);
        else if (lastSectionMonth && month < lastSectionMonth) year += 1;
        sectionMonth = month;
        lastSectionMonth = month;
        skipped.push(`Line ${lineNo}: ${header[1]} ${year}`);
      }
      pending = null;
      continue;
    }

    if (pending && isPhoneLine(line)) {
      if (!pending.mobile) {
        const found = takePhone(line);
        const priced = takePrice(found.rest);
        pending.mobile = found.phone.mobile;
        pending.countryCode = found.phone.countryCode;
        if (priced.price != null) pending.priceNote = priced.price;
        const extra = cleanNote(priced.rest);
        if (extra) pending.extraNote = pending.extraNote ? `${pending.extraNote}; ${extra}` : extra;
        pending.raw = `${pending.raw} | ${line}`;
      }
      continue;
    }

    if (isNoiseLine(line)) {
      skipped.push(`Line ${lineNo}: left out (${line})`);
      pending = null;
      continue;
    }

    const dateMatch = line.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-–—]\s*(.*)$/);
    if (!dateMatch || !/[▶➡]/u.test(line)) {
      skipped.push(`Line ${lineNo}: left out (${line})`);
      pending = null;
      continue;
    }

    let day = Number(dateMatch[1]);
    let month = Number(dateMatch[2]);
    const warnings = [];
    let rowYear = year;
    if (dateMatch[3]) {
      rowYear = dateMatch[3].length === 2 ? 2000 + Number(dateMatch[3]) : Number(dateMatch[3]);
    }
    if (sectionMonth && month !== sectionMonth && day <= daysInMonth(rowYear, sectionMonth)) {
      warnings.push(
        `The note says ${day}/${month}; this section is month ${sectionMonth}, so the date is ${day}/${sectionMonth}/${rowYear}.`
      );
      month = sectionMonth;
    }
    const candidate = new Date(Date.UTC(rowYear, month - 1, day));
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      candidate.getUTCMonth() !== month - 1 ||
      candidate.getUTCDate() !== day
    ) {
      errors.push(`Line ${lineNo}: "${day}/${month}/${rowYear}" is not a real date`);
      pending = null;
      continue;
    }

    let body = dateMatch[4].trim();
    let start = null;
    let end = null;
    const timeMatch = body.match(
      /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b\s*/i
    );
    if (timeMatch && /^\d/.test(body)) {
      const startClock = clockFromNote(
        Number(timeMatch[1]),
        Number(timeMatch[2] ?? "0"),
        timeMatch[3]?.toLowerCase() ?? null
      );
      if (!startClock) {
        errors.push(`Line ${lineNo}: could not read the time in "${line}"`);
        pending = null;
        continue;
      }
      if (startClock.assumed) {
        warnings.push(`No am/pm on ${timeMatch[1]}:${timeMatch[2] ?? "00"}; read as ${startClock.hhmm}.`);
      }
      start = startClock.hhmm;
      if (timeMatch[4]) {
        const endClock = clockFromNote(
          Number(timeMatch[4]),
          Number(timeMatch[5] ?? "0"),
          timeMatch[6]?.toLowerCase() ?? null
        );
        if (!endClock || hhmmToMinutes(endClock.hhmm) <= hhmmToMinutes(startClock.hhmm)) {
          errors.push(`Line ${lineNo}: could not read the end time in "${line}"`);
          pending = null;
          continue;
        }
        end = endClock.hhmm;
      }
      body = body.slice(timeMatch[0].length).trim();
    } else if (/^tbc\b/i.test(body)) {
      warnings.push("Time is still TBC.");
    } else {
      warnings.push("No time in the note.");
    }

    let pax = 1;
    const paxMatch = body.match(/\(\s*(\d+)\s*pax\s*\)|\b(\d+)\s*pax\b/i);
    if (paxMatch) {
      pax = Number(paxMatch[1] ?? paxMatch[2]);
      body = `${body.slice(0, paxMatch.index)} ${body.slice(paxMatch.index + paxMatch[0].length)}`
        .replace(/\s+/g, " ")
        .trim();
    }
    if (!Number.isInteger(pax) || pax < 1 || pax > 10) {
      errors.push(`Line ${lineNo}: pax must be from 1 to 10`);
      pending = null;
      continue;
    }

    const nameMark = "\u0001";
    const placeMark = "\u0002";
    const marked = body
      .replace(/\u25B6\uFE0F?/g, nameMark)
      .replace(/\u27A1\uFE0F?/g, placeMark);
    const nameAt = marked.indexOf(nameMark);
    const placeAt = marked.indexOf(placeMark);
    let nameText = "";
    let placeText = "";
    if (nameAt !== -1 && placeAt !== -1 && placeAt < nameAt) {
      nameText = marked.slice(placeAt + 1, nameAt);
      placeText = marked.slice(nameAt + 1);
    } else {
      nameText = nameAt === -1 ? "" : marked.slice(nameAt + 1, placeAt === -1 ? undefined : placeAt);
      placeText = placeAt === -1 ? "" : marked.slice(placeAt + 1);
    }

    const who = splitNameAndEvent(nameText);
    if (!who?.name) {
      skipped.push(`Line ${lineNo}: no client name (${line})`);
      pending = null;
      continue;
    }

    const foundPhone = takePhone(placeText);
    const foundPrice = takePrice(foundPhone.rest);
    let placeSource = foundPrice.rest;
    let aside = null;
    const asideMatch = placeSource.match(/^(.*?)\s*\|\s+(.+)$/);
    if (asideMatch) {
      placeSource = asideMatch[1].trim();
      aside = asideMatch[2].trim();
    }
    const located = classifyPlace(placeSource);
    if (located.warning) warnings.push(located.warning);
    const extra = located.place ? "" : cleanNote(placeSource.replace(/\btbc\b/i, ""));

    const row = {
      raw: line,
      name: who.name,
      eventName: who.eventName,
      place: located.place,
      placeQuery: located.placeQuery,
      placeOptional: located.placeOptional,
      walkIn: located.walkIn,
      pax,
      year: rowYear,
      month,
      day,
      dateKey: dateKeyOf(rowYear, month, day),
      start,
      end,
      mobile: foundPhone.phone?.mobile ?? null,
      countryCode: foundPhone.phone?.countryCode ?? null,
      priceNote: foundPrice.price,
      extraNote: [extra, aside].filter(Boolean).join("; ") || null,
      warnings,
    };
    rows.push(row);
    pending = row;
  }

  for (const row of rows) {
    if (row.place || row.walkIn) continue;
    const donor = rows.find(
      (other) =>
        other !== row &&
        other.dateKey === row.dateKey &&
        other.name.toLowerCase() === row.name.toLowerCase() &&
        (other.place || other.walkIn)
    );
    if (!donor) continue;
    row.place = donor.place;
    row.placeQuery = donor.placeQuery;
    row.walkIn = donor.walkIn;
    row.placeOptional = false;
    row.warnings = row.warnings.filter((warning) => !warning.startsWith("No place") && !warning.startsWith("Place is still"));
    row.warnings.push(`Place taken from ${donor.name}'s other session that day (${donor.place || "walk-in"}).`);
  }

  return { rows, errors, skipped };
}

/** Shorten each session so it ends when the next one on that day starts. */
export function assignTimes(rows, durationMinutes, fallbackStart) {
  const errors = [];
  const byDate = new Map();
  for (const row of rows) {
    const list = byDate.get(row.dateKey) ?? [];
    list.push(row);
    byDate.set(row.dateKey, list);
  }

  function overlaps(start, end, taken) {
    return taken.some((slot) => rangesOverlap(start, end, slot.start, slot.end));
  }

  for (const list of byDate.values()) {
    const taken = [];
    for (const row of list) {
      if (!row.start) continue;
      taken.push({
        start: hhmmToMinutes(row.start),
        end: Math.min(hhmmToMinutes(row.start) + durationMinutes, 24 * 60),
      });
    }

    for (const row of list) {
      if (row.start) continue;
      const preferred = hhmmToMinutes(fallbackStart);
      let placed = null;
      for (const start of [preferred, ...Array.from({ length: 40 }, (_, index) => 4 * 60 + index * 30)]) {
        const end = Math.min(start + durationMinutes, 24 * 60 - 1);
        if (end <= start || overlaps(start, end, taken)) continue;
        placed = { start, end };
        break;
      }
      if (!placed) {
        errors.push(`${row.dateKey} ${row.name}: no time, and the day has no free gap`);
        row.drop = true;
        continue;
      }
      row.start = minutesToHhmm(placed.start);
      row.warnings.push(`Placed at ${row.start}.`);
      taken.push(placed);
    }

    const ordered = list
      .filter((row) => row.start && !row.drop)
      .sort((left, right) => hhmmToMinutes(left.start) - hhmmToMinutes(right.start));
    for (let index = 0; index < ordered.length; index += 1) {
      const row = ordered[index];
      const start = hhmmToMinutes(row.start);
      let next = null;
      for (let look = index + 1; look < ordered.length; look += 1) {
        const candidate = ordered[look];
        if (hhmmToMinutes(candidate.start) <= start) {
          if (allowOverlap) {
            row.warnings.push(`Starts at the same time as ${candidate.name}.`);
            continue;
          }
          errors.push(`${row.dateKey} ${row.start} ${row.name} starts at the same time as ${candidate.name}`);
          row.drop = true;
          break;
        }
        next = candidate;
        break;
      }
      if (row.drop) continue;
      let end = row.end ? hhmmToMinutes(row.end) : start + durationMinutes;
      if (next && end > hhmmToMinutes(next.start)) {
        end = hhmmToMinutes(next.start);
        row.warnings.push(`End time shortened to ${minutesToHhmm(end)} so it doesn't overlap the next booking.`);
      }
      if (end >= 24 * 60) {
        end = 24 * 60 - 1;
        row.warnings.push("End time stops at 23:59.");
      }
      if (end <= start) {
        errors.push(`${row.dateKey} ${row.start} ${row.name}: the session would have no length`);
        row.drop = true;
        continue;
      }
      row.end = minutesToHhmm(end);
    }
  }
  return errors;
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
  assertArrowSamples();
}

function assertArrowSamples() {
  const notes = [
    "6/12 - 6AM ▶️ Husna Nikah ➡️ P.Sena kedah",
    "+60 13-785 2609 touchup kits",
    "9/12 - 12:30PM ▶️ Diana Dinner ➡️ Walkin",
    "6/12 - 11:30PM ▶️ ZAHIRA Tng ➡️ Tok Elong",
    "MAKEUP JANUARY 2027",
    "23/1 - 10:45 ▶️ ATIKAH Sanding ➡️ Penaga",
    "25/1 - 1:30PM ▶️ MIESHA N ➡️ T.Gelugor",
    "18/1 - 6AM ▶️ SOFIYA NS ➡️ SP",
    "MAKEUP MAY",
    "2/5 - 8:30AM ➡️ AINA Tandang ▶️ Kulim",
    "MAKEUP AUGUST",
    "27/8 - 4:30PM▶️MASHITAHSanding➡️BayanBar",
    "21/8 - 6:30AM ▶️ NADIA Nikah ➡️ Taiping",
    "21/8 - 11AM ▶️ Touchup Nadia",
    "MAKEUP DECEMBER",
    "12/2 - 6AM ▶️ BALQIS Tandang ➡️ K.Batas",
    "16/12 - 1:30PM ▶️ SYASYA Nikah ➡️ TBC",
    "+60 17-559 3266 - RM500",
    "8-14/3 CUTI RAYA",
    "21/3 - 9AM ▶️",
  ].join("\n");
  const { rows, errors } = parseArrowNotes(notes, { openingYear: 2026 });
  if (errors.length) throw new Error(errors.join("; "));
  const husna = rows.find((row) => row.name === "Husna");
  if (!husna || husna.dateKey !== "2026-12-06" || husna.eventName !== "Nikah" || husna.mobile !== "137852609") {
    throw new Error("Husna note did not keep the date, event, and phone");
  }
  if (!husna.placeQuery.includes("Pokok Sena") || husna.extraNote !== "touchup kits") {
    throw new Error("Husna place or extra note was lost");
  }
  const diana = rows.find((row) => row.name === "Diana");
  if (!diana?.walkIn) throw new Error("Walk-in was not detected");
  const atikah = rows.find((row) => row.name === "Atikah");
  if (atikah?.start !== "10:45" || atikah.dateKey !== "2027-01-23") {
    throw new Error("Missing am/pm or the January 2027 header was misread");
  }
  const miesha = rows.find((row) => row.name === "Miesha");
  if (miesha?.eventName !== "Nikah") throw new Error("A trailing N was not read as Nikah");
  const sofiya = rows.find((row) => row.name === "Sofiya");
  if (sofiya?.eventName !== "Nikah & Sanding") throw new Error("NS was not read as Nikah & Sanding");
  const aina = rows.find((row) => row.name === "Aina");
  if (aina?.dateKey !== "2027-05-02" || aina.place !== "Kulim" || aina.eventName !== "Tandang") {
    throw new Error("Swapped arrows or the May section were misread");
  }
  const mashitah = rows.find((row) => row.name === "Mashitah");
  if (mashitah?.eventName !== "Sanding" || mashitah.dateKey !== "2027-08-27") {
    throw new Error("Glued event name was misread");
  }
  const nadiaTouch = rows.find((row) => row.name === "Nadia" && row.eventName === "Touch up");
  if (nadiaTouch?.place !== "Taiping") throw new Error("Touch-up did not inherit the venue");
  const balqis = rows.find((row) => row.name === "Balqis");
  if (balqis?.dateKey !== "2027-12-12") throw new Error("12/2 in December was not read as 12/12");
  const syasya = rows.find((row) => row.name === "Syasya");
  if (!syasya?.placeOptional || syasya.priceNote !== 500 || syasya.mobile !== "175593266") {
    throw new Error("TBC place, phone, or RM500 was misread");
  }
  if (rows.some((row) => row.name === "Cuti" || !row.name)) throw new Error("A note that is not a booking was imported");

  const ranged = parseArrowNotes(
    "12/12/2026 - 4:00AM-5:00AM ▶️ Aina :: Family bride ➡️ Ghazi House RM550 (2 pax)",
    { openingYear: 2026 }
  );
  if (ranged.errors.length) throw new Error(ranged.errors.join("; "));
  const familyBride = ranged.rows[0];
  if (
    !familyBride ||
    familyBride.name !== "Aina" ||
    familyBride.eventName !== "Family bride" ||
    familyBride.start !== "04:00" ||
    familyBride.end !== "05:00" ||
    familyBride.pax !== 2 ||
    familyBride.priceNote !== 550 ||
    familyBride.place !== "Ghazi House" ||
    familyBride.dateKey !== "2026-12-12"
  ) {
    throw new Error("A timed event title, end time, pax, or price was misread");
  }
  const kept = [{ dateKey: "2026-12-12", name: "Aina", start: "04:00", end: "05:00", warnings: [] }];
  if (assignTimes(kept, 120, "06:00").length || kept[0].end !== "05:00") {
    throw new Error("A preset end time was replaced");
  }

  const noted = parseArrowNotes(
    "19/12/26 - 7:00AM ▶️ Intan :: Nikah ➡️ Glenmarie, Shah Alam RM300 | pending 150",
    { openingYear: 2026 }
  );
  if (noted.errors.length) throw new Error(noted.errors.join("; "));
  const intan = noted.rows[0];
  if (
    intan?.name !== "Intan" ||
    intan.eventName !== "Nikah" ||
    intan.place !== "Glenmarie, Shah Alam" ||
    intan.priceNote !== 300 ||
    intan.extraNote !== "pending 150" ||
    intan.dateKey !== "2026-12-19"
  ) {
    throw new Error("A place note after the price was misread");
  }

  const timed = [
    { dateKey: "2026-12-12", name: "A", start: "09:30", warnings: [] },
    { dateKey: "2026-12-12", name: "B", start: "11:00", warnings: [] },
    { dateKey: "2026-12-06", name: "C", start: "23:30", warnings: [] },
  ];
  const timingErrors = assignTimes(timed, 120, "06:00");
  if (timingErrors.length || timed[0].end !== "11:00" || timed[1].end !== "13:00" || timed[2].end !== "23:59") {
    throw new Error(`End times were not fitted: ${timed.map((row) => row.end).join(", ")}`);
  }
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
  const phone = booking.contact.mobile
    ? `${booking.contact.country_code ?? ""} ${booking.contact.mobile}`.trim()
    : null;
  const email =
    booking.contact.email && booking.contact.email !== CONTACT_EMAIL ? booking.contact.email : null;
  const description = [
    `Client: ${booking.contact.name}`,
    phone ? `Phone: ${phone}` : null,
    email ? `Email: ${email}` : null,
    `Package: ${booking.packageNames}`,
    booking.pax > 1 ? `${booking.pax} pax` : null,
    "Total: RM0",
    booking.remarks?.match(/The note says RM\d+\./)?.[0] ?? null,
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
  const payload = JSON.stringify(body);
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const updated = await fetch(path, { method: "PUT", headers, body: payload });
    if (updated.status === 429 || updated.status >= 500) {
      lastError = new Error(`Calendar update failed (${updated.status})`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    if (updated.status !== 404) {
      if (!updated.ok) throw new Error(`Calendar update failed (${updated.status}): ${(await updated.text()).slice(0, 180)}`);
      return;
    }
    const created = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers,
      body: payload,
    });
    if (created.status === 429 || created.status >= 500) {
      lastError = new Error(`Calendar insert failed (${created.status})`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    if (!created.ok) throw new Error(`Calendar insert failed (${created.status}): ${(await created.text()).slice(0, 180)}`);
    return;
  }
  throw lastError ?? new Error("Calendar insert failed");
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
  let response = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    response = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": mapsKey(),
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents,places.types",
      },
      body: JSON.stringify(body),
    });
    if (response.status !== 429 && response.status < 500) break;
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
  if (!response?.ok) {
    throw new Error(`Places search failed (${response?.status ?? 0}): ${((await response?.text()) ?? "").slice(0, 180)}`);
  }
  const data = await response.json();
  const places = (data.places ?? [])
    .filter((place) => place.id && place.formattedAddress && place.location)
    .map((place) => ({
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
      types: place.types ?? [],
    }));
  const area = new Set([
    "locality",
    "postal_town",
    "sublocality",
    "sublocality_level_1",
    "neighborhood",
    "administrative_area_level_1",
    "administrative_area_level_2",
    "colloquial_area",
    "route",
  ]);
  const top = places[0];
  if (!top) return null;
  // A house or a shop is the wrong pin for a town name. Keep hotels and halls.
  if (["premise", "street_address", "subpremise", "restaurant", "food"].includes(top.types[0])) {
    const areaHit = places.find((place) => place.types.some((type) => area.has(type)));
    if (areaHit) return areaHit;
  }
  return top;
}

function storedAddress(address) {
  if (!address) return null;
  const { types: _types, ...location } = address;
  return location;
}

function looksLikeMalaysia(location) {
  if (regionFromAddress(location)) return true;
  return /malaysia|pulau pinang|penang|kedah|perak|perlis|kelantan|terengganu|pahang|selangor|johor|melaka|malacca|negeri sembilan|sabah|sarawak|labuan|kuala lumpur|putrajaya/i.test(
    location.formattedAddress
  );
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
  const hourLabel =
    hours == null ? null : Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 10) / 10);
  const parts = [
    `${NOTE_PREFIX} ${row.raw}.`,
    row.mobile ? `Phone ${row.countryCode} ${row.mobile}.` : null,
    row.priceNote != null ? `The note says RM${row.priceNote}.` : null,
    row.extraNote ? `Note: ${row.extraNote}.` : null,
    hourLabel ? `End time is ${hourLabel} hour${hourLabel === "1" ? "" : "s"} after the start.` : null,
    "Price is RM0 so it can be filled in later.",
    ...row.warnings,
  ].filter(Boolean);
  return parts.join(" ");
}

function buildDocument({ row, user, eventName, location, region, now }) {
  const past = row.dateKey < todayKey(now) || (row.dateKey === todayKey(now) && row.end && sessionEnded(row, now));
  const status = past ? "completed" : "confirmed";
  const sessionDate = new Date(Date.UTC(row.year, row.month - 1, row.day, 12));
  const stamp = past ? sessionDate : now;
  const description = row.walkIn ? "Walk-in" : row.place || (row.placeOptional ? "Place to be confirmed" : undefined);
  const title = row.eventName || eventName;
  return {
    freelancerUsername: user.username,
    freelancerUserId: String(user._id),
    contact: {
      name: row.name,
      email: CONTACT_EMAIL,
      ...(row.mobile ? { mobile: row.mobile, country_code: row.countryCode } : {}),
    },
    pax: row.pax,
    party: [{ name: row.name }],
    packageIds: [],
    packageNames: title,
    customEvent: {
      name: title,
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
        name: title,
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
      lineItems: [{ label: title, amountRm: 0 }],
      totalRm: 0,
      depositRm: 0,
      balanceRm: 0,
      breakdown: {
        sessions: [{ label: title, amountRm: 0 }],
        addOns: [],
        travelFeeRm: 0,
      },
    },
    paymentOption: "full",
    // Paid outside Bridalync. A later balance receipt has to pass as a manual transfer.
    paymentChannel: "manual_transfer",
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

function openingYear(now) {
  const flagged = option("--year");
  if (!flagged) return Number(todayKey(now).slice(0, 4));
  const year = Number(flagged);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("--year must be a four-digit year");
  return year;
}

function previewArrowNotes() {
  const notes = readNotes();
  const now = new Date();
  const parsed = parseArrowNotes(notes, { openingYear: openingYear(now) });
  const timingErrors = assignTimes(parsed.rows, 120, "06:00");
  for (const line of parsed.skipped) console.log(`note  ${line}`);
  for (const row of parsed.rows) {
    if (row.drop) continue;
    console.log(
      `plan  ${row.dateKey}  ${row.start}–${row.end}  ${row.name}  ${row.eventName ?? "(default event)"}  ${row.walkIn ? "walk-in" : row.placeQuery || "no place"}  ${row.mobile ? `+60 ${row.mobile}` : "no phone"}`
    );
    for (const warning of row.warnings) console.log(`      ${warning}`);
  }
  for (const error of [...parsed.errors, ...timingErrors]) console.log(`error ${error}`);
  console.log(`${parsed.rows.filter((row) => !row.drop).length} bookings, ${parsed.errors.length + timingErrors.length} errors.`);
}

async function main() {
  if (args.includes("--parse-only")) {
    previewArrowNotes();
    return;
  }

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
    const arrowNotes = notes.includes("▶") || notes.includes("➡");
    const parsed = arrowNotes
      ? parseArrowNotes(notes, { openingYear: openingYear(now) })
      : parseSchedule(notes, { now, durationMinutes, fallbackStart });
    const rows = parsed.rows;
    const errors = parsed.errors;
    const noted = parsed.skipped ?? [];
    if (arrowNotes) errors.push(...assignTimes(rows, durationMinutes, fallbackStart));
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
    const repair = [];

    for (const row of rows) {
      if (row.drop) continue;
      const blocks = [];
      if (!row.start) blocks.push("no time");
      if (!row.walkIn && !row.place) blocks.push("no place");
      const missingPlaceBlocked = !row.walkIn && !row.place && !allowMissingPlace && !row.placeOptional;
      if ((!row.start && !allowMissingTime) || missingPlaceBlocked) {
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
        repair.push(duplicate);
        continue;
      }

      const clash = [...taken, ...ready.map((item) => item.slot)].find(
        (slot) => slot.dateKey === row.dateKey && rangesOverlap(hhmmToMinutes(row.start), hhmmToMinutes(row.end), slot.start, slot.end)
      );
      if (clash && !(allowOverlap && clash.id === "new")) {
        errors.push(
          `${row.dateKey} ${row.start}–${row.end} ${row.name} overlaps ${clash.name} at ${clash.startLabel} (${clash.id})`
        );
        continue;
      }
      if (clash) {
        row.warnings.push(`Overlaps ${clash.name} at ${clash.startLabel}, imported anyway.`);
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
        const query = row.placeQuery
          ?? [row.place, city && !row.place.toLowerCase().includes(city.toLowerCase()) ? city : null, "Malaysia"]
            .filter(Boolean)
            .join(", ");
        if (!placeCache.has(query)) placeCache.set(query, await searchPlace(query, bias));
        location = storedAddress(placeCache.get(query));
        if (!location) {
          errors.push(`No Google place for "${row.place}" (${query})`);
          continue;
        }
        if (!looksLikeMalaysia(location)) {
          errors.push(`"${row.place}" resolved outside Malaysia: ${formatPlace(location)}`);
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

    const connection = await db.collection("google_calendar_connections").findOne({ user_id: userId });
    const calendarReady = Boolean(connection?.scopes?.includes(CALENDAR_SCOPE));

    console.log(`${user.username} <${user.email}> · ${dbName} · ${apply ? "writing" : "dry run"}`);
    console.log(
      `Fallback event "${eventName}", sessions last ${durationMinutes / 60}h, price RM0. ${calendarReady ? "Google Calendar will be updated." : "No Google Calendar write access."}`
    );
    for (const line of noted) console.log(`note  ${line}`);
    for (const line of skipped) console.log(`skip  ${line}`);
    for (const item of ready) {
      const { row } = item;
      console.log(
        `${apply ? "add " : "plan"}  ${row.dateKey}  ${row.start}–${row.end}  ${row.name}  ${item.document.packageNames}  ${row.mobile ? `+60 ${row.mobile}` : "no phone"}${row.priceNote != null ? `  RM${row.priceNote} in the note` : ""}  ${item.document.status}  ${item.placeLabel}`
      );
      for (const warning of row.warnings) console.log(`      ${warning}`);
    }
    for (const error of errors) console.log(`error ${error}`);
    console.log(`${ready.length} to import, ${skipped.length} already imported, ${errors.length} errors.`);

    if (errors.length) {
      console.log("Nothing was written.");
      process.exitCode = 1;
      return;
    }
    if (!ready.length && !repair.length) {
      console.log("Nothing new to import.");
      return;
    }
    if (!apply) {
      console.log("Dry run only. Re-run with --apply to write these bookings.");
      return;
    }

    const calendarJobs = [];
    if (ready.length) {
      const inserted = await db.collection("bookings").insertMany(ready.map((item) => item.document));
      const ids = Object.values(inserted.insertedIds).map(String);
      console.log(`Inserted ${ids.length}.`);
      ids.forEach((id, index) => calendarJobs.push({ id, booking: ready[index].document }));
    }
    for (const booking of repair) calendarJobs.push({ id: String(booking._id), booking });

    if (!calendarReady) {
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
      for (const [index, job] of calendarJobs.entries()) {
        job.booking._id = new ObjectId(job.id);
        await upsertCalendarEvent(token, eventBody(job.booking, job.id, appUrl));
        if ((index + 1) % 25 === 0) console.log(`Calendar synced ${index + 1} of ${calendarJobs.length}.`);
      }
      console.log(`Calendar synced ${calendarJobs.length}.`);
    } catch (error) {
      console.log(`Bookings are saved. Calendar sync did not finish: ${error.message}`);
      console.log("The Google connection was left in place.");
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (invokedDirectly()) {
  if (selfTest) {
    assertParseSamples();
    console.log("parser ok");
  } else {
    main().catch((error) => {
      console.error(error.message ?? error);
      process.exit(1);
    });
  }
}
