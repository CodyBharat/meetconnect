const express = require("express");
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const auth = require("../middleware/auth");

const router = express.Router();

// GET /api/notifications - unread first, then newest
router.get("/", auth, async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ isRead: 1, createdAt: -1 });
    return res.json({ success: true, data: notifications });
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
