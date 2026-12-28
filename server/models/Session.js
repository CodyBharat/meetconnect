const mongoose = require("mongoose");

// One mock interview session between two users.
const sessionSchema = new mongoose.Schema(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    peer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    topic: {
      type: String,
      enum: ["DSA", "React", "HR", "System Design", "JavaScript"],
      required: true,
    },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 45 },
    message: { type: String, default: "", trim: true },
    meetingLink: { type: String, default: "", trim: true },
    status: {
      type: String,
      enum: ["requested", "accepted", "declined", "completed", "cancelled"],
      default: "requested",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Session", sessionSchema);
