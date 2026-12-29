const mongoose = require("mongoose");

// One user of MeetConnect. Password is stored only as a hash.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    headline: { type: String, default: "", trim: true },
    bio: { type: String, default: "", trim: true },
    skills: { type: [String], default: [] },
    interests: { type: [String], default: [] },
    experienceLevel: {
      type: String,
      enum: ["Fresher", "1-2 years", "3+ years"],
      default: "Fresher",
    },
    // Weekly availability, for example Monday 18:00 to 20:00
    availability: [
      {
        day: { type: String, trim: true },
        startTime: { type: String, trim: true },
        endTime: { type: String, trim: true },
      },
    ],
    averageRating: { type: Number, default: 0 },
    // How many ratings the average is made from
    ratingCount: { type: Number, default: 0 },
    totalSessions: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Helper to send user data without the password hash
userSchema.methods.toPublicJSON = function (includeEmail) {
  return {
    id: this._id,
    name: this.name,
    // Email is private: only the account owner receives it.
    ...(includeEmail ? { email: this.email } : {}),
    headline: this.headline,
    bio: this.bio,
    skills: this.skills,
    interests: this.interests,
    experienceLevel: this.experienceLevel,
    availability: this.availability,
    averageRating: this.averageRating,
    ratingCount: this.ratingCount || 0,
    totalSessions: this.totalSessions,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model("User", userSchema);
