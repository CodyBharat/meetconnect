const mongoose = require("mongoose");

// In-app notification for session updates.
const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      enum: [
        "session_request",
        "session_accepted",
        "session_declined",
        "session_rescheduled",
        "session_cancelled",
        "feedback_received",
      ],
      required: true,
    },
    message: { type: String, required: true },
    relatedSession: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Session",
      default: null,
    },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Notification", notificationSchema);
