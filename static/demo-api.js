// Stands in for the Python server so the demo runs entirely in the browser.
// Requests, room holds and test emails are saved in this browser only.

import { ApiError, findStays, holdRooms, sampleHotels, stayNights, validateSearch } from "./engine.js";

const STORAGE_KEY = "splitstay-demo-v1";
const EAT_OFFSET_MS = 3 * 3600 * 1000;
const OPENS_HOUR = 6;
const CLOSES_HOUR = 23;
const REPLY_WINDOW_MS = 2 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const fresh = () => ({ hotels: sampleHotels(), requests: [], emails: [] });
let fallback = null;

function read() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* storage blocked: keep the demo in memory */ }
  return fallback ?? (fallback = fresh());
}

function write(state) {
  fallback = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* storage blocked */ }
}

/** Two hours of reservation team time (06:00 to 23:00 Zanzibar), counted only while the team works. */
export function replyDeadline(sentAtMs) {
  let clock = sentAtMs + EAT_OFFSET_MS;
  let remaining = REPLY_WINDOW_MS;
  for (;;) {
    const midnight = Math.floor(clock / DAY_MS) * DAY_MS;
    const opens = midnight + OPENS_HOUR * 3600 * 1000;
    const closes = midnight + CLOSES_HOUR * 3600 * 1000;
    const start = Math.max(clock, opens);
    if (start + remaining <= closes) return new Date(start + remaining - EAT_OFFSET_MS).toISOString();
    remaining -= Math.max(closes - start, 0);
    clock = opens + DAY_MS;
  }
}

const day = (iso) => `${iso.slice(8)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

function deadlineText(iso) {
  const wall = new Date(Date.parse(iso) + EAT_OFFSET_MS).toISOString();
  return `${wall.slice(8, 10)} ${MONTHS[Number(wall.slice(5, 7)) - 1]} ${wall.slice(11, 16)}`;
}

function describe(request) {
  const lines = request.option.parts.map(
    (p, index) => `${index + 1}. ${day(p.check_in)} to ${day(p.check_out)} (${p.nights} nights): ${p.room_type}, ${p.hotel}, USD ${p.price_usd}`,
  );
  return [...lines, `Total: USD ${request.option.total_usd} for ${request.guests} guest(s)`].join("\n");
}

const email = (state, to, subject, body) => state.emails.unshift({ to, subject: `[TEST] ${subject}`, body, at: new Date().toISOString() });

const samePart = (a, b) => ["check_in", "check_out", "hotel_id", "hotel", "room_type", "nights", "price_usd"].every((key) => a[key] === b[key]);
const sameParts = (a, b) => Array.isArray(b) && a.length === b.length && a.every((p, index) => samePart(p, b[index]));

function createRequest(state, incoming) {
  validateSearch(incoming.search);
  const name = String(incoming.guest_name ?? "").trim();
  const address = String(incoming.guest_email ?? "").trim();
  const phone = String(incoming.guest_phone ?? "").trim();
  const valid =
    /^\S+( +\S+)+$/.test(name) && name.length <= 80 && /^[0-9+()\- ]{6,25}$/.test(phone) && address.length <= 120 && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(address) &&
    Array.isArray(incoming.parts) && incoming.parts.length >= 1 && incoming.parts.length <= 2;
  if (!valid) throw new ApiError(422, "Please check the details you entered.");

  const option = findStays(incoming.search, state.hotels).find((o) => sameParts(o.parts, incoming.parts));
  if (!option) throw new ApiError(409, "That option is no longer available. Please search again.");
  if (option.parts.length > 1 && !incoming.accepts_move) throw new ApiError(422, "Please tick the box to accept the room move.");

  const token = crypto.getRandomValues(new Uint8Array(3));
  const request = {
    reference: `SS-${Array.from(token, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`,
    status: "pending",
    guest_name: name,
    guest_email: address,
    guest_phone: phone,
    guests: incoming.search.guests,
    option,
    reply_by: replyDeadline(Date.now()),
  };
  state.requests.unshift(request);
  const by = deadlineText(request.reply_by);
  email(state, "reservations@example.com", `New split-stay request ${request.reference}`,
    `Guest: ${name} <${address}>, ${phone}\n\n${describe(request)}\n\nPlease answer by ${by} Zanzibar time on the staff page.`);
  email(state, address, `We have your request ${request.reference}`,
    `Dear ${name},\n\nThis is not yet a confirmed booking. You will get an answer by ${by} Zanzibar time.\n\n${describe(request)}`);
  return request;
}

function decide(state, reference, decision) {
  const request = state.requests.find((r) => r.reference === reference);
  if (!request) throw new ApiError(404, "Request not found.");
  if (request.status !== "pending") throw new ApiError(409, `This request is already ${request.status}.`);
  if (decision !== "accept" && decision !== "decline") throw new ApiError(422, "Please check the details you entered.");

  let news;
  if (decision === "accept") {
    if (!holdRooms(state.hotels, request.option.parts)) throw new ApiError(409, "A room has been taken. Decline this request.");
    request.status = "accepted";
    news = "Your stay is available. TEST MODE: your payment link would appear here.";
  } else {
    request.status = "declined";
    news = "Sorry, we cannot offer this stay. You have not been charged.";
  }
  email(state, request.guest_email, `Request ${reference} ${request.status}`, `Dear ${request.guest_name},\n\n${news}\n\n${describe(request)}`);
  return request;
}

export async function demoApi(path, body) {
  const state = read();
  const decision = path.match(/^\/requests\/([^/]+)\/decision$/);
  let result;
  if (path === "/info") {
    return { source: "sample", writes: false };
  }
  if (path === "/hotels") {
    result = Object.values(state.hotels).map(({ id, name }) => ({ id, name }));
  } else if (path === "/stays/search") {
    result = findStays(body, state.hotels);
  } else if (path === "/requests" && body) {
    result = createRequest(state, body);
  } else if (path === "/requests") {
    result = state.requests;
  } else if (decision) {
    result = decide(state, decodeURIComponent(decision[1]), body?.decision);
  } else if (path === "/emails") {
    result = state.emails;
  } else if (path === "/reset") {
    write(fresh());
    return {};
  } else {
    throw new ApiError(404, "Not found.");
  }
  write(state);
  return structuredClone(result);
}

export { stayNights };
