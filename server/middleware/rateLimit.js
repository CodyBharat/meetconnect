// Simple rate limit for login and register.
// After 10 failed attempts from one IP address in 15 minutes,
// further attempts are blocked for the rest of that time.
// This protects accounts from password guessing programs.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED = 10;

const attempts = new Map();

function authRateLimit(req, res, next) {
  const key = req.ip + ":" + req.path;
  const now = Date.now();
  const record = attempts.get(key);

  if (record && now - record.firstTime < WINDOW_MS) {
    if (record.failed >= MAX_FAILED) {
      return res.status(429).json({
        success: false,
        message: "Too many failed attempts. Please try again after 15 minutes.",
      });
    }
  } else {
    attempts.set(key, { failed: 0, firstTime: now });
  }

  const originalJson = res.json.bind(res);
  res.json = function (body) {
    if (res.statusCode >= 400) {
      const current = attempts.get(key);
      if (current) {
        current.failed = current.failed + 1;
      }
    } else {
      attempts.delete(key);
    }
    return originalJson(body);
  };

  return next();
}

module.exports = authRateLimit;
