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
        "session_reminder",
      ],
      required: true,
    },
    message: { type: String, required: true },
    relatedSession: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Session",
      default: null,
    },
    // Live room code, so the notification can show a Join Now button
    meetingCode: { type: String, default: "", trim: true, uppercase: true },
    // For reminders: the session time this reminder was made for.
    // Used to avoid creating the same reminder again and again.
    reminderAt: { type: Date, default: null },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Notification", notificationSchema);
