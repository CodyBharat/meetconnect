const express = require("express");
const cors = require("cors");

const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const sessionRoutes = require("./routes/sessions");
const notificationRoutes = require("./routes/notifications");
const aiRoutes = require("./routes/ai");
const meetingRoutes = require("./routes/meetings");

const app = express();
// Azure puts one proxy in front of the app. Trusting it makes
// req.ip the real visitor address for the login rate limit.
app.set("trust proxy", 1);

// Local frontend addresses are always allowed.
// In production, CLIENT_URL can hold one address, or many separated by commas.
const allowedOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];
if (process.env.CLIENT_URL) {
  const clientUrls = process.env.CLIENT_URL.split(",");
  for (const url of clientUrls) {
    if (url.trim()) {
      allowedOrigins.push(url.trim());
    }
  }
}

app.use(
  cors({
    origin: function (origin, callback) {
      // Requests without an Origin header (like Postman) are allowed.
      // Other websites simply do not get the CORS header.
      callback(null, !origin || allowedOrigins.includes(origin));
    },
  })
);
app.use(express.json({ limit: "100kb" }));

// Basic security headers for every response
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  next();
});

// If the request body is not valid JSON, reply with JSON, not an HTML page
app.use((error, req, res, next) => {
  if (error.type === "entity.too.large" || error.status === 413) {
    return res
      .status(413)
      .json({ success: false, message: "Request data is too large" });
  }
  if (error.type === "entity.parse.failed" || error.status === 400) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid request data" });
  }
  return next(error);
});

// Simple health check
app.get("/api/health", (req, res) => {
  res.json({ success: true, message: "MeetConnect API is running" });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/meetings", meetingRoutes);

// For any unknown route
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

// Last safety net, so an unexpected error is also JSON
app.use((error, req, res, next) => {
  return res.status(500).json({ success: false, message: "Server error" });
});

module.exports = app;
