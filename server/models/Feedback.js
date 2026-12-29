const mongoose = require("mongoose");

// Feedback given after a completed session.
const feedbackSchema = new mongoose.Schema(
  {
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Session",
      required: true,
    },
    fromUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    toUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    rating: { type: Number, required: true, min: 1, max: 5 },
    strengths: { type: String, default: "", trim: true },
    improvements: { type: String, default: "", trim: true },
    comments: { type: String, default: "", trim: true },
  },
  { timestamps: true }
);

// One feedback per user per session, enforced by the database too,
// so two fast clicks cannot create two feedback records.
feedbackSchema.index({ session: 1, fromUser: 1 }, { unique: true });

module.exports = mongoose.model("Feedback", feedbackSchema);
