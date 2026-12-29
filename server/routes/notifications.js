const express = require("express");
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const Meeting = require("../models/Meeting");
const auth = require("../middleware/auth");
const { ensureReminders } = require("../utils/meetingRoom");

const router = express.Router();

// GET /api/notifications - unread first, then newest
router.get("/", auth, async (req, res) => {
  try {
    // Create a starting-soon reminder if a session is in its join window.
    // The header loads this on every page, so the reminder appears in time.
    await ensureReminders(req.user._id).catch(() => {});
    const notifications = await Notification.find({ user: req.user._id })
      .populate("relatedSession", "topic scheduledAt status meetingCode")
      .sort({ isRead: 1, createdAt: -1 });
    const codes = [
      ...new Set(
        notifications
          .map(
            (item) =>
              item.meetingCode ||
              (item.relatedSession && item.relatedSession.meetingCode)
          )
          .filter(Boolean)
      ),
    ];
    const meetings = codes.length
      ? await Meeting.find({ code: { $in: codes } }).select("code endedAt")
      : [];
    const endedByCode = new Map(
      meetings.map((meeting) => [meeting.code, meeting.endedAt])
    );
    const data = notifications.map((item) => {
      const result = item.toObject();
      const code =
        result.meetingCode ||
        (result.relatedSession && result.relatedSession.meetingCode);
      if (result.relatedSession && code) {
        result.relatedSession.meetingEndedAt = endedByCode.get(code) || null;
      }
      return result;
    });
    return res.json({ success: true, data });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// PUT /api/notifications/:id/read
router.put("/:id/read", auth, async (req, res) => {
  try {
    // A wrong-format id is simply "not found", not a server error
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res
        .status(404)
        .json({ success: false, message: "Notification not found" });
    }
    const notification = await Notification.findById(req.params.id);
    if (!notification) {
      return res
        .status(404)
        .json({ success: false, message: "Notification not found" });
    }
    if (notification.user.toString() !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ success: false, message: "Not allowed" });
    }
    // Marking an already-read notification read again is fine
    notification.isRead = true;
    await notification.save();
    return res.json({ success: true, data: notification });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

module.exports = router;
