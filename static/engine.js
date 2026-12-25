// Browser port of app/services/combination_engine.py and the sample data in app/config/database.py.
// Pure functions with no page access, so they can also be tested in Node.

export const MIN_NIGHTS_PER_PART = 2;
export const MAX_OPTIONS = 3;
export const MAX_STAY_NIGHTS = 60;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const addDays = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const nightsBetween = (checkIn, checkOut) =>
  Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 864e5);

export const stayNights = (checkIn, checkOut) =>
  Array.from({ length: nightsBetween(checkIn, checkOut) }, (_, offset) => addDays(checkIn, offset));

const freeFrom = (first, count) => Object.fromEntries(Array.from({ length: count }, (_, offset) => [addDays(first, offset), 1]));

// Invented availability and prices, to be replaced by channel manager and PMS connectors.
export const sampleHotels = () => ({
  101: { id: 101, name: "Hotel A", nearby: [102], rooms: [{ roomType: "Pool Bungalow", maxGuests: 2, rate: 120, free: freeFrom("2027-01-10", 2) }] },
  102: { id: 102, name: "Hotel B", nearby: [101], rooms: [{ roomType: "Sea View Room", maxGuests: 2, rate: 140, free: freeFrom("2027-01-12", 3) }] },
  201: {
    id: 201,
    name: "Nur Beach (demo)",
    nearby: [202],
    rooms: [
      { roomType: "Pool Bungalow", maxGuests: 2, rate: 150, free: freeFrom("2027-01-01", 7) },
      { roomType: "Garden Room", maxGuests: 2, rate: 110, free: freeFrom("2027-01-08", 4) },
    ],
  },
  202: { id: 202, name: "Mwezi (demo)", nearby: [201], rooms: [{ roomType: "Moon Bungalow", maxGuests: 3, rate: 165, free: freeFrom("2027-01-05", 20) }] },
  203: { id: 203, name: "FUN Beach (demo)", nearby: [], rooms: [{ roomType: "Sea View Suite", maxGuests: 4, rate: 180, free: freeFrom("2027-01-01", 31) }] },
});

const isFree = (room, night, guests) => guests <= room.maxGuests && (room.free[night] ?? 0) > 0;
const allFree = ([, room], nights, guests) => nights.every((night) => isFree(room, night, guests));

const part = ([hotel, room], checkIn, checkOut) => {
  const nights = nightsBetween(checkIn, checkOut);
  return {
    check_in: checkIn,
    check_out: checkOut,
    hotel_id: hotel.id,
    hotel: hotel.name,
    room_type: room.roomType,
    nights,
    price_usd: nights * room.rate,
  };
};

const option = (kind, parts) => ({ kind, total_usd: parts.reduce((sum, p) => sum + p.price_usd, 0), parts });

function bestSplit(first, second, search) {
  const nights = stayNights(search.check_in, search.check_out);
  const moves = [];
  for (let move = MIN_NIGHTS_PER_PART; move <= nights.length - MIN_NIGHTS_PER_PART; move += 1) {
    if (allFree(first, nights.slice(0, move), search.guests) && allFree(second, nights.slice(move), search.guests)) {
      moves.push(move);
    }
  }
  if (!moves.length) return null;
  const move = first[0].id === search.hotel_id ? Math.max(...moves) : Math.min(...moves);
  const kind = first[0].id === second[0].id ? "same_hotel" : "nearby_hotel";
  return option(kind, [part(first, search.check_in, nights[move]), part(second, nights[move], search.check_out)]);
}

function ranked(pairs, search) {
  const options = pairs.map(([first, second]) => bestSplit(first, second, search)).filter(Boolean);
  const atChosen = (o) => o.parts.filter((p) => p.hotel_id === search.hotel_id).reduce((sum, p) => sum + p.nights, 0);
  return options.sort((a, b) => atChosen(b) - atChosen(a) || a.total_usd - b.total_usd).slice(0, MAX_OPTIONS);
}

export function validateSearch(search) {
  const nights = Number.isInteger(search?.guests) && search.check_in && search.check_out ? nightsBetween(search.check_in, search.check_out) : NaN;
  const valid = Number.isInteger(search?.hotel_id) && search.guests >= 1 && search.guests <= 20 && nights >= 1 && nights <= MAX_STAY_NIGHTS;
  if (!valid) throw new ApiError(422, "Please check the details you entered.");
}

/** Full stay first, then one move in the same hotel, then one move to a nearby hotel. */
export function findStays(search, hotels) {
  validateSearch(search);
  const hotel = hotels[search.hotel_id];
  if (!hotel) throw new ApiError(404, `unknown hotel id: ${search.hotel_id}`);

  const nights = stayNights(search.check_in, search.check_out);
  const own = hotel.rooms.map((room) => [hotel, room]);
  const full = own
    .filter((choice) => allFree(choice, nights, search.guests))
    .map((choice) => option("full", [part(choice, search.check_in, search.check_out)]));
  if (full.length) return full.sort((a, b) => a.total_usd - b.total_usd).slice(0, MAX_OPTIONS);

  const sameHotel = ranked(own.flatMap((a) => own.filter((b) => b !== a).map((b) => [a, b])), search);
  if (sameHotel.length) return sameHotel;

  const neighbours = hotel.nearby.map((id) => hotels[id]).filter(Boolean).flatMap((n) => n.rooms.map((room) => [n, room]));
  return ranked(own.flatMap((mine) => neighbours.flatMap((other) => [[mine, other], [other, mine]])), search);
}

/** Take one unit for every night of every stay, or nothing if any night is gone. */
export function holdRooms(hotels, parts) {
  const units = parts.flatMap((p) => {
    const room = hotels[p.hotel_id].rooms.find((r) => r.roomType === p.room_type);
    return stayNights(p.check_in, p.check_out).map((night) => [room, night]);
  });
  if (units.some(([room, night]) => (room.free[night] ?? 0) < 1)) return false;
  units.forEach(([room, night]) => { room.free[night] -= 1; });
  return true;
}
