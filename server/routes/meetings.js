const express = require("express");
const Meeting = require("../models/Meeting");
const auth = require("../middleware/auth");
const { publicMeeting, createRoom } = require("../utils/meetingRoom");

const router = express.Router();

// POST /api/meetings - logged in user creates a room
router.post("/", auth, async (req, res) => {
  try {
    const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
    if (!title || title.length > 100) {
      return res.status(400).json({ success: false, message: "Please give the meeting a short title" });
    }
    let scheduledAt = null;
    if (req.body.scheduledAt) {
      scheduledAt = new Date(req.body.scheduledAt);
      if (isNaN(scheduledAt.getTime())) {
        return res.status(400).json({ success: false, message: "Please choose a valid date and time" });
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
    const meetings = await Meeting.find({ host: req.user._id }).sort({ createdAt: -1 }).limit(30);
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
