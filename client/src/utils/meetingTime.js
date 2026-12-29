// Join Now opens 15 minutes before the session time and stays
// available until 60 minutes after it, so a late user can still join.
export const JOIN_EARLY_MINUTES = 15;
export const JOIN_LATE_MINUTES = 60;

// Human countdown text: minutes, then whole hours, then whole days.
// Never a raw decimal like "335.1 hours".
function minutesText(minutes) {
  if (minutes < 60) return minutes + (minutes === 1 ? " minute" : " minutes");
  if (minutes < 24 * 60) {
    const hours = Math.max(1, Math.round(minutes / 60));
    return hours + (hours === 1 ? " hour" : " hours");
  }
  const days = Math.max(1, Math.round(minutes / (24 * 60)));
  return days + (days === 1 ? " day" : " days");
}

// An instant meeting link stays usable for 2 hours from creation.
// After that it is Expired, so old links do not look open forever.
// Scheduled meetings and peer-session rooms use their own time
// window instead (15 minutes before to 60 minutes after).
export const INSTANT_MEETING_HOURS = 2;

export function isInstantMeetingExpired(meeting, now = new Date()) {
  if (!meeting || meeting.scheduledAt || meeting.endedAt) return false;
  if (meeting.expired) return true; // backend already worked it out
  if (!meeting.createdAt) return false;
  const ageMs = now.getTime() - new Date(meeting.createdAt).getTime();
  return ageMs > INSTANT_MEETING_HOURS * 60 * 60 * 1000;
}

// A session is stale when its time has passed without happening:
// a request nobody answered in time, or an accepted session whose
// 60-minute late-join window is over. Stale sessions belong in
// History, not Upcoming, and Join stays disabled for them.
export function isSessionExpired(session, now = new Date()) {
  if (!session || !session.scheduledAt) return false;
  const start = new Date(session.scheduledAt).getTime();
  if (session.status === "requested") return start < now.getTime();
  if (session.status === "accepted") {
    return start < now.getTime() - JOIN_LATE_MINUTES * 60 * 1000;
  }
  return false;
}

// Where is this session/meeting in time right now?
// Returns { state, canJoin, label } where state is one of:
// "upcoming" (too early), "soon" (join open, not started),
// "starting" (starting now), "late" (started, still joinable),
// "closed" (join window over).
export function joinState(scheduledAt, now = new Date()) {
  if (!scheduledAt) {
    return { state: "open", canJoin: true, label: "Join now" };
  }
  const start = new Date(scheduledAt).getTime();
  const diffMinutes = Math.round((now.getTime() - start) / 60000);

  if (diffMinutes < -JOIN_EARLY_MINUTES) {
    return {
      state: "upcoming",
      canJoin: false,
      label: "Starts in " + minutesText(-diffMinutes),
    };
  }
  if (diffMinutes < 0) {
    return {
      state: "soon",
      canJoin: true,
      label:
        "Starting soon — join now (starts in " +
        minutesText(-diffMinutes) +
        ")",
    };
  }
  if (diffMinutes <= 5) {
    return { state: "starting", canJoin: true, label: "Starting now — join now" };
  }
  if (diffMinutes <= JOIN_LATE_MINUTES) {
    return {
      state: "late",
      canJoin: true,
      label:
        "Started " +
        minutesText(diffMinutes) +
        " ago — you are late, join now",
    };
  }
  return {
    state: "closed",
    canJoin: false,
    label: "Join window closed (started over 1 hour ago)",
  };
}

// All shown times use India time (Asia/Kolkata), the same as the
// reminder text made on the server, whatever timezone the
// browser itself is set to. A UTC browser must not show UTC.
const IST = "Asia/Kolkata";

function istDateKey(date) {
  return date.toLocaleDateString("en-CA", { timeZone: IST });
}

// "29 Dec 2026, 10:32 PM IST" for notification timestamps.
export function notificationDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not available";
  return (
    date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: IST,
    }) + " IST"
  );
}

// "Today 3:41 PM" / "Tomorrow 3:41 PM" / "29 Dec, 3:41 PM"
export function friendlyDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not available";
  const time = date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: IST,
  });
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  if (istDateKey(date) === istDateKey(today)) return "Today " + time;
  if (istDateKey(date) === istDateKey(tomorrow)) return "Tomorrow " + time;
  const showYear =
    date.toLocaleDateString("en-CA", { timeZone: IST, year: "numeric" }) !==
    today.toLocaleDateString("en-CA", { timeZone: IST, year: "numeric" });
  return (
    date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      ...(showYear ? { year: "numeric" } : {}),
      timeZone: IST,
    }) +
    ", " +
    time
  );
}
