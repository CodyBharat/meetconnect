const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const auth = require("../middleware/auth");
const authRateLimit = require("../middleware/rateLimit");

const router = express.Router();

// Simple email check, for example name@example.com
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function makeToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

// POST /api/auth/register
router.post("/register", authRateLimit, async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    // All three fields must be text, not numbers or objects
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }
    if (cleanName.length > 100) {
      return res
        .status(400)
        .json({ success: false, message: "Name is too long" });
    }
    if (cleanEmail.length > 254 || !emailPattern.test(cleanEmail)) {
      return res
        .status(400)
        .json({ success: false, message: "Please enter a valid email" });
    }
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password should be at least 6 characters",
      });
    }
    if (password.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Password is too long",
      });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res
        .status(400)
        .json({ success: false, message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
    });

    return res.status(201).json({
      success: true,
      data: { token: makeToken(user), user: user.toPublicJSON(true) },
    });
  } catch (error) {
    // Two register requests at the same time can hit the unique email index
    if (error.code === 11000) {
      return res
        .status(400)
        .json({ success: false, message: "Email is already registered" });
    }
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// POST /api/auth/login
router.post("/login", authRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password" });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password" });
    }

    return res.json({
      success: true,
      data: { token: makeToken(user), user: user.toPublicJSON(true) },
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

// GET /api/auth/me
router.get("/me", auth, (req, res) => {
  return res.json({ success: true, data: req.user.toPublicJSON(true) });
});

module.exports = router;
