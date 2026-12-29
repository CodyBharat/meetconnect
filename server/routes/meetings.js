const express = require("express");
const Meeting = require("../models/Meeting");
const auth = require("../middleware/auth");
const { publicMeeting, createRoom } = require("../utils/meetingRoom");

const router = express.Router();

// POST /api/meetings - logged in user creates a room
router.post("/", auth, async (req, res) => {
  try {
    const body = req.body || {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 100) {
      return res.status(400).json({ success: false, message: "Please give the meeting a short title" });
    }
    let scheduledAt = null;
    if (body.scheduledAt) {
      scheduledAt = new Date(body.scheduledAt);
      if (isNaN(scheduledAt.getTime())) {
        return res.status(400).json({ success: false, message: "Please choose a valid date and time" });
      }
      if (scheduledAt <= new Date()) {
        return res.status(400).json({ success: false, message: "Please choose a future date and time for scheduled meeting" });
      }
    }
    const meeting = await createRoom({
      title,
      host: req.user._id,
      hostName: req.user.name,
      scheduledAt,
    });
    return res.status(201).json({ success: true, data: publicMeeting(meeting) });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Could not create meeting" });
  }
});

// GET /api/meetings/mine - my created meetings, newest first.
// The frontend puts upcoming scheduled meetings on top with a reminder.
router.get("/mine", auth, async (req, res) => {
  try {
    const meetings = await Meeting.find({ host: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100);
    // Upcoming scheduled meetings first, so an old list of instant
    // meetings can never hide a future scheduled meeting.
    const now = Date.now();
    meetings.sort((a, b) => {
      const aTime = a.scheduledAt ? new Date(a.scheduledAt).getTime() : null;
      const bTime = b.scheduledAt ? new Date(b.scheduledAt).getTime() : null;
      const aUpcoming = aTime && !a.endedAt && aTime > now - 60 * 60000;
      const bUpcoming = bTime && !b.endedAt && bTime > now - 60 * 60000;
      if (aUpcoming && bUpcoming) return aTime - bTime;
      if (aUpcoming) return -1;
      if (bUpcoming) return 1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    return res.json({ success: true, data: meetings.map(publicMeeting) });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Could not load meetings" });
  }
});

// GET /api/meetings/:code - public room info so guests can join by link
router.get("/:code", async (req, res) => {
  try {
    const meeting = await Meeting.findOne({ code: String(req.params.code).toUpperCase() });
    if (!meeting) {
      return res.status(404).json({ success: false, message: "Meeting not found. Please check the code." });
    }
    return res.json({ success: true, data: publicMeeting(meeting) });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Could not load meeting" });
  }
});

module.exports = router;
