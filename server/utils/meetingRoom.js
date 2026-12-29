const crypto = require("crypto");
const Meeting = require("../models/Meeting");
const Session = require("../models/Session");
const Notification = require("../models/Notification");
const User = require("../models/User");

// Join Now opens 15 minutes before the session time and stays
// available until 60 minutes after it, so a late user can still join.
const JOIN_EARLY_MINUTES = 15;
const JOIN_LATE_MINUTES = 60;
// An instant meeting link works for 2 hours from creation, then it
// is expired. Scheduled meetings and peer-session rooms use their
// scheduled time window instead, so they never expire this way.
const INSTANT_MEETING_HOURS = 2;

function isMeetingExpired(meeting, now = new Date()) {
  if (!meeting || meeting.scheduledAt || meeting.session) return false;
  if (meeting.endedAt) return false;
  if (!meeting.createdAt) return false;
  const ageMs = now.getTime() - new Date(meeting.createdAt).getTime();
  return ageMs > INSTANT_MEETING_HOURS * 60 * 60 * 1000;
}

function makeCode() {
  // Easy to read aloud, for example K7P-4QX
  const part = () =>
    crypto.randomBytes(2).toString("hex").toUpperCase().slice(0, 3);
  return part() + "-" + part();
}

// Only the fields the frontend needs for a meeting
function publicMeeting(meeting) {
  return {
    id: meeting._id,
    code: meeting.code,
    title: meeting.title,
    hostName: meeting.hostName,
    hostId: String(meeting.host),
    scheduledAt: meeting.scheduledAt,
    isLocked: meeting.isLocked,
    endedAt: meeting.endedAt,
    expired: isMeetingExpired(meeting),
    // Scheduled rooms open 15 minutes before and close 60 minutes
    // after the scheduled time. Instant rooms are open until expiry.
    canJoin:
      !meeting.endedAt &&
      !isMeetingExpired(meeting) &&
      (!meeting.scheduledAt || isInJoinWindow(meeting.scheduledAt)),
    joinOpensAt: meeting.scheduledAt
      ? new Date(
          new Date(meeting.scheduledAt).getTime() -
            JOIN_EARLY_MINUTES * 60 * 1000
        )
      : null,
    createdAt: meeting.createdAt,
  };
}

// Create a room, trying a new code if the first code already exists
async function createRoom({ title, host, hostName, scheduledAt, session }) {
  for (let i = 0; i < 5; i++) {
    try {
      return await Meeting.create({
        code: makeCode(),
        title,
        host,
        hostName,
        scheduledAt: scheduledAt || null,
        session: session || null,
      });
    } catch (error) {
      if (error.code !== 11000) throw error; // code clash, try another code
    }
  }
  throw new Error("Could not create meeting code");
}

// Every accepted peer session gets its own live room. This helper is
// safe to call again and again: it returns the same room every time,
// so old accepted sessions (created before this feature) also get one.
async function ensureSessionRoom(session, options = {}) {
  let meeting = null;
  if (session.meetingCode) {
    meeting = await Meeting.findOne({ code: session.meetingCode });
  }
  if (!meeting) {
    meeting = await Meeting.findOne({ session: session._id });
  }
  if (meeting) {
    // Keep the room in step with the session. An ended meeting stays
    // ended when pages/reminders load; only an explicit reschedule
    // to a new time may open the same room again.
    let changed = false;
    if (
      meeting.endedAt &&
      session.status === "accepted" &&
      options.reopenEnded
    ) {
      meeting.endedAt = null;
      meeting.isLocked = false;
      changed = true;
    }
    const roomTime = meeting.scheduledAt
      ? new Date(meeting.scheduledAt).getTime()
      : null;
    if (roomTime !== new Date(session.scheduledAt).getTime()) {
      meeting.scheduledAt = session.scheduledAt;
      changed = true;
    }
    if (changed) await meeting.save();
  } else {
    const requester = await User.findById(session.requester).select("name");
    meeting = await createRoom({
      title: session.topic + " mock interview",
      host: session.requester,
      hostName: requester ? requester.name : "Host",
      scheduledAt: session.scheduledAt,
      session: session._id,
    });
  }
  if (session.meetingCode !== meeting.code) {
    session.meetingCode = meeting.code;
    await session.save();
  }
  return meeting;
}

// Close the room when its session is cancelled or completed
async function endSessionRoom(session) {
  const filter = session.meetingCode
    ? { $or: [{ code: session.meetingCode }, { session: session._id }] }
    : { session: session._id };
  await Meeting.updateMany(filter, { endedAt: new Date() }).catch(() => {});
}

// Is this session inside the Join Now window right now?
function isInJoinWindow(scheduledAt, now = new Date()) {
  const start = new Date(scheduledAt).getTime();
  const time = now.getTime();
  return (
    time >= start - JOIN_EARLY_MINUTES * 60 * 1000 &&
    time <= start + JOIN_LATE_MINUTES * 60 * 1000
  );
}

function formatTime(date) {
  // Notification text is read by students in India. Always show
  // India time with the zone named, even when the Azure server
  // itself runs in UTC, so the time is never 5.5 hours wrong.
  return (
    new Date(date).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    }) + " IST"
  );
}

// Make a "your session is starting" reminder for this user when an
// accepted session enters the Join Now window. There is no background
// timer in this student project, so reminders are created when the
// user opens the site (the header loads notifications on every page).
// One reminder per session time, so it is never repeated.
async function ensureReminders(userId) {
  const now = new Date();
  const from = new Date(now.getTime() - JOIN_LATE_MINUTES * 60 * 1000);
  const to = new Date(now.getTime() + JOIN_EARLY_MINUTES * 60 * 1000);
  const sessions = await Session.find({
    status: "accepted",
    scheduledAt: { $gte: from, $lte: to },
    $or: [{ requester: userId }, { peer: userId }],
  })
    .populate("requester", "name")
    .populate("peer", "name");

  for (const session of sessions) {
    const already = await Notification.findOne({
      user: userId,
      type: "session_reminder",
      relatedSession: session._id,
      reminderAt: session.scheduledAt,
    });
    if (already) continue;

    const meeting = await ensureSessionRoom(session);
    if (meeting.endedAt) continue;
    const iAmRequester =
      String(session.requester._id) === String(userId);
    const otherName = iAmRequester
      ? session.peer.name
      : session.requester.name;
    const started = new Date(session.scheduledAt) <= now;
    await Notification.create({
      user: userId,
      type: "session_reminder",
      message:
        "Reminder: your " +
        session.topic +
        " session with " +
        otherName +
        (started ? " has started" : " starts") +
        " at " +
        formatTime(session.scheduledAt) +
        ". Tap Join Now to enter the live room.",
      relatedSession: session._id,
      meetingCode: meeting.code,
      reminderAt: session.scheduledAt,
    });
  }
}

module.exports = {
  JOIN_EARLY_MINUTES,
  JOIN_LATE_MINUTES,
  INSTANT_MEETING_HOURS,
  isMeetingExpired,
  makeCode,
  publicMeeting,
  createRoom,
  ensureSessionRoom,
  endSessionRoom,
  isInJoinWindow,
  formatTime,
  ensureReminders,
};
