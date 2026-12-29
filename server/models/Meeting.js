const mongoose = require("mongoose");

// One live meeting room. The short code is used in the join link.
const meetingSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    host: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    hostName: { type: String, required: true },
    scheduledAt: { type: Date, default: null },
    // Set when this room was created for an accepted peer session.
    session: { type: mongoose.Schema.Types.ObjectId, ref: "Session", default: null },
    isLocked: { type: Boolean, default: false },
    endedAt: { type: Date, default: null },
    chat: [
      {
        senderName: String,
        text: { type: String, maxlength: 1000 },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    codeText: { type: String, default: "// Write code together here\n", maxlength: 20000 },
    codeLanguage: { type: String, default: "javascript" },
  },
  { timestamps: true }
);

meetingSchema.index({ session: 1 });

module.exports = mongoose.model("Meeting", meetingSchema);
