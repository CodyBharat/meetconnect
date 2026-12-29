// A mock interview session is planned for 45 minutes.
export const SESSION_MINUTES = 45;

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function minutesFromTime(value) {
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(
    String(value || "").trim()
  );
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

// True only when the peer gave availability and the full 45-minute
// session does not fit inside any slot for that day. No availability
// means no warning: the peer can still accept or decline the request.
export function isOutsideAvailability(availability, value) {
  if (!Array.isArray(availability) || availability.length === 0 || !value) {
    return false;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;

  const day = DAY_NAMES[date.getDay()];
  const start = date.getHours() * 60 + date.getMinutes();
  const end = start + SESSION_MINUTES;

  return !availability.some((slot) => {
    if (!slot || String(slot.day || "").trim().toLowerCase() !== day.toLowerCase()) {
      return false;
    }
    const slotStart = minutesFromTime(slot.startTime);
    const slotEnd = minutesFromTime(slot.endTime);
    return slotStart !== null && slotEnd !== null && start >= slotStart && end <= slotEnd;
  });
}
