const express = require("express");
const mongoose = require("mongoose");
const Session = require("../models/Session");
const Feedback = require("../models/Feedback");
const Notification = require("../models/Notification");
const User = require("../models/User");
const auth = require("../middleware/auth");
const {
  ensureSessionRoom,
  endSessionRoom,
  ensureReminders,
  formatTime,
} = require("../utils/meetingRoom");

const router = express.Router();
const topics = ["DSA", "React", "HR", "System Design", "JavaScript"];
const statuses = [
  "requested",
  "accepted",
  "declined",
  "completed",
  "cancelled",
];

// Small helper to create a notification. meetingCode is optional;
// when present, the notification shows a Join Now button.
async function notify(userId, type, message, sessionId, meetingCode) {
  // A notification failure must not turn a completed session
  // action into a 500 error after the session already changed.
  try {
    await Notification.create({
    user: userId,
    type,
    message,
    relatedSession: sessionId,
      meetingCode: meetingCode || "",
    });
  } catch (error) {
    console.log("Notification could not be created", error.message);
  }
}

// Find a session by id. A wrong-format id gives null, not an error.
async function findSession(id) {
  if (!mongoose.isValidObjectId(id)) {
    return null;
  }
  return Session.findById(id);
}

function sessionNotFound(res) {
  return res
    .status(404)
    .json({ success: false, message: "Session not found" });
}

// Check double booking. One session is 45 minutes, so a new session
// clashes if it starts less than 45 minutes before or after another
// requested/accepted session of either user. Exactly 45 minutes
// apart is fine, because the first session has just ended.
async function hasClash(userIds, scheduledAt, ignoreSessionId) {
  const start = new Date(scheduledAt.getTime() - 45 * 60 * 1000);
  const end = new Date(scheduledAt.getTime() + 45 * 60 * 1000);
  const query = {
    scheduledAt: { $gt: start, $lt: end },
    status: { $in: ["requested", "accepted"] },
    $or: [{ requester: { $in: userIds } }, { peer: { $in: userIds } }],
  };
  if (ignoreSessionId) {
    query._id = { $ne: ignoreSessionId };
  }
  const clash = await Session.findOne(query);
  return clash !== null;
}

const clashMessage =
  "This time overlaps with another session. Sessions are 45 minutes, please pick another time";

function isParticipant(session, userId) {
  return (
    session.requester.toString() === userId.toString() ||
    session.peer.toString() === userId.toString()
  );
}

function otherUserId(session, userId) {
  if (session.requester.toString() === userId.toString()) {
    return session.peer;
  }
  return session.requester;
}

// Read a future date from the request. Returns null when it is not valid.
function readFutureDate(value) {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  const date = new Date(value);
  if (isNaN(date.getTime()) || date <= new Date()) {
    return null;
  }
  return date;
}

// POST /api/sessions - request a session
router.post("/", auth, async (req, res) => {
  try {
    const { peerId, topic, scheduledAt, message, meetingLink } =
      req.body || {};

    if (!peerId || !topic || !scheduledAt) {
      return res.status(400).json({
        success: false,
        message: "Peer, topic and date/time are required",
      });
    }
    if (!topics.includes(topic)) {
      return res
        .status(400)
        .json({ success: false, message: "Please select a valid topic" });
    }
    if (typeof peerId === "string" && peerId.trim() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot schedule a session with yourself",
      });
    }
    const date = readFutureDate(scheduledAt);
    if (!date) {
      return res.status(400).json({
        success: false,
        message: "Please select a future date and time",
      });
    }
    if (
      message !== undefined &&
      (typeof message !== "string" || message.trim().length > 500)
    ) {
      return res.status(400).json({
        success: false,
        message: "Message should be text up to 500 characters",
      });
    }
    if (meetingLink !== undefined && typeof meetingLink !== "string") {
      return res.status(400).json({
        success: false,
        message: "Meeting link should be a valid http or https link",
      });
    }
    const cleanLink = (meetingLink || "").trim();
    if (cleanLink) {
      let linkOk = cleanLink.length <= 500;
      try {
        const parsed = new URL(cleanLink);
        linkOk =
          linkOk &&
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          parsed.hostname.length > 0;
      } catch (error) {
        linkOk = false;
      }
      if (!linkOk) {
        return res.status(400).json({
          success: false,
          message: "Meeting link should be a valid http or https link",
        });
      }
    }

    // A wrong-format peer id is simply "peer not found"
    if (typeof peerId !== "string" || !mongoose.isValidObjectId(peerId.trim())) {
      return res
        .status(404)
        .json({ success: false, message: "Peer not found" });
    }
    const peer = await User.findById(peerId.trim());
    if (!peer) {
      return res
        .status(404)
        .json({ success: false, message: "Peer not found" });
    }

    const clash = await hasClash([req.user._id, peer._id], date, null);
    if (clash) {
      return res.status(400).json({ success: false, message: clashMessage });
    }

    const session = await Session.create({
      requester: req.user._id,
      peer: peer._id,
      topic,
      scheduledAt: date,
      message: (message || "").trim(),
      meetingLink: cleanLink,
    });

    await notify(
      peer._id,
      "session_request",
      req.user.name + " requested a " + topic + " mock interview with you",
      session._id
    );

    return res.status(201).json({ success: true, data: session });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// GET /api/sessions - my sessions, optional status filter
router.get("/", auth, async (req, res) => {
  try {
    // Create a starting-soon reminder if a session is in its join window
    await ensureReminders(req.user._id).catch(() => {});
    const query = {
      $or: [{ requester: req.user._id }, { peer: req.user._id }],
    };
    if (req.query.status !== undefined) {
      const status =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      if (!statuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid status",
        });
      }
      query.status = status;
    }
    const sessions = await Session.find(query)
      .populate("requester", "name headline averageRating availability")
      .populate("peer", "name headline averageRating availability")
      .sort({ scheduledAt: 1 });

    // Tell the frontend which sessions I already gave feedback for,
    // so it can hide the feedback form after a page reload
    const myFeedback = await Feedback.find({
      session: { $in: sessions.map((session) => session._id) },
      fromUser: req.user._id,
    }).select("session");
    const givenIds = new Set(
      myFeedback.map((item) => item.session.toString())
    );
    const result = [];
    for (const session of sessions) {
      const data = session.toObject();
      data.hasGivenFeedback = givenIds.has(session._id.toString());
      // Accepted sessions always have a live room for Join Now.
      // This also gives a room to old accepted sessions.
      if (session.status === "accepted") {
        const meeting = await ensureSessionRoom(session).catch(() => null);
        if (meeting) {
          data.meetingCode = meeting.code;
          data.meetingEndedAt = meeting.endedAt;
        }
      }
      result.push(data);
    }

    return res.json({ success: true, data: result });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// PUT /api/sessions/:id/respond - peer accepts or declines
router.put("/:id/respond", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    const { action } = req.body || {};
    if (action !== "accept" && action !== "decline") {
      return res.status(400).json({
        success: false,
        message: "Action should be accept or decline",
      });
    }
    if (session.peer.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Only the peer can respond to this request",
      });
    }
    if (session.status !== "requested") {
      return res.status(400).json({
        success: false,
        message: "This session is not in requested status",
      });
    }
    // A request whose time already passed is expired. It cannot be
    // accepted now; it can still be declined or rescheduled.
    if (action === "accept" && new Date(session.scheduledAt) <= new Date()) {
      return res.status(400).json({
        success: false,
        message:
          "This session time has passed, so it cannot be accepted. " +
          "Please reschedule it to a future time.",
      });
    }

    // Change status in one step. If cancel/reschedule happened at
    // the same moment, only one action wins and the other gets a
    // clear message instead of overwriting the newer state.
    const updatedSession = await Session.findOneAndUpdate(
      { _id: session._id, status: "requested" },
      { status: action === "accept" ? "accepted" : "declined" },
      { new: true }
    );
    if (!updatedSession) {
      return res.status(400).json({
        success: false,
        message: "This session was just changed. Please refresh and try again.",
      });
    }
    session.status = updatedSession.status;
    session.meetingCode = updatedSession.meetingCode;

    if (action === "accept") {
      // Create the live room now, so both users get the code and the
      // Join Now button can open it at session time.
      const meeting = await ensureSessionRoom(session);
      session.meetingCode = meeting.code;
      const when = formatTime(session.scheduledAt);
      await notify(
        session.requester,
        "session_accepted",
        req.user.name +
          " accepted your " +
          session.topic +
          " session for " +
          when +
          ". Live room code: " +
          meeting.code +
          ". Join Now opens 15 minutes before the session.",
        session._id,
        meeting.code
      );
      await notify(
        session.peer,
        "session_accepted",
        "You accepted the " +
          session.topic +
          " session for " +
          when +
          ". Live room code: " +
          meeting.code +
          ". Join Now opens 15 minutes before the session.",
        session._id,
        meeting.code
      );
    } else {
      await notify(
        session.requester,
        "session_declined",
        req.user.name + " declined your " + session.topic + " session request",
        session._id
      );
    }

    return res.json({ success: true, data: session });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// POST /api/sessions/:id/meeting-room - Join Now for an accepted session.
// Returns the live room code, creating the room first if it is missing.
router.post("/:id/meeting-room", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    if (!isParticipant(session, req.user._id)) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    if (session.status !== "accepted") {
      return res.status(400).json({
        success: false,
        message: "Live room opens after the session is accepted",
      });
    }
    const meeting = await ensureSessionRoom(session);
    if (meeting.endedAt) {
      return res.status(410).json({
        success: false,
        message: "This meeting has ended.",
        data: { code: meeting.code, endedAt: meeting.endedAt },
      });
    }
    // Join window is 15 minutes before to 60 minutes after the
    // session. Opening the room early to check the code is fine,
    // but long after the session the room is closed, not open.
    const lateLimit =
      new Date(session.scheduledAt).getTime() + 60 * 60 * 1000;
    if (Date.now() > lateLimit) {
      return res.status(410).json({
        success: false,
        message:
          "Join window closed. This session time has passed.",
        data: { code: meeting.code },
      });
    }
    return res.json({
      success: true,
      data: { code: meeting.code, joinPath: "/meet/" + meeting.code },
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// PUT /api/sessions/:id/reschedule - propose a new time
router.put("/:id/reschedule", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    const date = readFutureDate((req.body || {}).scheduledAt);
    if (!date) {
      return res.status(400).json({
        success: false,
        message: "Please select a future date and time",
      });
    }
    if (!isParticipant(session, req.user._id)) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    if (session.status !== "requested" && session.status !== "accepted") {
      return res.status(400).json({
        success: false,
        message: "Only requested or accepted sessions can be rescheduled",
      });
    }
    const clash = await hasClash(
      [session.requester, session.peer],
      date,
      session._id
    );
    if (clash) {
      return res.status(400).json({ success: false, message: clashMessage });
    }

    const updatedSession = await Session.findOneAndUpdate(
      {
        _id: session._id,
        status: session.status,
        scheduledAt: session.scheduledAt,
      },
      { scheduledAt: date },
      { new: true }
    );
    if (!updatedSession) {
      return res.status(400).json({
        success: false,
        message: "This session was just changed. Please refresh and try again.",
      });
    }
    session.scheduledAt = updatedSession.scheduledAt;
    session.meetingCode = updatedSession.meetingCode;

    // Move the live room to the new time as well
    let meetingCode = "";
    if (session.status === "accepted") {
      const meeting = await ensureSessionRoom(session, {
        reopenEnded: true,
      });
      meetingCode = meeting.code;
      session.meetingCode = meeting.code;
    }

    await notify(
      otherUserId(session, req.user._id),
      "session_rescheduled",
      req.user.name +
        " rescheduled the " +
        session.topic +
        " session to " +
        formatTime(session.scheduledAt) +
        (meetingCode ? ". Live room code: " + meetingCode : ""),
      session._id,
      meetingCode
    );

    return res.json({ success: true, data: session });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// PUT /api/sessions/:id/cancel
router.put("/:id/cancel", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    if (!isParticipant(session, req.user._id)) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    if (session.status !== "requested" && session.status !== "accepted") {
      return res.status(400).json({
        success: false,
        message: "This session cannot be cancelled now",
      });
    }
    const updatedSession = await Session.findOneAndUpdate(
      { _id: session._id, status: { $in: ["requested", "accepted"] } },
      { status: "cancelled" },
      { new: true }
    );
    if (!updatedSession) {
      return res.status(400).json({
        success: false,
        message: "This session was just changed. Please refresh and try again.",
      });
    }
    session.status = updatedSession.status;
    session.meetingCode = updatedSession.meetingCode;
    await endSessionRoom(session);

    await notify(
      otherUserId(session, req.user._id),
      "session_cancelled",
      req.user.name + " cancelled the " + session.topic + " session",
      session._id
    );

    return res.json({ success: true, data: session });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// PUT /api/sessions/:id/complete
router.put("/:id/complete", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    if (!isParticipant(session, req.user._id)) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    // A session cannot be completed before its scheduled time
    if (
      session.status === "accepted" &&
      new Date(session.scheduledAt) > new Date()
    ) {
      return res.status(400).json({
        success: false,
        message:
          "This session has not happened yet. You can mark it completed after the session time.",
      });
    }
    // Change accepted -> completed in one step. If complete is called
    // twice at the same time, only the first call gets the session,
    // so totalSessions is counted exactly once.
    const completed = await Session.findOneAndUpdate(
      { _id: session._id, status: "accepted", scheduledAt: { $lte: new Date() } },
      { status: "completed" },
      { new: true }
    );
    if (!completed) {
      return res.status(400).json({
        success: false,
        message: "Only accepted sessions can be marked completed",
      });
    }

    await endSessionRoom(completed);

    // Count this session for both users
    await User.updateOne(
      { _id: completed.requester },
      { $inc: { totalSessions: 1 } }
    );
    await User.updateOne(
      { _id: completed.peer },
      { $inc: { totalSessions: 1 } }
    );

    return res.json({ success: true, data: completed });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// POST /api/sessions/:id/feedback
router.post("/:id/feedback", auth, async (req, res) => {
  try {
    const session = await findSession(req.params.id);
    if (!session) {
      return sessionNotFound(res);
    }
    if (!isParticipant(session, req.user._id)) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    if (session.status !== "completed") {
      return res.status(400).json({
        success: false,
        message: "Feedback can be given only after session is completed",
      });
    }

    const { rating, strengths, improvements, comments } = req.body || {};

    // Rating must be a whole number from 1 to 5. A form may send it as
    // text like "5", so that is converted. 4.5 and true/false are not ok.
    let cleanRating = null;
    if (typeof rating === "number" && Number.isInteger(rating)) {
      cleanRating = rating;
    } else if (typeof rating === "string" && /^[1-5]$/.test(rating.trim())) {
      cleanRating = Number(rating.trim());
    }
    if (cleanRating === null || cleanRating < 1 || cleanRating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating should be a whole number between 1 and 5",
      });
    }

    const textFields = [
      ["Strengths", strengths, 500],
      ["Improvements", improvements, 500],
      ["Comments", comments, 1000],
    ];
    for (const [label, value, limit] of textFields) {
      if (
        value !== undefined &&
        (typeof value !== "string" || value.trim().length > limit)
      ) {
        return res.status(400).json({
          success: false,
          message: label + " should be text up to " + limit + " characters",
        });
      }
    }

    const alreadyGiven = await Feedback.findOne({
      session: session._id,
      fromUser: req.user._id,
    });
    if (alreadyGiven) {
      return res.status(400).json({
        success: false,
        message: "You already gave feedback for this session",
      });
    }

    const toUserId = otherUserId(session, req.user._id);
    let feedback;
    try {
      feedback = await Feedback.create({
      session: session._id,
      fromUser: req.user._id,
      toUser: toUserId,
      rating: cleanRating,
      strengths: (strengths || "").trim(),
      improvements: (improvements || "").trim(),
        comments: (comments || "").trim(),
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(400).json({
          success: false,
          message: "You already gave feedback for this session",
        });
      }
      throw error;
    }

    // Update the other user's average rating. ratingCount says how many
    // ratings the old average is made from, so a demo user's seeded
    // average is kept and only moved a little by the new rating.
    const toUser = await User.findById(toUserId);
    let ratingCount = toUser.ratingCount || 0;
    if (ratingCount === 0 && toUser.averageRating > 0) {
      // Older account saved before ratingCount existed: its average came
      // from past sessions. totalSessions already includes this session,
      // so past sessions are totalSessions - 1 (at least 1).
      ratingCount = Math.max((toUser.totalSessions || 0) - 1, 1);
    }
    const newAverage =
      Math.round(
        ((toUser.averageRating * ratingCount + cleanRating) /
          (ratingCount + 1)) *
          10
      ) / 10;
    await User.updateOne(
      { _id: toUserId },
      { averageRating: newAverage, ratingCount: ratingCount + 1 }
    );

    await notify(
      toUserId,
      "feedback_received",
      req.user.name + " gave you feedback for the " + session.topic + " session",
      session._id
    );

    return res.status(201).json({ success: true, data: feedback });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

module.exports = router;
