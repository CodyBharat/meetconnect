// Join Now opens 15 minutes before the session time and stays
// available until 60 minutes after it, so a late user can still join.
export const JOIN_EARLY_MINUTES = 15;
export const JOIN_LATE_MINUTES = 60;

function minutesText(minutes) {
  if (minutes < 60) return minutes + (minutes === 1 ? " minute" : " minutes");
  const hours = Math.round((minutes / 60) * 10) / 10;
  return hours + (hours === 1 ? " hour" : " hours");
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

// "Today 3:41 PM" / "Tomorrow 3:41 PM" / "29 Dec, 3:41 PM"
export function friendlyDateTime(value) {
  const date = new Date(value);
  const time = date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  const today = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (sameDay(date, today)) return "Today " + time;
  if (sameDay(date, tomorrow)) return "Tomorrow " + time;
  return (
    date.toLocaleDateString([], { day: "numeric", month: "short" }) +
    ", " +
    time
  );
}
