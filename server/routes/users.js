const express = require("express");
const mongoose = require("mongoose");
const User = require("../models/User");
const auth = require("../middleware/auth");
const calculateMatchScore = require("../utils/matchScore");

const router = express.Router();
const levels = ["Fresher", "1-2 years", "3+ years"];
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
// Time in 24-hour HH:MM format, for example 18:30
const timePattern = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function badRequest(res, message) {
  return res.status(400).json({ success: false, message });
}

// Clean a skills/interests list: text only, trimmed, no repeats.
// Returns null when the input is not a proper list.
function cleanWordList(list) {
  if (!Array.isArray(list) || list.length > 20) {
    return null;
  }
  const result = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== "string" || item.trim().length > 50) {
      return null;
    }
    const word = item.trim();
    if (!word) {
      continue; // skip empty entries from the form
    }
    const key = word.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(word);
    }
  }
  return result;
}

// Clean availability: proper day names and HH:MM times, end after start.
// Returns null when any entry is wrong.
function cleanAvailability(list) {
  if (!Array.isArray(list) || list.length > 14) {
    return null;
  }
  const result = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return null;
    }
    const { day, startTime, endTime } = entry;
    if (
      typeof day !== "string" ||
      typeof startTime !== "string" ||
      typeof endTime !== "string"
    ) {
      return null;
    }
    // Accept "monday" or " Monday " and save it as "Monday"
    const cleanDay = days.find(
      (item) => item.toLowerCase() === day.trim().toLowerCase()
    );
    const cleanStart = startTime.trim();
    const cleanEnd = endTime.trim();
    if (
      !cleanDay ||
      !timePattern.test(cleanStart) ||
      !timePattern.test(cleanEnd) ||
      cleanEnd <= cleanStart
    ) {
      return null;
    }
    result.push({ day: cleanDay, startTime: cleanStart, endTime: cleanEnd });
  }
  // Remove exact repeats and reject overlapping slots on one day,
  // so availability shown to peers is never contradictory.
  const unique = [];
  for (const slot of result) {
    const same = unique.some(
      (item) =>
        item.day === slot.day &&
        item.startTime === slot.startTime &&
        item.endTime === slot.endTime
    );
    if (same) continue;
    const overlaps = unique.some(
      (item) =>
        item.day === slot.day &&
        slot.startTime < item.endTime &&
        item.startTime < slot.endTime
    );
    if (overlaps) return null;
    unique.push(slot);
  }
  return unique;
}

// PUT /api/users/me - update my profile
router.put("/me", auth, async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body !== "object" || Array.isArray(body)) {
      return badRequest(res, "Invalid profile data");
    }
    const {
      name,
      headline,
      bio,
      skills,
      interests,
      experienceLevel,
      availability,
    } = body;

    // Check every field first, then save. Wrong input is a 400, never a 500.
    const updates = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return badRequest(res, "Name cannot be empty");
      }
      if (name.trim().length > 100) {
        return badRequest(res, "Name is too long");
      }
      updates.name = name.trim();
    }
    if (headline !== undefined) {
      if (typeof headline !== "string" || headline.trim().length > 150) {
        return badRequest(res, "Headline should be short text");
      }
      updates.headline = headline.trim();
    }
    if (bio !== undefined) {
      if (typeof bio !== "string" || bio.trim().length > 1000) {
        return badRequest(res, "Bio should be text up to 1000 characters");
      }
      updates.bio = bio.trim();
    }
    if (skills !== undefined) {
      const cleanSkills = cleanWordList(skills);
      if (cleanSkills === null) {
        return badRequest(
          res,
          "Skills should be a list of up to 20 short words"
        );
      }
      updates.skills = cleanSkills;
    }
    if (interests !== undefined) {
      const cleanInterests = cleanWordList(interests);
      if (cleanInterests === null) {
        return badRequest(
          res,
          "Interests should be a list of up to 20 short words"
        );
      }
      updates.interests = cleanInterests;
    }
    if (experienceLevel !== undefined) {
      if (!levels.includes(experienceLevel)) {
        return badRequest(res, "Please select a valid experience level");
      }
      updates.experienceLevel = experienceLevel;
    }
    if (availability !== undefined) {
      const cleanSlots = cleanAvailability(availability);
      if (cleanSlots === null) {
        return badRequest(
          res,
          "Availability should have a valid day and start/end times, end after start, and no overlapping slots on the same day"
        );
      }
      updates.availability = cleanSlots;
    }

    // A word already saved as a skill is not saved again as an
    // interest, so peer cards never show the same tag twice.
    const finalSkills = updates.skills || req.user.skills || [];
    const finalInterests = updates.interests || req.user.interests || [];
    const skillWords = new Set(
      finalSkills.map((item) => String(item).trim().toLowerCase())
    );
    updates.interests = finalInterests.filter(
      (item) => !skillWords.has(String(item).trim().toLowerCase())
    );

    const user = req.user;
    Object.assign(user, updates);
    await user.save();
    return res.json({ success: true, data: user.toPublicJSON(true) });
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return badRequest(res, "Invalid profile data");
    }
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// GET /api/users/peers - find peers with filters and match score
router.get("/peers", auth, async (req, res) => {
  try {
    // Filter values come as text; trim extra spaces around them
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const skill =
      typeof req.query.skill === "string" ? req.query.skill.trim() : "";
    const interest =
      typeof req.query.interest === "string"
        ? req.query.interest.trim()
        : "";
    const experience =
      typeof req.query.experience === "string"
        ? req.query.experience.trim()
        : "";

    let peers = await User.find({ _id: { $ne: req.user._id } });

    if (search) {
      const text = search.toLowerCase();
      peers = peers.filter((peer) => {
        const words = [
          peer.name || "",
          peer.headline || "",
          ...(peer.skills || []),
          ...(peer.interests || []),
        ];
        return words.some(
          (word) =>
            typeof word === "string" && word.toLowerCase().includes(text)
        );
      });
    }
    if (skill) {
      peers = peers.filter((peer) =>
        (peer.skills || []).some(
          (item) =>
            typeof item === "string" &&
            item.trim().toLowerCase() === skill.toLowerCase()
        )
      );
    }
    if (interest) {
      peers = peers.filter((peer) =>
        (peer.interests || []).some(
          (item) =>
            typeof item === "string" &&
            item.trim().toLowerCase() === interest.toLowerCase()
        )
      );
    }
    if (experience) {
      peers = peers.filter(
        (peer) => peer.experienceLevel === experience
      );
    }

    const result = peers.map((peer) => {
      const data = peer.toPublicJSON();
      data.matchScore = calculateMatchScore(req.user, peer);
      return data;
    });

    // Best match first. For equal scores, higher rating, then more
    // sessions, then name A to Z, so the order stays steady.
    result.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (b.averageRating !== a.averageRating) {
        return b.averageRating - a.averageRating;
      }
      if (b.totalSessions !== a.totalSessions) {
        return b.totalSessions - a.totalSessions;
      }
      return a.name.localeCompare(b.name);
    });

    return res.json({ success: true, data: result });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// GET /api/users/:id - one peer profile
router.get("/:id", auth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }
    const user = await User.findById(req.params.id);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }
    const data = user.toPublicJSON();
    data.matchScore = calculateMatchScore(req.user, user);
    return res.json({ success: true, data });
  } catch (error) {
    return res
      .status(404)
      .json({ success: false, message: "User not found" });
  }
});

module.exports = router;
